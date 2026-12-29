#!/usr/bin/env python3
"""Automated verification for Canvas marker rendering and lazy popups/tooltips."""

import gzip
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
INDEX_PATH = ROOT / "index.html"
APP_JS_PATH = ROOT / "app.js"
FACILITIES_PATH = ROOT / "data" / "facilities.json"

MAX_RAW_BYTES = 95_000
MAX_GZIP_BYTES = 25_000
EXPECTED_TOTAL_FACILITIES = 498
EXPECTED_TIER_COUNTS = {"high_stress": 272, "standard": 226}


def verify(root: Path = ROOT) -> None:
    index_path = root / "index.html"
    app_js_path = root / "app.js"
    facilities_path = root / "data" / "facilities.json"

    raw_html = index_path.read_bytes()
    raw_size = len(raw_html)
    gzip_size = len(gzip.compress(raw_html))
    html_text = raw_html.decode("utf-8")
    app_js = app_js_path.read_text(encoding="utf-8")

    # 1. Payload size budgets for index.html
    assert raw_size <= MAX_RAW_BYTES, (
        f"Raw index.html size {raw_size:,} bytes exceeds limit {MAX_RAW_BYTES:,} bytes"
    )
    assert gzip_size <= MAX_GZIP_BYTES, (
        f"Gzipped index.html size {gzip_size:,} bytes exceeds limit {MAX_GZIP_BYTES:,} bytes"
    )

    # 2. Canvas renderer enabled in app.js
    assert re.search(r"preferCanvas\s*:\s*true", app_js), (
        "Missing preferCanvas: true in L.map options"
    )
    assert not re.search(r"preferCanvas\s*:\s*false", app_js), (
        "Found preferCanvas: false in app.js"
    )

    # 3. Structured JSON facility dataset integrity
    facilities = json.loads(facilities_path.read_text(encoding="utf-8"))
    assert isinstance(facilities, list), "data/facilities.json must be a JSON array"
    assert len(facilities) == EXPECTED_TOTAL_FACILITIES, (
        f"Expected {EXPECTED_TOTAL_FACILITIES} facilities, found {len(facilities)}"
    )
    tier_counts = {"high_stress": 0, "standard": 0}
    for idx, rec in enumerate(facilities):
        tier = rec.get("risk_tier")
        assert tier in tier_counts, f"Invalid risk_tier at {idx}: {tier!r}"
        tier_counts[tier] += 1
    assert tier_counts == EXPECTED_TIER_COUNTS, (
        f"Tier counts {tier_counts} != expected {EXPECTED_TIER_COUNTS}"
    )

    # 4. Zero eager jQuery popup DOM parsing
    assert "$(" not in html_text, "Found unexpected jQuery '$(' in index.html"
    assert "$(" not in app_js, "Found unexpected jQuery '$(' in app.js"

    # 5. Lazy bindPopup and bindTooltip builders with HTML escaping
    assert re.search(r"\.bindPopup\(\s*(?:\([^)]*\)\s*=>|function\b)", app_js), (
        "Missing lazy bindPopup(fn, ...) callback in app.js"
    )
    assert re.search(r"\.bindTooltip\(\s*(?:\([^)]*\)\s*=>|function\b)", app_js), (
        "Missing lazy bindTooltip(fn, ...) callback in app.js"
    )
    assert not re.search(r"\.bindPopup\(\s*buildPopupHtml\(", app_js), (
        "Found eager bindPopup(buildPopupHtml(...)) call in app.js"
    )
    assert not re.search(r"\.bindTooltip\(\s*buildTooltipHtml\(", app_js), (
        "Found eager bindTooltip(buildTooltipHtml(...)) call in app.js"
    )
    assert "escapeHtml" in app_js, "Missing escapeHtml helper for safe popup/tooltip rendering"

    print(
        f"PASS: {index_path.name} & {app_js_path.name} verified — "
        f"{raw_size:,} raw HTML bytes ({gzip_size:,} gzip bytes), "
        f"{len(facilities)} facilities "
        f"(high_stress: {tier_counts['high_stress']}, standard: {tier_counts['standard']}), "
        f"preferCanvas: true, lazy bindPopup & bindTooltip enabled."
    )


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT
    verify(target)
