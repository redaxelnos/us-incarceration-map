#!/usr/bin/env python3
"""Automated browser tests for shareable URL filter and viewport persistence."""

from __future__ import annotations

import functools
import http.server
import socketserver
import threading
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_LAT = 39.8283
DEFAULT_LNG = -98.5795
DEFAULT_ZOOM = 4


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return


class _ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


class UrlStatePersistenceTest(unittest.TestCase):
    server: _ThreadingHTTPServer
    server_thread: threading.Thread
    base_url: str
    playwright_cm: object
    browser: object

    @classmethod
    def setUpClass(cls) -> None:
        handler = functools.partial(_QuietHandler, directory=str(ROOT))
        cls.server = _ThreadingHTTPServer(("127.0.0.1", 0), handler)
        port = cls.server.server_address[1]
        cls.base_url = f"http://127.0.0.1:{port}/index.html"
        cls.server_thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.server_thread.start()

        cls.playwright_cm = sync_playwright().start()
        cls.browser = cls.playwright_cm.chromium.launch(
            headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )

    @classmethod
    def tearDownClass(cls) -> None:
        cls.browser.close()
        cls.playwright_cm.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def _new_page(self):
        context = self.browser.new_context(viewport={"width": 1440, "height": 900})
        page = context.new_page()
        # Abort slow external basemap tiles so tests stay fast and deterministic.
        page.route("**://server.arcgisonline.com/**", lambda route: route.abort())
        page.route("**://tile.openstreetmap.org/**", lambda route: route.abort())
        return context, page

    def _wait_for_app_ready(self, page) -> None:
        page.wait_for_function(
            "() => Boolean(window.__US_INCARCERATION_APP__ && "
            "window.__US_INCARCERATION_APP__.facilities.length === 498 && "
            "!window.__US_INCARCERATION_APP__.getState().isRestoringUrl)"
        )

    def test_all_eight_filters_and_viewport_round_trip(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # Set all 8 filters via UI controls (expand the collapsible filter popover first).
            page.fill("#search-input", "correctional")
            page.click("#toggle-filters-btn")
            page.select_option("#filter-state", "CALIFORNIA")
            page.select_option("#filter-tier", "high_stress")
            page.select_option("#filter-jurisdiction", "STATE")
            page.select_option("#filter-psych", "yes")
            page.select_option("#filter-occupancy", "100")
            page.select_option("#filter-programs", "2")
            page.select_option("#filter-prea", "12")

            # Before panning/zooming, default viewport params should be omitted.
            qs_before_pan = parse_qs(urlparse(page.url).query)
            self.assertNotIn("lat", qs_before_pan)
            self.assertNotIn("lng", qs_before_pan)
            self.assertNotIn("zoom", qs_before_pan)

            # Pan and zoom map to non-default viewport.
            page.evaluate(
                "() => window.__US_INCARCERATION_APP__.map.setView([36.7783, -119.4179], 6, "
                "{ animate: false })"
            )
            page.wait_for_function("() => window.location.search.includes('zoom=6')")

            current_url = page.url
            qs = parse_qs(urlparse(current_url).query)
            self.assertEqual(qs.get("q"), ["correctional"])
            self.assertEqual(qs.get("state"), ["CALIFORNIA"])
            self.assertEqual(qs.get("tier"), ["high_stress"])
            self.assertEqual(qs.get("jurisdiction"), ["STATE"])
            self.assertEqual(qs.get("psych"), ["yes"])
            self.assertEqual(qs.get("minOccupancy"), ["100"])
            self.assertEqual(qs.get("programs"), ["2"])
            self.assertEqual(qs.get("minPrea"), ["12"])
            self.assertAlmostEqual(float(qs["lat"][0]), 36.7783, places=3)
            self.assertAlmostEqual(float(qs["lng"][0]), -119.4179, places=3)
            self.assertEqual(qs.get("zoom"), ["6"])

            # Verify #toolbar-copy-link-btn copies the exact same filtered URL.
            page.evaluate(
                "() => { window.__copiedText = null; "
                "Object.defineProperty(navigator, 'clipboard', { "
                "value: { writeText: (t) => { window.__copiedText = t; return Promise.resolve(); } "
                "}, configurable: true }); }"
            )
            page.click("#toolbar-copy-link-btn")
            copied_url = page.evaluate("() => window.__copiedText")
            self.assertEqual(copied_url, current_url)

            expected_count = page.evaluate(
                "() => window.__US_INCARCERATION_APP__.getState().filtered.length"
            )

            # Open the copied URL in a fresh page and verify full restoration.
            page2 = context.new_page()
            page2.route("**://server.arcgisonline.com/**", lambda route: route.abort())
            page2.route("**://tile.openstreetmap.org/**", lambda route: route.abort())
            page2.goto(copied_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page2)

            restored = page2.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    const st = app.getState();
                    const center = app.map.getCenter();
                    return {
                        filters: st.filters,
                        filteredCount: st.filtered.length,
                        center: { lat: center.lat, lng: center.lng },
                        zoom: app.map.getZoom(),
                        inputs: {
                            search: document.getElementById('search-input').value,
                            state: document.getElementById('filter-state').value,
                            tier: document.getElementById('filter-tier').value,
                            jurisdiction: document.getElementById('filter-jurisdiction').value,
                            psych: document.getElementById('filter-psych').value,
                            occupancy: document.getElementById('filter-occupancy').value,
                            programs: document.getElementById('filter-programs').value,
                            prea: document.getElementById('filter-prea').value,
                        },
                    };
                }"""
            )

            self.assertEqual(restored["filters"]["query"], "correctional")
            self.assertEqual(restored["filters"]["state"], "CALIFORNIA")
            self.assertEqual(restored["filters"]["tier"], "high_stress")
            self.assertEqual(restored["filters"]["jurisdiction"], "STATE")
            self.assertEqual(restored["filters"]["psych"], "yes")
            self.assertEqual(restored["filters"]["minOccupancy"], 100)
            self.assertEqual(restored["filters"]["programs"], "2")
            self.assertEqual(restored["filters"]["minPrea"], 12)
            self.assertEqual(restored["filteredCount"], expected_count)

            self.assertEqual(restored["inputs"]["search"], "correctional")
            self.assertEqual(restored["inputs"]["state"], "CALIFORNIA")
            self.assertEqual(restored["inputs"]["tier"], "high_stress")
            self.assertEqual(restored["inputs"]["jurisdiction"], "STATE")
            self.assertEqual(restored["inputs"]["psych"], "yes")
            self.assertEqual(restored["inputs"]["occupancy"], "100")
            self.assertEqual(restored["inputs"]["programs"], "2")
            self.assertEqual(restored["inputs"]["prea"], "12")

            self.assertAlmostEqual(restored["center"]["lat"], 36.7783, places=2)
            self.assertAlmostEqual(restored["center"]["lng"], -119.4179, places=2)
            self.assertEqual(restored["zoom"], 6)
        finally:
            context.close()

    def test_reset_omits_default_filters_and_viewport(self) -> None:
        context, page = self._new_page()
        try:
            url = (
                f"{self.base_url}?state=TEXAS&tier=high_stress&minOccupancy=100"
                "&verification=all&lat=31.9686&lng=-99.9018&zoom=6"
            )
            page.goto(url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # Click reset filters button and verify all filter params are omitted.
            page.click("#reset-filters-btn")
            qs_after_filter_reset = parse_qs(urlparse(page.url).query)
            for key in (
                "q",
                "state",
                "tier",
                "jurisdiction",
                "psych",
                "minOccupancy",
                "programs",
                "minPrea",
                "verification",
                "regOutcome",
                "regSe",
            ):
                self.assertNotIn(key, qs_after_filter_reset)
            # Viewport should still be persisted until map view is reset.
            self.assertIn("lat", qs_after_filter_reset)
            self.assertIn("lng", qs_after_filter_reset)
            self.assertIn("zoom", qs_after_filter_reset)

            # Click reset map view control and verify viewport params are omitted.
            page.click('#map-pan-toolbar button[aria-label="Reset map view"]')
            page.wait_for_function("() => !window.location.search.includes('zoom=')")
            qs_after_map_reset = parse_qs(urlparse(page.url).query)
            self.assertNotIn("lat", qs_after_map_reset)
            self.assertNotIn("lng", qs_after_map_reset)
            self.assertNotIn("zoom", qs_after_map_reset)
        finally:
            context.close()

    def test_invalid_query_values_fall_back_to_defaults(self) -> None:
        context, page = self._new_page()
        console_errors: list[str] = []
        page.on("pageerror", lambda err: console_errors.append(str(err)))
        try:
            bad_url = (
                f"{self.base_url}?state=ATLANTIS&tier=unknown&jurisdiction=PRIVATE"
                "&psych=maybe&minOccupancy=999&programs=99&minPrea=-5&verification=bogus"
                "&lat=999&lng=-999&zoom=99"
            )
            page.goto(bad_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            result = page.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    const st = app.getState();
                    const center = app.map.getCenter();
                    return {
                        filters: st.filters,
                        filteredCount: st.filtered.length,
                        center: { lat: center.lat, lng: center.lng },
                        zoom: app.map.getZoom(),
                    };
                }"""
            )
            self.assertEqual(console_errors, [])
            self.assertEqual(result["filteredCount"], 498)
            self.assertEqual(
                result["filters"],
                {
                    "query": "",
                    "state": "all",
                    "tier": "all",
                    "jurisdiction": "all",
                    "psych": "all",
                    "minOccupancy": 0,
                    "programs": "all",
                    "minPrea": 0,
                    "verification": "all",
                },
            )
            self.assertLess(abs(result["center"]["lat"] - DEFAULT_LAT), 0.05)
            self.assertLess(abs(result["center"]["lng"] - DEFAULT_LNG), 0.05)
            self.assertEqual(result["zoom"], DEFAULT_ZOOM)
        finally:
            context.close()

    def test_facility_param_overrides_viewport_while_preserving_filters(self) -> None:
        context, page = self._new_page()
        try:
            # First fetch a valid Alabama facility ID from the dataset.
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)
            target = page.evaluate(
                """() => {
                    const f = window.__US_INCARCERATION_APP__.facilities.find(
                        (item) => item.state === 'ALABAMA'
                    );
                    return { id: f.id, lat: f.latitude, lng: f.longitude };
                }"""
            )

            # Open URL with both facility and a distant lat/lng/zoom (Seattle) + state filter.
            url = (
                f"{self.base_url}?facility={target['id']}&state=ALABAMA"
                "&lat=47.6062&lng=-122.3321&zoom=7"
            )
            page.goto(url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)
            page.wait_for_function(
                f"() => window.__US_INCARCERATION_APP__.getState().activeFacilityId === "
                f"'{target['id']}'"
            )

            result = page.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    const st = app.getState();
                    const center = app.map.getCenter();
                    return {
                        stateFilter: st.filters.state,
                        filteredStates: Array.from(new Set(st.filtered.map((f) => f.state))),
                        center: { lat: center.lat, lng: center.lng },
                        zoom: app.map.getZoom(),
                    };
                }"""
            )
            self.assertEqual(result["stateFilter"], "ALABAMA")
            self.assertEqual(result["filteredStates"], ["ALABAMA"])
            # Map should focus near Alabama facility (with vertical popup-clearance offset),
            # not the Seattle lat/lng/zoom params (47.6062, -122.3321).
            self.assertLess(abs(result["center"]["lat"] - target["lat"]), 5.0)
            self.assertLess(abs(result["center"]["lng"] - target["lng"]), 2.0)
            self.assertGreater(abs(result["center"]["lat"] - 47.6062), 5.0)
            self.assertGreater(abs(result["center"]["lng"] - (-122.3321)), 20.0)
        finally:
            context.close()

    def _stub_clipboard_and_copy_share_url(self, page) -> str:
        page.evaluate(
            "() => { window.__copiedText = null; "
            "Object.defineProperty(navigator, 'clipboard', { "
            "value: { writeText: (t) => { window.__copiedText = t; return Promise.resolve(); } "
            "}, configurable: true }); }"
        )
        page.click("#toolbar-copy-link-btn")
        return page.evaluate("() => window.__copiedText")

    def test_popup_close_clears_selection_and_restores_panned_viewport(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # Open facility drawer and select the first facility to open its popup.
            page.click("#facility-drawer-toggle-btn")
            page.wait_for_selector("#facility-tbody tr[data-id] .facility-name-btn")
            first_id = page.get_attribute(
                "#facility-tbody tr[data-id]:first-child .facility-name-btn", "data-id"
            )
            page.click("#facility-tbody tr[data-id]:first-child .facility-name-btn")
            page.wait_for_selector(".leaflet-popup-content-wrapper")

            qs_selected = parse_qs(urlparse(page.url).query)
            self.assertEqual(qs_selected.get("facility"), [first_id])
            self.assertEqual(
                page.evaluate("() => window.__US_INCARCERATION_APP__.getState().activeFacilityId"),
                first_id,
            )

            # Close the popup and verify activeFacilityId, .active-row, and ?facility= are cleared.
            page.click(".leaflet-popup-close-button")
            page.wait_for_function(
                "() => window.__US_INCARCERATION_APP__.getState().activeFacilityId === null"
            )

            qs_after_close = parse_qs(urlparse(page.url).query)
            self.assertNotIn("facility", qs_after_close)
            self.assertEqual(page.locator("#facility-tbody tr.active-row").count(), 0)

            # Pan to Seattle and copy the share URL.
            page.evaluate(
                "() => { window.__US_INCARCERATION_APP__.map.setView([47.6062, -122.3321], 6, "
                "{ animate: false }); }"
            )
            page.wait_for_function("() => window.location.search.includes('zoom=6')")
            copied_url = self._stub_clipboard_and_copy_share_url(page)
            copied_qs = parse_qs(urlparse(copied_url).query)
            self.assertNotIn("facility", copied_qs)

            # Reload resulting URL and confirm panned viewport is restored without jumping back.
            page2 = context.new_page()
            page2.route("**://server.arcgisonline.com/**", lambda route: route.abort())
            page2.route("**://tile.openstreetmap.org/**", lambda route: route.abort())
            page2.goto(copied_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page2)

            restored = page2.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    const center = app.map.getCenter();
                    return {
                        activeFacilityId: app.getState().activeFacilityId,
                        center: { lat: center.lat, lng: center.lng },
                        zoom: app.map.getZoom(),
                        hasPopup: Boolean(app.map._popup && app.map._popup.isOpen()),
                    };
                }"""
            )
            self.assertIsNone(restored["activeFacilityId"])
            self.assertFalse(restored["hasPopup"])
            self.assertLess(abs(restored["center"]["lat"] - 47.6062), 0.05)
            self.assertLess(abs(restored["center"]["lng"] - (-122.3321)), 0.05)
            self.assertEqual(restored["zoom"], 6)
        finally:
            context.close()

    def test_filter_exclusion_and_reset_clear_selection(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # Select first facility in the table drawer.
            page.click("#facility-drawer-toggle-btn")
            page.wait_for_selector("#facility-tbody tr[data-id] .facility-name-btn")
            first_id = page.get_attribute(
                "#facility-tbody tr[data-id]:first-child .facility-name-btn", "data-id"
            )
            first_state = page.evaluate(
                "(id) => window.__US_INCARCERATION_APP__.facilities.find((f) => f.id === id).state",
                first_id,
            )
            page.click("#facility-tbody tr[data-id]:first-child .facility-name-btn")
            page.wait_for_selector(".leaflet-popup-content-wrapper")
            self.assertEqual(
                parse_qs(urlparse(page.url).query).get("facility"),
                [first_id],
            )

            # Apply a state filter that excludes the active facility.
            excluding_state = "TEXAS" if first_state != "TEXAS" else "CALIFORNIA"
            page.click("#toggle-filters-btn")
            page.select_option("#filter-state", excluding_state)
            page.wait_for_function(
                "() => window.__US_INCARCERATION_APP__.getState().activeFacilityId === null "
                "&& !(window.__US_INCARCERATION_APP__.map._popup && "
                "window.__US_INCARCERATION_APP__.map._popup.isOpen())"
            )
            page.wait_for_selector(".leaflet-popup-content-wrapper", state="detached")

            self.assertEqual(page.locator("#facility-tbody tr.active-row").count(), 0)
            self.assertNotIn("facility", parse_qs(urlparse(page.url).query))
            copied_after_exclude = self._stub_clipboard_and_copy_share_url(page)
            self.assertNotIn("facility", parse_qs(urlparse(copied_after_exclude).query))

            # Select a facility inside the filtered state, then click Reset Filters.
            page.wait_for_selector("#facility-tbody tr[data-id] .facility-name-btn")
            filtered_id = page.get_attribute(
                "#facility-tbody tr[data-id]:first-child .facility-name-btn", "data-id"
            )
            page.click("#facility-tbody tr[data-id]:first-child .facility-name-btn")
            page.wait_for_selector(".leaflet-popup-content-wrapper")
            self.assertEqual(
                parse_qs(urlparse(page.url).query).get("facility"),
                [filtered_id],
            )

            page.click("#reset-filters-btn")
            page.wait_for_function(
                "() => window.__US_INCARCERATION_APP__.getState().activeFacilityId === null "
                "&& !(window.__US_INCARCERATION_APP__.map._popup && "
                "window.__US_INCARCERATION_APP__.map._popup.isOpen())"
            )
            page.wait_for_selector(".leaflet-popup-content-wrapper", state="detached")

            self.assertEqual(page.locator("#facility-tbody tr.active-row").count(), 0)
            self.assertNotIn("facility", parse_qs(urlparse(page.url).query))
            copied_after_reset = self._stub_clipboard_and_copy_share_url(page)
            self.assertNotIn("facility", parse_qs(urlparse(copied_after_reset).query))
        finally:
            context.close()

    def test_marker_switch_preserves_second_selection_on_popupclose(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # 1. Switch between two map markers directly while the first popup is open.
            ids = page.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    const entries = app.getFacilityIndex().slice(0, 3);
                    entries[0].hitMarker.fire('click');
                    entries[1].hitMarker.fire('click');
                    return entries.map((e) => e.facility.id);
                }"""
            )
            page.wait_for_selector(".leaflet-popup-content-wrapper")
            self.assertEqual(
                page.evaluate("() => window.__US_INCARCERATION_APP__.getState().activeFacilityId"),
                ids[1],
            )
            self.assertEqual(parse_qs(urlparse(page.url).query).get("facility"), [ids[1]])

            # 2. Switch from the open popup to another facility via the table drawer.
            page.click("#facility-drawer-toggle-btn")
            page.wait_for_selector("#facility-tbody tr[data-id] .facility-name-btn")
            second_row_id = page.get_attribute(
                "#facility-tbody tr[data-id]:nth-child(2) .facility-name-btn", "data-id"
            )
            page.click("#facility-tbody tr[data-id]:nth-child(2) .facility-name-btn")
            page.wait_for_selector(".leaflet-popup-content-wrapper")

            self.assertEqual(
                page.evaluate("() => window.__US_INCARCERATION_APP__.getState().activeFacilityId"),
                second_row_id,
            )
            self.assertEqual(parse_qs(urlparse(page.url).query).get("facility"), [second_row_id])
            self.assertEqual(
                page.get_attribute("#facility-tbody tr.active-row", "data-id"),
                second_row_id,
            )
        finally:
            context.close()

    def test_autocomplete_scoped_to_active_filters_and_routes_through_select_facility(
        self,
    ) -> None:
        context, page = self._new_page()
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # Open drawer so we can verify .active-row highlighting, and filter to CALIFORNIA.
            page.click("#facility-drawer-toggle-btn")
            page.click("#toggle-filters-btn")
            page.select_option("#filter-state", "CALIFORNIA")

            # Type in #search-input and verify autocomplete results are scoped to CALIFORNIA.
            page.focus("#search-input")
            page.fill("#search-input", "correctional")
            page.wait_for_selector("#facility-autocomplete .autocomplete-item")

            autocomplete_info = page.evaluate(
                """() => {
                    const st = window.__US_INCARCERATION_APP__.getState();
                    return {
                        count: st.autocompleteResults.length,
                        states: st.autocompleteResults.map((e) => e.facility.state),
                        firstId: st.autocompleteResults[0].facility.id,
                    };
                }"""
            )
            self.assertGreater(autocomplete_info["count"], 0)
            self.assertTrue(
                all(st == "CALIFORNIA" for st in autocomplete_info["states"]),
                f"Expected only CALIFORNIA autocomplete results, got {autocomplete_info['states']}",
            )

            # Select the first autocomplete suggestion and verify full selectFacility() wiring.
            page.click("#facility-autocomplete .autocomplete-item:first-child")
            page.wait_for_selector(".leaflet-popup-content-wrapper")

            picked_id = autocomplete_info["firstId"]
            result = page.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    const st = app.getState();
                    const activeRow = document.querySelector('#facility-tbody tr.active-row');
                    const emptyState = document.getElementById('filter-empty-state');
                    return {
                        activeFacilityId: st.activeFacilityId,
                        filteredCount: st.filtered.length,
                        activeRowId: activeRow ? activeRow.getAttribute('data-id') : null,
                        emptyStateHidden: emptyState
                            ? emptyState.classList.contains('is-hidden')
                            : null,
                    };
                }"""
            )
            self.assertEqual(result["activeFacilityId"], picked_id)
            self.assertEqual(result["activeRowId"], picked_id)
            self.assertGreater(result["filteredCount"], 0)
            self.assertTrue(result["emptyStateHidden"])
            self.assertEqual(parse_qs(urlparse(page.url).query).get("facility"), [picked_id])
        finally:
            context.close()


    def test_regression_controls_url_round_trip_reset_and_invalid_fallback(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # Default model settings should omit regOutcome and regSe from the URL.
            qs_default = parse_qs(urlparse(page.url).query)
            self.assertNotIn("regOutcome", qs_default)
            self.assertNotIn("regSe", qs_default)

            # Switch outcome to log and SE to classical OLS; verify URL sync.
            page.select_option("#regression-outcome-select", "log")
            page.select_option("#regression-se-select", "ols")
            current_url = page.url
            qs = parse_qs(urlparse(current_url).query)
            self.assertEqual(qs.get("regOutcome"), ["log"])
            self.assertEqual(qs.get("regSe"), ["ols"])

            # Restore in a fresh page.
            page2 = context.new_page()
            page2.route("**://server.arcgisonline.com/**", lambda route: route.abort())
            page2.route("**://tile.openstreetmap.org/**", lambda route: route.abort())
            page2.goto(current_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page2)
            restored = page2.evaluate(
                """() => {
                    const reg = window.__US_INCARCERATION_APP__.getState().regression;
                    return {
                        outcome: reg.outcome,
                        seType: reg.seType,
                        outcomeSelect: document.getElementById('regression-outcome-select').value,
                        seSelect: document.getElementById('regression-se-select').value,
                    };
                }"""
            )
            self.assertEqual(restored["outcome"], "log")
            self.assertEqual(restored["seType"], "ols")
            self.assertEqual(restored["outcomeSelect"], "log")
            self.assertEqual(restored["seSelect"], "ols")

            # Reset filters restores default linear + HC3 and omits params.
            page2.click("#reset-filters-btn")
            qs_reset = parse_qs(urlparse(page2.url).query)
            self.assertNotIn("regOutcome", qs_reset)
            self.assertNotIn("regSe", qs_reset)

            # Invalid regression query params fall back cleanly to linear + HC3.
            page2.goto(
                f"{self.base_url}?regOutcome=invalid&regSe=bogus",
                wait_until="domcontentloaded",
            )
            self._wait_for_app_ready(page2)
            fallback = page2.evaluate(
                """() => {
                    const reg = window.__US_INCARCERATION_APP__.getState().regression;
                    return { outcome: reg.outcome, seType: reg.seType };
                }"""
            )
            self.assertEqual(fallback, {"outcome": "linear", "seType": "hc3"})
        finally:
            context.close()


if __name__ == "__main__":
    unittest.main()
