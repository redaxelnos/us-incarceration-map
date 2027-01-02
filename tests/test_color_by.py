#!/usr/bin/env python3
"""Automated browser tests for the Color-by metric switcher, reactive legend, and URL sync."""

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


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return


class _ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


class ColorByMetricSwitcherTest(unittest.TestCase):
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

    def test_all_seven_metrics_restyle_markers_in_place_and_update_legend(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            # Record original marker object references to verify in-place restyling without rebuild.
            page.evaluate(
                """() => {
                    const idx = window.__US_INCARCERATION_APP__.getFacilityIndex();
                    window.__origIndexRef = idx;
                    window.__origVisual0 = idx[0].visualMarker;
                    window.__origOuter0 = idx[0].outerRing;
                }"""
            )

            expected_bins = {
                "risk_tier": ["high_stress", "standard", "unmatched"],
                "occupancy": ["lt75", "75_90", "90_100", "100_125", "gte125", "unmatched"],
                "staff_ratio": ["lt15", "15_25", "25_35", "35_50", "gte50", "unmatched"],
                "prea_incidents": ["lt12", "12_23", "gte24", "unmatched"],
                "max_custody": ["eq0", "0_10", "10_25", "25_50", "gte50", "unmatched"],
                "active_programs": ["0", "1", "2", "3", "4", "unmatched"],
                "psychiatric_unit": ["yes", "no", "unmatched"],
                "model_residual": [
                    "much_lower",
                    "lower",
                    "near_zero",
                    "higher",
                    "much_higher",
                    "unmatched",
                ],
            }

            for metric_key, expected_keys in expected_bins.items():
                page.select_option("#color-by-select", metric_key)
                snapshot = page.evaluate(
                    """() => {
                        const app = window.__US_INCARCERATION_APP__;
                        const idx = app.getFacilityIndex();
                        const items = Array.from(
                            document.querySelectorAll('#legend-swatches .legend-item')
                        );
                        const binKeys = items.map((el) => el.getAttribute('data-bin-key'));
                        const counts = items.map((el) => {
                            const txt = el.querySelector('.legend-swatch-count')?.textContent || '';
                            const m = txt.match(/\\(([\\d,]+)\\)/);
                            return m ? Number(m[1].replace(/,/g, '')) : -1;
                        });
                        const sizeText = document.querySelector('#map-legend .legend-size')?.textContent || '';
                        return {
                            colorBy: app.getState().colorBy,
                            sameIndex: idx === window.__origIndexRef,
                            sameVisual0: idx[0].visualMarker === window.__origVisual0,
                            sameOuter0: idx[0].outerRing === window.__origOuter0,
                            binKeys,
                            counts,
                            sizeText,
                        };
                    }"""
                )
                self.assertEqual(snapshot["colorBy"], metric_key)
                self.assertTrue(snapshot["sameIndex"], "facilityIndex should not be rebuilt")
                self.assertTrue(snapshot["sameVisual0"], "visualMarker should be restyled in place")
                self.assertTrue(snapshot["sameOuter0"], "outerRing should be restyled in place")
                self.assertEqual(snapshot["binKeys"], expected_keys)
                self.assertEqual(sum(snapshot["counts"]), 498)
                self.assertIn("Circle size = Population", snapshot["sizeText"])
        finally:
            context.close()

    def test_basemap_theme_switch_updates_marker_and_legend_contrast(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            page.select_option("#color-by-select", "psychiatric_unit")
            dark_info = page.evaluate(
                """() => {
                    const idx = window.__US_INCARCERATION_APP__.getFacilityIndex();
                    const psychYes = idx.find(
                        (e) => e.facility.metrics_status !== 'unmatched' && e.facility.psychiatric_unit === true
                    );
                    const psychNo = idx.find(
                        (e) => e.facility.metrics_status !== 'unmatched' && e.facility.psychiatric_unit === false
                    );
                    return {
                        legendLight: document.getElementById('map-legend').classList.contains('is-light-basemap'),
                        yesFill: psychYes.visualMarker.options.fillColor,
                        yesDash: psychYes.visualMarker.options.dashArray,
                        yesOuterStroke: psychYes.outerRing.options.stroke,
                        noFill: psychNo.visualMarker.options.fillColor,
                        noDash: psychNo.visualMarker.options.dashArray,
                        noOuterStroke: psychNo.outerRing.options.stroke,
                    };
                }"""
            )
            self.assertFalse(dark_info["legendLight"])
            self.assertEqual(dark_info["yesFill"], "#14b8a6")
            self.assertEqual(dark_info["yesDash"], "4, 3")
            self.assertTrue(dark_info["yesOuterStroke"])
            self.assertEqual(dark_info["noFill"], "#c084fc")
            self.assertIsNone(dark_info["noDash"])
            self.assertFalse(dark_info["noOuterStroke"])

            # Switch to light basemap theme
            page.evaluate(
                "() => window.__US_INCARCERATION_APP__.applyBasemapMarkerPalette('light')"
            )
            light_info = page.evaluate(
                """() => {
                    const idx = window.__US_INCARCERATION_APP__.getFacilityIndex();
                    const psychYes = idx.find(
                        (e) => e.facility.metrics_status !== 'unmatched' && e.facility.psychiatric_unit === true
                    );
                    const psychNo = idx.find(
                        (e) => e.facility.metrics_status !== 'unmatched' && e.facility.psychiatric_unit === false
                    );
                    return {
                        legendLight: document.getElementById('map-legend').classList.contains('is-light-basemap'),
                        yesFill: psychYes.visualMarker.options.fillColor,
                        yesStroke: psychYes.visualMarker.options.color,
                        yesOuterStroke: psychYes.outerRing.options.stroke,
                        noFill: psychNo.visualMarker.options.fillColor,
                        noOuterStroke: psychNo.outerRing.options.stroke,
                    };
                }"""
            )
            self.assertTrue(light_info["legendLight"])
            self.assertEqual(light_info["yesFill"], "#0f766e")
            self.assertNotEqual(light_info["yesFill"], dark_info["yesFill"])
            self.assertTrue(light_info["yesOuterStroke"])
            self.assertEqual(light_info["noFill"], "#6d28d9")
            self.assertFalse(light_info["noOuterStroke"])
        finally:
            context.close()

    def test_tooltip_highlights_active_metric_and_escapes_html(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            page.select_option("#color-by-select", "occupancy")
            tooltip_check = page.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    const fac = app.facilities.find((f) => f.metrics_status !== 'unmatched');
                    const html = app.buildTooltipHtml(fac);
                    const xssHtml = app.buildTooltipHtml(Object.assign({}, fac, {
                        name: '<img src=x onerror=alert(1)>',
                        state: '<script>evil()</script>',
                    }));
                    return { html, xssHtml, expectedOcc: fac.occupancy.toFixed(1) };
                }"""
            )
            self.assertIn("tooltip-metric-highlight", tooltip_check["html"])
            self.assertIn(f"Occupancy: {tooltip_check['expectedOcc']}%", tooltip_check["html"])
            self.assertNotIn("<script>", tooltip_check["xssHtml"])
            self.assertNotIn("<img ", tooltip_check["xssHtml"])
            self.assertIn("&lt;script&gt;", tooltip_check["xssHtml"])
        finally:
            context.close()

    def test_filters_preserve_color_by_and_reset_restores_risk_tier(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            page.select_option("#color-by-select", "occupancy")
            # Reset button should become visible even when only colorBy is non-default.
            self.assertFalse(
                page.evaluate(
                    "() => document.getElementById('reset-filters-btn').classList.contains('is-hidden')"
                )
            )

            # Apply a state filter; colorBy must stay 'occupancy' and legend counts must shrink.
            page.click("#toggle-filters-btn")
            page.select_option("#filter-state", "CALIFORNIA")
            filtered_state = page.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    const counts = Array.from(
                        document.querySelectorAll('#legend-swatches .legend-swatch-count')
                    ).map((el) => {
                        const m = (el.textContent || '').match(/\\(([\\d,]+)\\)/);
                        return m ? Number(m[1].replace(/,/g, '')) : 0;
                    });
                    return {
                        colorBy: app.getState().colorBy,
                        filteredLen: app.getState().filtered.length,
                        legendTotal: counts.reduce((a, b) => a + b, 0),
                    };
                }"""
            )
            self.assertEqual(filtered_state["colorBy"], "occupancy")
            self.assertGreater(filtered_state["filteredLen"], 0)
            self.assertLess(filtered_state["filteredLen"], 498)
            self.assertEqual(filtered_state["legendTotal"], filtered_state["filteredLen"])

            # Click Reset: colorBy should return to risk_tier and URL should omit colorBy.
            page.click("#reset-filters-btn")
            reset_state = page.evaluate(
                """() => ({
                    colorBy: window.__US_INCARCERATION_APP__.getState().colorBy,
                    selectVal: document.getElementById('color-by-select').value,
                    search: window.location.search,
                })"""
            )
            self.assertEqual(reset_state["colorBy"], "risk_tier")
            self.assertEqual(reset_state["selectVal"], "risk_tier")
            self.assertNotIn("colorBy", parse_qs(urlparse(page.url).query))
        finally:
            context.close()

    def test_url_sync_round_trip_and_invalid_fallback(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(f"{self.base_url}?colorBy=occupancy", wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            restored = page.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    const binKeys = Array.from(
                        document.querySelectorAll('#legend-swatches .legend-item')
                    ).map((el) => el.getAttribute('data-bin-key'));
                    const highOcc = app.getFacilityIndex().find(
                        (e) => e.facility.metrics_status !== 'unmatched' && e.facility.occupancy >= 125
                    );
                    return {
                        colorBy: app.getState().colorBy,
                        selectVal: document.getElementById('color-by-select').value,
                        binKeys,
                        highOccFill: highOcc ? highOcc.visualMarker.options.fillColor : null,
                    };
                }"""
            )
            self.assertEqual(restored["colorBy"], "occupancy")
            self.assertEqual(restored["selectVal"], "occupancy")
            self.assertEqual(
                restored["binKeys"],
                ["lt75", "75_90", "90_100", "100_125", "gte125", "unmatched"],
            )
            self.assertEqual(restored["highOccFill"], "#ef4444")

            # Invalid colorBy query parameter must fall back to risk_tier cleanly.
            page.goto(f"{self.base_url}?colorBy=invalid_metric", wait_until="domcontentloaded")
            self._wait_for_app_ready(page)
            fallback = page.evaluate(
                """() => ({
                    colorBy: window.__US_INCARCERATION_APP__.getState().colorBy,
                    selectVal: document.getElementById('color-by-select').value,
                })"""
            )
            self.assertEqual(fallback["colorBy"], "risk_tier")
            self.assertEqual(fallback["selectVal"], "risk_tier")
        finally:
            context.close()


    def test_live_ols_parity_controls_and_residual_url_round_trip(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(f"{self.base_url}?colorBy=model_residual", wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            baseline = page.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    const st = app.getState();
                    const reg = st.regression.result;
                    const manifest = st.manifest;
                    return {
                        colorBy: st.colorBy,
                        selectVal: document.getElementById('color-by-select').value,
                        ok: reg.ok,
                        n: reg.sampleSize,
                        manifestN: manifest.regression_sample_size,
                        r2: reg.rSquared,
                        manifestR2: manifest.regression_baseline.linear_hc3.r_squared,
                        psychCoef: reg.coefficients.find((c) => c.key === 'psychiatric_unit').coefficient,
                        manifestPsychCoef: manifest.regression_baseline.linear_hc3.coefficients.find(
                            (c) => c.key === 'psychiatric_unit'
                        ).coefficient,
                        noteText: document.getElementById('regression-sample-note').textContent,
                    };
                }"""
            )
            self.assertEqual(baseline["colorBy"], "model_residual")
            self.assertEqual(baseline["selectVal"], "model_residual")
            self.assertTrue(baseline["ok"])
            self.assertEqual(baseline["n"], baseline["manifestN"])
            self.assertAlmostEqual(baseline["r2"], baseline["manifestR2"], places=3)
            self.assertAlmostEqual(baseline["psychCoef"], baseline["manifestPsychCoef"], places=3)
            self.assertIn("Live OLS", baseline["noteText"])

            # Switching to log outcome must recalculate live and sync URL parameter.
            page.select_option("#regression-outcome-select", "log")
            log_state = page.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    const st = app.getState();
                    return {
                        outcome: st.regression.outcome,
                        r2: st.regression.result.rSquared,
                        manifestLogR2: st.manifest.regression_baseline.log_hc3.r_squared,
                    };
                }"""
            )
            self.assertEqual(log_state["outcome"], "log")
            self.assertAlmostEqual(log_state["r2"], log_state["manifestLogR2"], places=3)
            self.assertEqual(parse_qs(urlparse(page.url).query).get("regOutcome"), ["log"])

            # Filtering to a single state must recompute live OLS on that state's verified subset.
            page.click("#toggle-filters-btn")
            page.select_option("#filter-state", "TEXAS")
            tx_state = page.evaluate(
                """() => {
                    const reg = window.__US_INCARCERATION_APP__.getState().regression.result;
                    return { ok: reg.ok, n: reg.sampleSize };
                }"""
            )
            self.assertTrue(tx_state["ok"])
            self.assertLess(tx_state["n"], baseline["n"])
        finally:
            context.close()


if __name__ == "__main__":
    unittest.main()
