#!/usr/bin/env python3
"""Automated browser tests for WCAG 2.2 virtualization and overlay focus primitives."""

from __future__ import annotations

import functools
import http.server
import socketserver
import threading
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return


class _ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


class AccessibilityPrimitivesTest(unittest.TestCase):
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

    def _new_page(self, width: int = 1440, height: int = 900):
        context = self.browser.new_context(viewport={"width": width, "height": height})
        page = context.new_page()
        page.route("**://server.arcgisonline.com/**", lambda route: route.abort())
        page.route("**://tile.openstreetmap.org/**", lambda route: route.abort())
        page.route("**://fonts.googleapis.com/**", lambda route: route.abort())
        page.route("**://fonts.gstatic.com/**", lambda route: route.abort())
        return context, page

    def _wait_for_app_ready(self, page) -> None:
        page.wait_for_function(
            "() => Boolean(window.__US_INCARCERATION_APP__ && "
            "window.__US_INCARCERATION_APP__.facilities.length === 498 && "
            "!window.__US_INCARCERATION_APP__.getState().isRestoringUrl)"
        )

    def test_virtualized_table_tab_and_shift_tab_preserves_focus_and_reconciles_dom(self) -> None:
        context, page = self._new_page(1440, 900)
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # Open the bottom facilities drawer.
            page.click("#facility-drawer-toggle-btn")
            page.wait_for_selector("#facility-tbody tr[data-id]")

            # Focus the first facility name button and record a DOM node reference on row 10.
            page.focus("#facility-tbody tr[data-id]:first-child .facility-name-btn")
            page.evaluate(
                """() => {
                    const rows = document.querySelectorAll('#facility-tbody tr[data-id]');
                    window.__trackedRow = rows[8] || rows[rows.length - 1];
                    window.__trackedId = window.__trackedRow.getAttribute('data-id');
                }"""
            )

            # Tab through many controls across virtual window boundaries.
            for _ in range(45):
                page.keyboard.press("Tab")
                active_tag = page.evaluate(
                    """() => ({
                        tag: document.activeElement ? document.activeElement.tagName : null,
                        inTbody: Boolean(
                            document.getElementById('facility-tbody').contains(
                                document.activeElement
                            )
                        )
                    })"""
                )
                self.assertNotEqual(active_tag["tag"], "BODY", "Focus dropped to document.body")
                self.assertTrue(
                    active_tag["inTbody"], "Focus left #facility-tbody during sequential Tab"
                )

            # Confirm the virtual window actually shifted (start > 0).
            win_start = page.evaluate(
                "() => window.__US_INCARCERATION_APP__.getMetrics().tableWindow.start"
            )
            self.assertGreater(win_start, 0, "Expected virtual window start index to advance")

            # Shift+Tab back up and verify focus never drops and is never obscured by sticky thead.
            for _ in range(25):
                page.keyboard.press("Shift+Tab")
                check = page.evaluate(
                    """() => {
                        const el = document.activeElement;
                        const thead = document.querySelector('#facility-table thead');
                        const elRect = el.getBoundingClientRect();
                        const theadRect = thead.getBoundingClientRect();
                        return {
                            tag: el.tagName,
                            inTbody: document.getElementById('facility-tbody').contains(el),
                            elTop: elRect.top,
                            theadBottom: theadRect.bottom,
                        };
                    }"""
                )
                self.assertNotEqual(check["tag"], "BODY")
                self.assertTrue(check["inTbody"])
                self.assertGreaterEqual(
                    check["elTop"] + 1,
                    check["theadBottom"],
                    f"Focused control obscured under sticky thead: {check}",
                )

            # Verify DOM reconciliation preserved existing row nodes when scrolling slightly.
            preserved = page.evaluate(
                """() => {
                    const current = document.querySelector(
                        `#facility-tbody tr[data-id="${CSS.escape(window.__trackedId)}"]`
                    );
                    return current === window.__trackedRow;
                }"""
            )
            self.assertTrue(preserved, "Expected existing row DOM node to be reconciled in place")
        finally:
            context.close()

    def test_popup_focus_and_escape_restoration_from_table_and_autocomplete(self) -> None:
        context, page = self._new_page(1440, 900)
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # 1. Open popup from table row button.
            page.click("#facility-drawer-toggle-btn")
            page.wait_for_selector("#facility-tbody tr[data-id] .facility-name-btn")

            first_id = page.get_attribute(
                "#facility-tbody tr[data-id]:first-child .facility-name-btn", "data-id"
            )
            page.click("#facility-tbody tr[data-id]:first-child .facility-name-btn")
            page.wait_for_selector(".leaflet-popup-content-wrapper")

            focused_in_popup = page.evaluate(
                "() => Boolean(document.activeElement && "
                "document.activeElement.classList.contains('leaflet-popup-content-wrapper'))"
            )
            self.assertTrue(focused_in_popup, "Expected focus to move to popup wrapper")

            # Force table scroll far away so the triggering row leaves the virtual window!
            page.evaluate(
                """() => {
                    const wrap = document.getElementById('facility-table-wrap');
                    wrap.scrollTop = 2500;
                    wrap.dispatchEvent(new Event('scroll'));
                }"""
            )
            page.wait_for_timeout(120)

            # Press Escape: popup closes and focus restores to the triggering row button.
            page.keyboard.press("Escape")
            page.wait_for_function(
                "(id) => Boolean(document.activeElement && "
                "document.activeElement.classList.contains('facility-name-btn') && "
                "document.activeElement.getAttribute('data-id') === id)",
                arg=first_id,
            )

            # 2. Autocomplete selection moves focus to popup and Escape returns to #search-input.
            page.focus("#search-input")
            page.fill("#search-input", "correctional")
            page.wait_for_selector("#facility-autocomplete .autocomplete-item")
            page.click("#facility-autocomplete .autocomplete-item:first-child")
            page.wait_for_function(
                "() => Boolean(document.activeElement && "
                "document.activeElement.classList.contains('leaflet-popup-content-wrapper'))"
            )

            page.keyboard.press("Escape")
            page.wait_for_function(
                "() => document.activeElement && document.activeElement.id === 'search-input'"
            )
        finally:
            context.close()

    def test_mobile_narrative_drawer_modal_trap_escape_and_aria_sync(self) -> None:
        context, page = self._new_page(375, 812)
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # Initially collapsed on mobile; both toggles report aria-expanded="false".
            self.assertEqual(page.get_attribute("#mobile-drawer-open", "aria-expanded"), "false")
            self.assertEqual(
                page.get_attribute("#mobile-drawer-open", "aria-controls"), "narrative-panel"
            )
            self.assertEqual(page.get_attribute("#drawer-toggle", "aria-expanded"), "false")

            # Open mobile drawer.
            page.click("#mobile-drawer-open")
            page.wait_for_function(
                "() => document.getElementById('narrative-panel').contains(document.activeElement)"
            )

            self.assertEqual(page.get_attribute("#mobile-drawer-open", "aria-expanded"), "true")
            self.assertEqual(page.get_attribute("#drawer-toggle", "aria-expanded"), "true")
            self.assertEqual(page.get_attribute("#narrative-panel", "aria-modal"), "true")
            self.assertTrue(
                page.evaluate("() => Boolean(document.getElementById('map-workspace').inert)")
            )

            # Shift+Tab from first focusable wraps to last focusable inside #narrative-panel.
            page.keyboard.press("Shift+Tab")
            inside_after_shift_tab = page.evaluate(
                "() => document.getElementById('narrative-panel').contains(document.activeElement)"
            )
            self.assertTrue(inside_after_shift_tab, "Focus escaped modal mobile drawer")

            # Tab from last focusable wraps back to first focusable inside #narrative-panel.
            page.keyboard.press("Tab")
            inside_after_tab = page.evaluate(
                "() => document.getElementById('narrative-panel').contains(document.activeElement)"
            )
            self.assertTrue(inside_after_tab, "Focus escaped modal mobile drawer on Tab")

            # Escape closes drawer, removes inert, and returns focus to #mobile-drawer-open.
            page.keyboard.press("Escape")
            page.wait_for_function(
                "() => document.activeElement && document.activeElement.id === 'mobile-drawer-open'"
            )
            self.assertEqual(page.get_attribute("#mobile-drawer-open", "aria-expanded"), "false")
            self.assertEqual(page.get_attribute("#drawer-toggle", "aria-expanded"), "false")
            self.assertFalse(
                page.evaluate("() => Boolean(document.getElementById('map-workspace').inert)")
            )
        finally:
            context.close()

    def test_leaflet_layer_control_keyboard_activation_escape_and_aria_expanded(self) -> None:
        context, page = self._new_page(1440, 900)
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            toggle = ".leaflet-control-layers-toggle"
            self.assertEqual(page.get_attribute(toggle, "aria-expanded"), "false")

            # Space expands layers panel and updates aria-expanded="true".
            page.focus(toggle)
            page.keyboard.press(" ")
            page.wait_for_function(
                "() => document.querySelector('.leaflet-control-layers-toggle')"
                ".getAttribute('aria-expanded') === 'true'"
            )

            # Escape collapses layers panel and returns focus to toggle.
            page.keyboard.press("Escape")
            page.wait_for_function(
                "() => document.querySelector('.leaflet-control-layers-toggle')"
                ".getAttribute('aria-expanded') === 'false' && "
                "document.activeElement === document.querySelector('.leaflet-control-layers-toggle')"
            )

            # Enter also expands layers panel.
            page.keyboard.press("Enter")
            page.wait_for_function(
                "() => document.querySelector('.leaflet-control-layers-toggle')"
                ".getAttribute('aria-expanded') === 'true'"
            )
            page.keyboard.press("Escape")
            page.wait_for_function(
                "() => document.querySelector('.leaflet-control-layers-toggle')"
                ".getAttribute('aria-expanded') === 'false'"
            )
        finally:
            context.close()

    def test_200_percent_text_zoom_expands_rows_without_clipping(self) -> None:
        context, page = self._new_page(1280, 800)
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            page.click("#facility-drawer-toggle-btn")
            page.wait_for_selector("#facility-tbody tr[data-id]")

            # Simulate 200% text resize (WCAG 2.2 SC 1.4.4).
            page.add_style_tag(content="html { font-size: 200% !important; }")
            page.wait_for_timeout(150)

            metrics = page.evaluate(
                """() => {
                    const rows = Array.from(
                        document.querySelectorAll('#facility-tbody tr[data-id]')
                    ).slice(0, 8);
                    let maxHeight = 0;
                    let clippedCount = 0;
                    for (const row of rows) {
                        const rect = row.getBoundingClientRect();
                        if (rect.height > maxHeight) maxHeight = rect.height;
                        const nameEl = row.querySelector('.cell-facility-name');
                        if (nameEl && nameEl.scrollHeight > nameEl.clientHeight + 2) {
                            clippedCount += 1;
                        }
                    }
                    return { count: rows.length, maxHeight, clippedCount };
                }"""
            )
            self.assertGreater(metrics["count"], 0)
            self.assertGreater(
                metrics["maxHeight"], 34, "Expected wrapped rows to expand beyond 34px"
            )
            self.assertEqual(metrics["clippedCount"], 0, "Expected zero clipped facility names")
        finally:
            context.close()

    def test_320x256_mobile_reflow_filter_scroll_stacking_and_no_horizontal_overflow(self) -> None:
        context, page = self._new_page(320, 256)
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # Expand mobile filters.
            page.click("#toggle-filters-btn")
            page.wait_for_selector("#filter-controls-group.is-open")

            layout = page.evaluate(
                """() => {
                    const bar = document.getElementById('facility-filter-bar');
                    const group = document.getElementById('filter-controls-group');
                    const drawer = document.getElementById('facility-drawer');
                    const barZ = Number(getComputedStyle(bar).zIndex) || 0;
                    const drawerZ = Number(getComputedStyle(drawer).zIndex) || 0;
                    const groupStyle = getComputedStyle(group);
                    const groupRect = group.getBoundingClientRect();
                    const hitEl = document.elementFromPoint(
                        Math.round(groupRect.left + groupRect.width / 2),
                        Math.round(groupRect.top + Math.min(20, groupRect.height / 2))
                    );
                    return {
                        docScrollWidth: document.documentElement.scrollWidth,
                        innerWidth: window.innerWidth,
                        barZ,
                        drawerZ,
                        overflowY: groupStyle.overflowY,
                        scrollHeight: group.scrollHeight,
                        clientHeight: group.clientHeight,
                        hitInsideBar: Boolean(hitEl && bar.contains(hitEl)),
                    };
                }"""
            )
            self.assertLessEqual(
                layout["docScrollWidth"],
                layout["innerWidth"],
                f"Horizontal overflow at 320x256: {layout}",
            )
            self.assertGreater(layout["barZ"], layout["drawerZ"])
            self.assertIn(layout["overflowY"], ("auto", "scroll"))
            self.assertGreater(layout["scrollHeight"], layout["clientHeight"])
            self.assertTrue(
                layout["hitInsideBar"],
                "Expanded filter controls were covered by another element",
            )
        finally:
            context.close()

    def test_map_focus_indicator_and_landmark_aria_semantics(self) -> None:
        context, page = self._new_page(1440, 900)
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # Verify #compare-tray role="region" and aria-label.
            self.assertEqual(page.get_attribute("#compare-tray", "role"), "region")
            self.assertTrue(bool(page.get_attribute("#compare-tray", "aria-label")))

            # Verify .drawer-nav .nav-link aria-current="location" updates on click.
            self.assertEqual(
                page.get_attribute(
                    '.drawer-nav .nav-link[data-section="overview"]', "aria-current"
                ),
                "location",
            )
            page.click('.drawer-nav .nav-link[data-section="methodology"]')
            self.assertEqual(
                page.get_attribute(
                    '.drawer-nav .nav-link[data-section="methodology"]', "aria-current"
                ),
                "location",
            )
            self.assertIsNone(
                page.get_attribute('.drawer-nav .nav-link[data-section="overview"]', "aria-current")
            )

            # Verify #map-container receives keyboard focus with visible inset ring.
            page.keyboard.press("Tab")
            page.focus("#map-container")
            # Trigger keyboard modality via ArrowRight so :focus-visible matches.
            page.keyboard.press("ArrowRight")
            map_focus = page.evaluate(
                """() => {
                    const el = document.getElementById('map-container');
                    const style = getComputedStyle(el);
                    const afterStyle = getComputedStyle(el, '::after');
                    return {
                        matchesFocusVisible: el.matches(':focus-visible'),
                        outlineStyle: style.outlineStyle,
                        outlineWidth: style.outlineWidth,
                        afterBoxShadow: afterStyle.boxShadow,
                    };
                }"""
            )
            self.assertTrue(map_focus["matchesFocusVisible"])
            self.assertNotEqual(map_focus["outlineStyle"], "none")
            self.assertIn("255, 211, 42", map_focus["afterBoxShadow"])

            # Verify desktop narrative drawer stays non-modal (#map-workspace not inert).
            self.assertFalse(
                page.evaluate("() => Boolean(document.getElementById('map-workspace').inert)")
            )
        finally:
            context.close()


if __name__ == "__main__":
    unittest.main()
