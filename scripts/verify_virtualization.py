#!/usr/bin/env python3
"""End-to-end Playwright regression test for list virtualization and incremental checkbox sync."""

from __future__ import annotations

import argparse
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
MAX_COMBINED_NODES = 700
EXPECTED_FACILITIES = 498
EXPECTED_VERIFIED = 359
EXPECTED_FLAGGED = 139


class _QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return


def _start_server(directory: Path) -> tuple[ThreadingHTTPServer, int]:
    handler = partial(_QuietHandler, directory=str(directory))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def _setup_routes(page: Page, port: int) -> None:
    local_prefix = f"http://127.0.0.1:{port}"
    page.route(
        "**/*",
        lambda route: (
            route.continue_()
            if route.request.url.startswith(local_prefix) or "cdn.jsdelivr.net" in route.request.url
            else route.abort()
        ),
    )


def _wait_ready(page: Page) -> None:
    page.wait_for_function("() => Boolean(window.__US_INCARCERATION_APP__)", timeout=15000)
    page.wait_for_timeout(150)


def run_regression_suite(screenshot_dir: Path | None = None) -> None:
    server, port = _start_server(ROOT)
    base_url = f"http://127.0.0.1:{port}/index.html"

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                headless=True,
                args=["--no-sandbox", "--disable-dev-shm-usage"],
            )

            # 1. Desktop open drawer: bounded DOM, single-pass startup, SVG sprite
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            _setup_routes(page, port)
            page.goto(base_url, wait_until="domcontentloaded")
            _wait_ready(page)

            initial = page.evaluate("""() => {
                const app = window.__US_INCARCERATION_APP__;
                const tbody = document.getElementById('facility-tbody');
                const dirList = document.getElementById('facility-directory-list');
                return {
                    tbodyNodes: tbody.querySelectorAll('*').length,
                    dirNodes: dirList.querySelectorAll('*').length,
                    metrics: app.getMetrics(),
                    dirStatus: document.getElementById('directory-status').textContent.trim(),
                    rowCount: document.getElementById('drawer-row-count').textContent.trim(),
                    exportCount: document.getElementById('export-all-count').textContent.trim(),
                    hasSymbol: Boolean(document.querySelector('svg.svg-sprite symbol#icon-link')),
                    useCount: tbody.querySelectorAll('.row-copy-btn svg use[href="#icon-link"]').length,
                    rowCountMounted: tbody.querySelectorAll('tr[data-id]').length,
                };
            }""")
            combined = initial["tbodyNodes"] + initial["dirNodes"]
            assert combined < MAX_COMBINED_NODES, (
                f"Combined DOM nodes {combined} >= {MAX_COMBINED_NODES}"
            )
            assert initial["metrics"]["renderTableCount"] == 1, (
                f"Expected 1 renderTable call on open startup, got "
                f"{initial['metrics']['renderTableCount']}"
            )
            assert (
                initial["dirStatus"]
                == f"Showing {EXPECTED_VERIFIED} of {EXPECTED_FACILITIES} facilities"
            )
            assert (
                initial["rowCount"]
                == f"{EXPECTED_VERIFIED} Verified / {EXPECTED_FACILITIES} Mapped Facilities"
            )
            assert initial["exportCount"] == f"{EXPECTED_VERIFIED} rows"
            assert initial["hasSymbol"], "Missing shared <symbol id='icon-link'>"
            assert initial["useCount"] == initial["rowCountMounted"] > 0

            # Switch to all mapped facilities (498 total: 359 verified + 139 flagged)
            all_mode = page.evaluate("""() => {
                const sel = document.getElementById('filter-verification');
                sel.value = 'all';
                sel.dispatchEvent(new Event('change', { bubbles: true }));
                const tbody = document.getElementById('facility-tbody');
                const dirList = document.getElementById('facility-directory-list');
                return {
                    tbodyNodes: tbody.querySelectorAll('*').length,
                    dirNodes: dirList.querySelectorAll('*').length,
                    dirStatus: document.getElementById('directory-status').textContent.trim(),
                    rowCount: document.getElementById('drawer-row-count').textContent.trim(),
                    exportCount: document.getElementById('export-all-count').textContent.trim(),
                };
            }""")
            combined_all = all_mode["tbodyNodes"] + all_mode["dirNodes"]
            assert combined_all < MAX_COMBINED_NODES, (
                f"Combined DOM nodes in 'all' mode {combined_all} >= {MAX_COMBINED_NODES}"
            )
            assert (
                all_mode["dirStatus"]
                == f"Showing {EXPECTED_FACILITIES} of {EXPECTED_FACILITIES} facilities"
            )
            assert all_mode["rowCount"] == (
                f"{EXPECTED_FACILITIES} Mapped Facilities "
                f"({EXPECTED_VERIFIED} Verified, {EXPECTED_FLAGGED} Flagged)"
            )
            assert all_mode["exportCount"] == f"{EXPECTED_FACILITIES} rows"

            if screenshot_dir is not None:
                page.screenshot(path=str(screenshot_dir / "desktop_open.png"), full_page=False)

            # 2. Scroll table down, toggle 4 compare checkboxes & clear without rewriting tbody
            compare_check = page.evaluate("""() => {
                const app = window.__US_INCARCERATION_APP__;
                const wrap = document.querySelector('.drawer-table-wrap');
                const tbody = document.getElementById('facility-tbody');
                wrap.scrollTop = 1200;
                wrap.dispatchEvent(new Event('scroll'));
                return new Promise((resolve) => {
                    requestAnimationFrame(() => requestAnimationFrame(() => {
                        const scrollBefore = wrap.scrollTop;
                        const renderCountBefore = app.getMetrics().renderTableCount;
                        const rows = Array.from(tbody.querySelectorAll('tr[data-id]'));
                        const anchorRow = rows[0];
                        for (let i = 0; i < 4; i++) {
                            rows[i].querySelector('.compare-checkbox').click();
                        }
                        const fifthCb = rows[4].querySelector('.compare-checkbox');
                        const afterFour = {
                            anchorConnected: anchorRow.isConnected,
                            scrollAfterToggle: wrap.scrollTop,
                            renderCountAfterToggle: app.getMetrics().renderTableCount,
                            fifthDisabled: fifthCb.disabled,
                            fifthTitle: fifthCb.title,
                            compareLen: app.getState().compareIds.length,
                        };
                        return resolve({ scrollBefore, renderCountBefore, afterFour });
                    }));
                });
            }""")
            assert compare_check["afterFour"]["anchorConnected"], (
                "<tr> was replaced on toggleCompare"
            )
            assert compare_check["afterFour"]["scrollAfterToggle"] == compare_check["scrollBefore"]
            assert (
                compare_check["afterFour"]["renderCountAfterToggle"]
                == compare_check["renderCountBefore"]
            )
            assert compare_check["afterFour"]["fifthDisabled"], (
                "5th checkbox should be disabled at limit"
            )
            assert compare_check["afterFour"]["compareLen"] == 4

            if screenshot_dir is not None:
                page.screenshot(
                    path=str(screenshot_dir / "desktop_scrolled_compare.png"),
                    full_page=False,
                )

            clear_check = page.evaluate("""() => {
                const app = window.__US_INCARCERATION_APP__;
                const wrap = document.querySelector('.drawer-table-wrap');
                const tbody = document.getElementById('facility-tbody');
                const anchorRow = tbody.querySelector('tr[data-id]');
                const scrollBefore = wrap.scrollTop;
                const renderCountBefore = app.getMetrics().renderTableCount;
                document.getElementById('compare-clear-btn').click();
                const anyCheckedOrDisabled = Array.from(
                    tbody.querySelectorAll('.compare-checkbox')
                ).some((cb) => cb.checked || cb.disabled);
                return {
                    anchorConnected: anchorRow.isConnected,
                    scrollAfter: wrap.scrollTop,
                    scrollBefore,
                    renderCountAfter: app.getMetrics().renderTableCount,
                    renderCountBefore,
                    anyCheckedOrDisabled,
                    compareLen: app.getState().compareIds.length,
                };
            }""")
            assert clear_check["anchorConnected"], "<tr> was replaced on #compare-clear-btn"
            assert clear_check["scrollAfter"] == clear_check["scrollBefore"]
            assert clear_check["renderCountAfter"] == clear_check["renderCountBefore"]
            assert not clear_check["anyCheckedOrDisabled"]
            assert clear_check["compareLen"] == 0

            # 3. Scroll table and directory all the way to the bottom (498th item)
            bottom_check = page.evaluate("""() => {
                const app = window.__US_INCARCERATION_APP__;
                const st = app.getState();
                const lastTableId = st.sortedFiltered[st.sortedFiltered.length - 1].id;
                const lastDirId = st.directoryFacilities[st.directoryFacilities.length - 1].id;

                const wrap = document.querySelector('.drawer-table-wrap');
                const dirList = document.getElementById('facility-directory-list');
                wrap.scrollTop = wrap.scrollHeight;
                wrap.dispatchEvent(new Event('scroll'));
                dirList.scrollTop = dirList.scrollHeight;
                dirList.dispatchEvent(new Event('scroll'));

                return new Promise((resolve) => {
                    requestAnimationFrame(() => requestAnimationFrame(() => {
                        const tbody = document.getElementById('facility-tbody');
                        const lastRowMounted = Boolean(
                            tbody.querySelector(`tr[data-id="${CSS.escape(lastTableId)}"]`)
                        );
                        const lastDirBtn = dirList.querySelector(
                            `button.directory-item[data-id="${CSS.escape(lastDirId)}"]`
                        );
                        const combinedAtBottom =
                            tbody.querySelectorAll('*').length +
                            dirList.querySelectorAll('*').length;
                        if (lastDirBtn) lastDirBtn.click();
                        const popupOpen = Boolean(document.querySelector('.leaflet-popup'));
                        resolve({
                            lastRowMounted,
                            lastDirMounted: Boolean(lastDirBtn),
                            combinedAtBottom,
                            popupOpen,
                            lastTableId,
                        });
                    }));
                });
            }""")
            assert bottom_check["lastRowMounted"], "Last table row (498th) not reachable at bottom"
            assert bottom_check["lastDirMounted"], (
                "Last directory item (498th) not reachable at bottom"
            )
            assert bottom_check["combinedAtBottom"] < MAX_COMBINED_NODES
            assert bottom_check["popupOpen"], "Delegated directory click did not open map popup"
            last_table_id = bottom_check["lastTableId"]

            # 4. Sort header + CSV generation against full 498 dataset
            sort_csv_check = page.evaluate("""() => {
                const app = window.__US_INCARCERATION_APP__;
                document.querySelector('#facility-table thead th[data-sort="population"]').click();
                const st = app.getState();
                const csvLines = app.generateCsv(st.filtered).trim().split('\\n');
                return {
                    sortKey: st.sortKey,
                    sortedLen: st.sortedFiltered.length,
                    exportCount: document.getElementById('export-all-count').textContent.trim(),
                    csvRowCount: csvLines.length - 1,
                };
            }""")
            assert sort_csv_check["sortKey"] == "population"
            assert sort_csv_check["sortedLen"] == EXPECTED_FACILITIES
            assert sort_csv_check["exportCount"] == f"{EXPECTED_FACILITIES} rows"
            assert sort_csv_check["csvRowCount"] == EXPECTED_FACILITIES
            context.close()

            # 5. Deep link (?facility=<last_table_id>) scrolls to and highlights off-screen row
            deep_ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            deep_page = deep_ctx.new_page()
            _setup_routes(deep_page, port)
            deep_page.goto(f"{base_url}?facility={last_table_id}", wait_until="domcontentloaded")
            _wait_ready(deep_page)
            deep_page.wait_for_timeout(200)
            deep_check = deep_page.evaluate(
                """(targetId) => {
                    const wrap = document.querySelector('.drawer-table-wrap');
                    const activeRow = document.querySelector(
                        `#facility-tbody tr.active-row[data-id="${CSS.escape(targetId)}"]`
                    );
                    return {
                        scrollTop: wrap.scrollTop,
                        hasActiveRow: Boolean(activeRow),
                    };
                }""",
                last_table_id,
            )
            assert deep_check["scrollTop"] > 0, "Deep link did not scroll table wrap to bottom row"
            assert deep_check["hasActiveRow"], "Deep link did not mount & highlight tr.active-row"
            deep_ctx.close()

            # 6. Collapsed drawer (?drawer=closed): 0 renderTable calls until opened
            closed_ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            closed_page = closed_ctx.new_page()
            _setup_routes(closed_page, port)
            closed_page.goto(f"{base_url}?drawer=closed", wait_until="domcontentloaded")
            _wait_ready(closed_page)
            closed_check = closed_page.evaluate("""() => {
                const app = window.__US_INCARCERATION_APP__;
                const tbody = document.getElementById('facility-tbody');
                const beforeOpen = {
                    renderCount: app.getMetrics().renderTableCount,
                    tbodyNodes: tbody.querySelectorAll('*').length,
                };
                document.getElementById('facility-drawer-toggle-btn').click();
                const afterOpen = {
                    renderCount: app.getMetrics().renderTableCount,
                    tbodyNodes: tbody.querySelectorAll('*').length,
                };
                return { beforeOpen, afterOpen };
            }""")
            assert closed_check["beforeOpen"]["renderCount"] == 0
            assert closed_check["beforeOpen"]["tbodyNodes"] == 0
            assert closed_check["afterOpen"]["renderCount"] == 1
            assert 0 < closed_check["afterOpen"]["tbodyNodes"] < MAX_COMBINED_NODES
            closed_ctx.close()

            # 7. Mobile viewport (390x844): drawer starts collapsed -> 0 renderTable calls
            mobile_ctx = browser.new_context(viewport={"width": 390, "height": 844})
            mobile_page = mobile_ctx.new_page()
            _setup_routes(mobile_page, port)
            mobile_page.goto(base_url, wait_until="domcontentloaded")
            _wait_ready(mobile_page)
            mobile_check = mobile_page.evaluate("""() => {
                const app = window.__US_INCARCERATION_APP__;
                const tbody = document.getElementById('facility-tbody');
                return {
                    drawerOpen: app.getState().drawerOpen,
                    renderCount: app.getMetrics().renderTableCount,
                    tbodyNodes: tbody.querySelectorAll('*').length,
                };
            }""")
            assert not mobile_check["drawerOpen"]
            assert mobile_check["renderCount"] == 0
            assert mobile_check["tbodyNodes"] == 0
            mobile_ctx.close()

            browser.close()
    finally:
        server.shutdown()

    print(
        f"PASS: virtualization regression suite verified — "
        f"combined DOM nodes={combined} (<{MAX_COMBINED_NODES}), "
        f"single-pass startup (open=1, closed=0, mobile=0), "
        f"incremental checkbox sync & scroll preservation, "
        f"delegated directory clicks, full 498-row scroll & deep-link highlighting."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--screenshot-dir",
        type=Path,
        default=None,
        help="Optional directory to save verification screenshots.",
    )
    args = parser.parse_args()
    run_regression_suite(args.screenshot_dir)


if __name__ == "__main__":
    main()
