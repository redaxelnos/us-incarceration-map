#!/usr/bin/env python3
"""Playwright browser tests for the client-side printable Fact Sheet generator."""

from __future__ import annotations

import functools
import http.server
import json
import socketserver
import threading
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = json.loads((ROOT / "data" / "data_manifest.json").read_text(encoding="utf-8"))


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return


class _ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


class FactSheetGeneratorTest(unittest.TestCase):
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
        context = self.browser.new_context(
            viewport={"width": 1440, "height": 900},
            accept_downloads=True,
        )
        page = context.new_page()
        page.route("**://server.arcgisonline.com/**", lambda route: route.abort())
        page.route("**://tile.openstreetmap.org/**", lambda route: route.abort())
        return context, page

    def _wait_for_app_ready(self, page) -> None:
        page.wait_for_function(
            "() => Boolean(window.__US_INCARCERATION_APP__ && "
            "window.__US_INCARCERATION_APP__.facilities.length === 498 && "
            "!window.__US_INCARCERATION_APP__.getState().isRestoringUrl)"
        )

    def test_toolbar_popup_state_and_compare_triggers_open_matching_scopes(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(f"{self.base_url}?drawer=open", wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # 1. Drawer toolbar trigger opens National Overview (filtered scope)
            page.click("#toolbar-fact-sheet-btn")
            page.wait_for_selector("#fact-sheet-modal:not([hidden])")
            title_text = page.locator("#fact-sheet-doc-title").text_content() or ""
            self.assertIn("National Facility Overview (498 Mapped Facilities)", title_text)

            paper_text = page.locator("#fact-sheet-paper").text_content() or ""
            self.assertIn(f"v{MANIFEST['dataset_version']}", paper_text)
            self.assertIn(MANIFEST["dataset_sha256"], paper_text)
            self.assertIn("BJS CSFCF", paper_text)
            self.assertIn("PREA Audits", paper_text)
            self.assertIn(f"n = {MANIFEST['regression_sample_size']}", paper_text)
            psych_coef = next(
                c["coefficient"]
                for c in MANIFEST["published_model_coefficients"]
                if c.get("key") == "psychiatric_unit" or c.get("factor") == "Mental Health Unit"
            )
            self.assertIn(f"{psych_coef:.2f}", paper_text)
            self.assertIn("Live client-side OLS", paper_text)
            self.assertIn("139 unmatched facilities", paper_text)

            # Close via Escape and verify focus returns to toolbar trigger
            page.keyboard.press("Escape")
            page.wait_for_selector("#fact-sheet-modal[hidden]", state="attached")
            page.wait_for_function(
                "() => document.activeElement && "
                "document.activeElement.id === 'toolbar-fact-sheet-btn'"
            )

            # 2. State rollup row trigger opens Active State scope
            page.click("#view-states-btn")
            page.wait_for_selector('#state-tbody button[data-state-fact-sheet="CALIFORNIA"]')
            page.click('#state-tbody button[data-state-fact-sheet="CALIFORNIA"]')
            page.wait_for_selector("#fact-sheet-modal:not([hidden])")
            ca_title = page.locator("#fact-sheet-doc-title").text_content() or ""
            self.assertIn("California Policy Fact Sheet", ca_title)
            self.assertEqual(
                page.locator("#fact-sheet-scope-state").get_attribute("aria-selected"),
                "true",
            )
            page.click("#fact-sheet-close-btn")
            page.wait_for_selector("#fact-sheet-modal[hidden]", state="attached")

            # 3. Zero-verified state (MAINE) shows N/A metrics and unmatched disclosure
            page.click('#state-tbody button[data-state-fact-sheet="MAINE"]')
            page.wait_for_selector("#fact-sheet-modal:not([hidden])")
            maine_text = page.locator("#fact-sheet-paper").text_content() or ""
            self.assertIn("Maine Policy Fact Sheet", maine_text)
            self.assertIn("N/A", maine_text)
            self.assertIn("withheld metrics", maine_text)
            page.click("#fact-sheet-close-btn")
            page.wait_for_selector("#fact-sheet-modal[hidden]", state="attached")

            # 4. Facility popup trigger opens Selected Facility scope
            page.click("#view-facilities-btn")
            first_row_btn = page.locator("#facility-tbody .facility-name-btn").first
            first_row_btn.click()
            page.wait_for_selector(".leaflet-popup-content .popup-fact-sheet-btn")
            page.click(".leaflet-popup-content .popup-fact-sheet-btn")
            page.wait_for_selector("#fact-sheet-modal:not([hidden])")
            self.assertEqual(
                page.locator("#fact-sheet-scope-facility").get_attribute("aria-selected"),
                "true",
            )
            fac_text = page.locator("#fact-sheet-paper").text_content() or ""
            self.assertIn("Facility Operational & Clinical Profile", fac_text)
            page.click("#fact-sheet-close-btn")
            page.wait_for_selector("#fact-sheet-modal[hidden]", state="attached")

            # 5. Compare tray trigger opens Compared Cohort scope and scope switcher works
            checkboxes = page.locator("#facility-tbody .compare-checkbox")
            checkboxes.nth(0).check()
            checkboxes.nth(1).check()
            page.wait_for_selector("#compare-tray.visible #compare-fact-sheet-btn")
            page.click("#compare-fact-sheet-btn")
            page.wait_for_selector("#fact-sheet-modal:not([hidden])")
            compare_title = page.locator("#fact-sheet-doc-title").text_content() or ""
            self.assertIn("Facility Comparison Cohort (2 Facilities)", compare_title)
            self.assertEqual(
                page.locator("#fact-sheet-scope-compare").get_attribute("aria-selected"),
                "true",
            )

            # Switch scope inside preview overlay to Filtered View
            page.click("#fact-sheet-scope-filtered")
            filtered_title = page.locator("#fact-sheet-doc-title").text_content() or ""
            self.assertIn("National Facility Overview", filtered_title)
            self.assertEqual(
                page.locator("#fact-sheet-scope-filtered").get_attribute("aria-selected"),
                "true",
            )
        finally:
            context.close()

    def test_focus_trap_citation_copy_html_download_and_print_layout(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(
                f"{self.base_url}?state=CALIFORNIA&drawer=open", wait_until="domcontentloaded"
            )
            self._wait_for_app_ready(page)

            # Capture clipboard writes deterministically without OS clipboard permission prompts
            page.evaluate(
                """() => {
                    window.__copiedTexts = [];
                    Object.defineProperty(navigator, 'clipboard', {
                        configurable: true,
                        value: {
                            writeText: (text) => {
                                window.__copiedTexts.push(text);
                                return Promise.resolve();
                            },
                        },
                    });
                }"""
            )

            page.click("#toolbar-fact-sheet-btn")
            page.wait_for_selector("#fact-sheet-modal:not([hidden])")

            # Verify focus is trapped inside the modal on Tab and Shift+Tab
            page.wait_for_function(
                "() => document.getElementById('fact-sheet-modal').contains(document.activeElement)"
            )
            for _ in range(12):
                page.keyboard.press("Tab")
                inside = page.evaluate(
                    "() => document.getElementById('fact-sheet-modal')"
                    ".contains(document.activeElement)"
                )
                self.assertTrue(inside, "Tab focus escaped #fact-sheet-modal")

            for _ in range(12):
                page.keyboard.press("Shift+Tab")
                inside = page.evaluate(
                    "() => document.getElementById('fact-sheet-modal')"
                    ".contains(document.activeElement)"
                )
                self.assertTrue(inside, "Shift+Tab focus escaped #fact-sheet-modal")

            # Copy Citation copies formatted string and announces via live region
            page.click("#fact-sheet-copy-citation-btn")
            page.wait_for_function(
                "() => window.__copiedTexts && window.__copiedTexts.length === 1"
            )
            citation = page.evaluate("() => window.__copiedTexts[0]")
            self.assertIn("California Policy Fact Sheet", citation)
            self.assertIn(f"Dataset v{MANIFEST['dataset_version']}", citation)
            self.assertIn("BJS CSFCF", citation)
            self.assertIn("PREA Audits", citation)
            self.assertIn(MANIFEST["dataset_sha256"], citation)
            self.assertIn("state=CALIFORNIA", citation)

            page.wait_for_function(
                "() => (document.getElementById('map-live-region').textContent || '')"
                ".includes('Copied citation')"
            )

            # Download HTML produces a self-contained offline HTML document
            with page.expect_download() as dl_info:
                page.click("#fact-sheet-download-btn")
            download = dl_info.value
            self.assertTrue(download.suggested_filename.endswith(".html"))
            html_path = download.path()
            self.assertIsNotNone(html_path)
            standalone_html = Path(html_path).read_text(encoding="utf-8")
            self.assertIn("<!DOCTYPE html>", standalone_html)
            self.assertIn("<style>", standalone_html)
            self.assertNotIn("<script", standalone_html.lower())
            self.assertNotIn("cdn.jsdelivr.net", standalone_html)
            self.assertIn("California Policy Fact Sheet", standalone_html)
            self.assertIn(MANIFEST["dataset_sha256"], standalone_html)

            # Verify standalone HTML renders cleanly offline
            offline_page = context.new_page()
            try:
                offline_page.set_content(standalone_html, wait_until="domcontentloaded")
                offline_title = offline_page.locator("h1.fs-doc-title").text_content() or ""
                self.assertIn("California Policy Fact Sheet", offline_title)
            finally:
                offline_page.close()

            # Emulate @media print and verify light-theme print root without clipped containers
            page.emulate_media(media="print")
            print_styles = page.evaluate(
                """() => {
                    const shell = getComputedStyle(document.getElementById('app-shell'));
                    const modal = getComputedStyle(document.getElementById('fact-sheet-modal'));
                    const root = getComputedStyle(document.getElementById('fact-sheet-print-root'));
                    const body = getComputedStyle(document.body);
                    return {
                        shellDisplay: shell.display,
                        modalDisplay: modal.display,
                        rootDisplay: root.display,
                        rootOverflow: root.overflow,
                        rootBg: root.backgroundColor,
                        bodyBg: body.backgroundColor,
                        bodyOverflow: body.overflow,
                        rootTextLen: (document.getElementById('fact-sheet-print-root').textContent || '').trim().length,
                    };
                }"""
            )
            self.assertEqual(print_styles["shellDisplay"], "none")
            self.assertEqual(print_styles["modalDisplay"], "none")
            self.assertEqual(print_styles["rootDisplay"], "block")
            self.assertEqual(print_styles["rootOverflow"], "visible")
            self.assertEqual(print_styles["rootBg"], "rgb(255, 255, 255)")
            self.assertEqual(print_styles["bodyBg"], "rgb(255, 255, 255)")
            self.assertEqual(print_styles["bodyOverflow"], "visible")
            self.assertGreater(print_styles["rootTextLen"], 200)
        finally:
            context.close()


if __name__ == "__main__":
    unittest.main()
