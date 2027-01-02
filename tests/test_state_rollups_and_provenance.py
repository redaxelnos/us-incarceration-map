#!/usr/bin/env python3
"""Playwright browser tests for null-aware state rollups, CSV export, PREA filter, and provenance."""

from __future__ import annotations

import csv
import functools
import http.server
import io
import socketserver
import threading
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ZERO_VERIFIED_STATES = {"MAINE", "NEBRASKA", "NEW HAMPSHIRE", "OREGON", "VIRGINIA"}
NUMERIC_METRIC_SORT_KEYS = (
    "totalPopulation",
    "weightedOccupancy",
    "highStressShare",
    "totalPrea",
    "preaRate",
    "rateDelta",
)


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return


class _ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


class StateRollupsAndProvenanceTest(unittest.TestCase):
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
        return context, page

    def _wait_for_app_ready(self, page) -> None:
        page.wait_for_function(
            "() => Boolean(window.__US_INCARCERATION_APP__ && "
            "window.__US_INCARCERATION_APP__.facilities.length === 498 && "
            "!window.__US_INCARCERATION_APP__.getState().isRestoringUrl)"
        )

    def test_zero_verified_states_render_na_neutral_and_sort_last(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(
                f"{self.base_url}?verification=all&view=states&drawer=open",
                wait_until="domcontentloaded",
            )
            self._wait_for_app_ready(page)

            rollup_info = page.evaluate(
                """() => {
                    const rollups = window.__US_INCARCERATION_APP__.getState().stateRollups;
                    const byState = {};
                    for (const r of rollups) byState[r.state] = r;
                    const rows = Array.from(document.querySelectorAll('#state-tbody tr[data-state]')).map((tr) => {
                        const cells = Array.from(tr.querySelectorAll('td'));
                        return {
                            state: tr.getAttribute('data-state'),
                            facilitiesText: cells[1].textContent.trim(),
                            metrics: cells.slice(2, 8).map((td) => ({
                                text: td.textContent.trim(),
                                classes: Array.from(td.classList),
                            })),
                        };
                    });
                    return { totalStates: rollups.length, byState, rows };
                }"""
            )

            self.assertEqual(rollup_info["totalStates"], 46)
            rows_by_state = {row["state"]: row for row in rollup_info["rows"]}

            for st in ZERO_VERIFIED_STATES:
                rollup = rollup_info["byState"][st]
                self.assertEqual(rollup["verifiedCount"], 0)
                self.assertEqual(rollup["unmatchedCount"], rollup["facilityCount"])
                for key in (
                    "totalPopulation",
                    "weightedOccupancy",
                    "highStressCount",
                    "highStressShare",
                    "totalPrea",
                    "preaRate",
                    "rateDelta",
                ):
                    self.assertIsNone(rollup[key], f"{st}.{key} should be null")

                row = rows_by_state[st]
                self.assertIn("(0 verified)", row["facilitiesText"])
                for idx, cell in enumerate(row["metrics"]):
                    self.assertEqual(cell["text"], "N/A", f"{st} metric cell {idx} should be N/A")
                    self.assertIn("delta-neutral", cell["classes"])
                    self.assertNotIn("delta-lower", cell["classes"])
                    self.assertNotIn("delta-higher", cell["classes"])

            # Verify sorting every numeric metric column asc and desc keeps all 5 zero-verified states last.
            for sort_key in NUMERIC_METRIC_SORT_KEYS:
                header = page.locator(f'#state-table thead th[data-state-sort="{sort_key}"]')
                for _ in range(2):
                    header.click()
                    ordered_states = page.evaluate(
                        "() => Array.from(document.querySelectorAll('#state-tbody tr[data-state]'))"
                        ".map((tr) => tr.getAttribute('data-state'))"
                    )
                    self.assertEqual(len(ordered_states), 46)
                    self.assertEqual(
                        set(ordered_states[-5:]),
                        ZERO_VERIFIED_STATES,
                        f"Zero-verified states must sort last for {sort_key}",
                    )
        finally:
            context.close()

    def test_state_summary_csv_includes_verified_unmatched_and_na(self) -> None:
        context, page = self._new_page()
        try:
            page.goto(
                f"{self.base_url}?verification=all&view=states&drawer=open",
                wait_until="domcontentloaded",
            )
            self._wait_for_app_ready(page)

            csv_text = page.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    return app.generateStateSummaryCsv(app.getSortedStateRollups());
                }"""
            )
            clean_csv = csv_text.lstrip("\ufeff")
            reader = csv.DictReader(io.StringIO(clean_csv))
            self.assertIsNotNone(reader.fieldnames)
            self.assertIn("Verified Facilities", reader.fieldnames)
            self.assertIn("Unmatched Facilities", reader.fieldnames)

            rows = list(reader)
            self.assertEqual(len(rows), 46)

            metric_cols = (
                "Total Inmates",
                "Weighted Occupancy (%)",
                "High Stress Facilities",
                "High Stress Share (%)",
                "Total PREA Incidents",
                "PREA per 100 Inmates",
                "Delta vs National Baseline",
            )
            zero_verified_seen = set()
            for row in rows:
                mapped = int(row["Mapped Facilities"])
                verified = int(row["Verified Facilities"])
                unmatched = int(row["Unmatched Facilities"])
                self.assertEqual(verified + unmatched, mapped)

                state_upper = row["State"].upper()
                if state_upper in ZERO_VERIFIED_STATES:
                    zero_verified_seen.add(state_upper)
                    self.assertEqual(verified, 0)
                    self.assertEqual(unmatched, mapped)
                    for col in metric_cols:
                        self.assertEqual(row[col], "N/A", f"CSV {state_upper} {col} should be N/A")
                else:
                    self.assertGreater(verified, 0)
                    for col in metric_cols:
                        self.assertNotEqual(row[col], "N/A")

            self.assertEqual(zero_verified_seen, ZERO_VERIFIED_STATES)
        finally:
            context.close()

    def test_dynamic_prea_filter_legacy_url_and_provenance_modal(self) -> None:
        context, page = self._new_page()
        page_errors: list[str] = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        try:
            # Legacy ?minPrea=36 should be safely ignored without errors.
            page.goto(f"{self.base_url}?minPrea=36", wait_until="domcontentloaded")
            self._wait_for_app_ready(page)

            self.assertEqual(page_errors, [])
            prea_state = page.evaluate(
                """() => {
                    const sel = document.getElementById('filter-prea');
                    return {
                        options: Array.from(sel.options).map((o) => ({ value: o.value, text: o.textContent.trim() })),
                        value: sel.value,
                        filterMinPrea: window.__US_INCARCERATION_APP__.getState().filters.minPrea,
                        methodologyText: document.getElementById('manifest-methodology-body').textContent,
                    };
                }"""
            )
            self.assertEqual([o["value"] for o in prea_state["options"]], ["0", "12", "24"])
            self.assertEqual(prea_state["value"], "0")
            self.assertEqual(prea_state["filterMinPrea"], 0)

            # Verify live provenance modal reflects updated prea_scaling counts.
            self.assertIn("12: 297", prea_state["methodologyText"])
            self.assertIn("24: 62", prea_state["methodologyText"])
            self.assertIn("139 unmatched", prea_state["methodologyText"])
            self.assertNotIn("12: 393", prea_state["methodologyText"])

            # Verify populatePreaFilter automatically adds 36 if a future dataset includes it.
            updated_options = page.evaluate(
                """() => {
                    const app = window.__US_INCARCERATION_APP__;
                    const sample = app.facilities.slice();
                    sample.push(Object.assign({}, sample.find((f) => f.metrics_status === 'verified'), {
                        prea_incidents: 36,
                    }));
                    app.populatePreaFilter(sample);
                    return Array.from(document.getElementById('filter-prea').options).map((o) => o.value);
                }"""
            )
            self.assertEqual(updated_options, ["0", "12", "24", "36"])
        finally:
            context.close()


if __name__ == "__main__":
    unittest.main()
