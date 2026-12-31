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

            # Set all 8 filters via UI controls.
            page.fill("#search-input", "correctional")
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
                            dirSearch: document.getElementById('facility-search').value,
                            state: document.getElementById('filter-state').value,
                            tier: document.getElementById('filter-tier').value,
                            dirRisk: document.getElementById('risk-filter').value,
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
            self.assertEqual(restored["inputs"]["dirSearch"], "correctional")
            self.assertEqual(restored["inputs"]["state"], "CALIFORNIA")
            self.assertEqual(restored["inputs"]["tier"], "high_stress")
            self.assertEqual(restored["inputs"]["dirRisk"], "high_stress")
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
            ):
                self.assertNotIn(key, qs_after_filter_reset)
            # Viewport should still be persisted until map view is reset.
            self.assertIn("lat", qs_after_filter_reset)
            self.assertIn("lng", qs_after_filter_reset)
            self.assertIn("zoom", qs_after_filter_reset)

            # Click reset map view control and verify viewport params are omitted.
            page.click(".leaflet-control-reset-btn")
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
            self.assertEqual(result["filteredCount"], 359)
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
                    "verification": "verified",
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


if __name__ == "__main__":
    unittest.main()
