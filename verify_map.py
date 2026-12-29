#!/usr/bin/env python3
"""Automated verification for the optimized single-file US Incarceration Map."""

import gzip
import json
import os
import re
import sys
from pathlib import Path

INDEX_PATH = Path(__file__).resolve().parent / "index.html"
MAX_RAW_BYTES = 95_000
MAX_GZIP_BYTES = 25_000
EXPECTED_TOTAL_FACILITIES = 498
EXPECTED_OVERLAY_COUNTS = {0: 272, 1: 226}
EXPECTED_STYLE_COUNTS = {0: 272, 1: 224, 2: 2}


def verify(html_path: Path = INDEX_PATH) -> None:
    raw = html_path.read_bytes()
    raw_size = len(raw)
    gzip_size = len(gzip.compress(raw))
    text = raw.decode("utf-8")

    # 1. Payload size budgets
    assert raw_size <= MAX_RAW_BYTES, (
        f"Raw index.html size {raw_size:,} bytes exceeds limit {MAX_RAW_BYTES:,} bytes"
    )
    assert raw_size < 100_000, f"Raw index.html size {raw_size:,} bytes is not under 100 KB"
    assert gzip_size <= MAX_GZIP_BYTES, (
        f"Gzipped index.html size {gzip_size:,} bytes exceeds limit {MAX_GZIP_BYTES:,} bytes"
    )

    # 2. Canvas renderer enabled
    assert re.search(r"preferCanvas\s*:\s*true", text), "Missing preferCanvas: true in L.map options"
    assert not re.search(r"preferCanvas\s*:\s*false", text), "Found preferCanvas: false in index.html"

    # 3. Extract inline JSON facility dataset
    data_match = re.search(
        r'<script\s+id="facility-data"\s+type="application/json">(.*?)</script>',
        text,
        re.S,
    )
    assert data_match is not None, "Missing <script id='facility-data' type='application/json'> block"

    facilities = json.loads(data_match.group(1))
    assert isinstance(facilities, list), "Facility JSON payload must be a list"
    assert len(facilities) == EXPECTED_TOTAL_FACILITIES, (
        f"Expected {EXPECTED_TOTAL_FACILITIES} facilities, found {len(facilities)}"
    )

    overlay_counts = {0: 0, 1: 0}
    style_counts = {0: 0, 1: 0, 2: 0}
    for idx, rec in enumerate(facilities):
        assert isinstance(rec, list) and len(rec) == 14, (
            f"Facility record {idx} must have 14 elements, got {len(rec) if isinstance(rec, list) else type(rec)}"
        )
        lat, lng, radius, overlay_idx, style_idx = rec[:5]
        assert isinstance(lat, (int, float)) and -90 <= lat <= 90, f"Invalid lat at {idx}: {lat}"
        assert isinstance(lng, (int, float)) and -180 <= lng <= 180, f"Invalid lng at {idx}: {lng}"
        assert isinstance(radius, (int, float)) and radius > 0, f"Invalid radius at {idx}: {radius}"
        assert overlay_idx in overlay_counts, f"Invalid overlay index at {idx}: {overlay_idx}"
        assert style_idx in style_counts, f"Invalid style index at {idx}: {style_idx}"
        for field_idx, val in enumerate(rec[5:], start=5):
            assert isinstance(val, str) and len(val) > 0, f"Empty/non-string field {field_idx} at {idx}"
        overlay_counts[overlay_idx] += 1
        style_counts[style_idx] += 1

    assert overlay_counts == EXPECTED_OVERLAY_COUNTS, (
        f"Overlay counts {overlay_counts} != expected {EXPECTED_OVERLAY_COUNTS}"
    )
    assert style_counts == EXPECTED_STYLE_COUNTS, (
        f"Style preset counts {style_counts} != expected {EXPECTED_STYLE_COUNTS}"
    )

    # 4. Zero eager jQuery popup DOM parsing in inline scripts
    inline_scripts = re.findall(r"<script(?:\s+[^>]*)?>(.*?)</script>", text, re.S)
    eager_jquery = [s for s in inline_scripts if "$(" in s]
    assert not eager_jquery, "Found eager jQuery '$(' calls in inline script(s)"

    # 5. Lazy bindPopup with maxWidth: 400, HTML escaping, and required CSS classes
    assert re.search(r"\.bindPopup\(\s*(?:\(|function\b)[\s\S]*?maxWidth\s*:\s*400", text), (
        "Missing lazy bindPopup(fn, { maxWidth: 400 })"
    )
    assert "escapeHtml" in text, "Missing escapeHtml helper for safe popup rendering"
    for css_class in ("drawer-header", "data-grid", "data-card", "source-tag"):
        assert css_class in text, f"Missing expected popup CSS class: {css_class}"

    # 6. Preserved layer control labels and options
    assert r"\ud83d\udea8 High Stress / PREA Concern" in text or "\U0001f6a8 High Stress / PREA Concern" in text, (
        "Missing High Stress / PREA Concern overlay label"
    )
    assert r"\ud83d\udfe2 Standard Facility" in text or "\U0001f7e2 Standard Facility" in text, (
        "Missing Standard Facility overlay label"
    )
    assert re.search(r"collapsed\s*:\s*false", text), "Missing collapsed: false on L.control.layers"
    assert re.search(r"autoZIndex\s*:\s*true", text), "Missing autoZIndex: true on L.control.layers"

    print(
        f"PASS: {html_path.name} verified — "
        f"{raw_size:,} raw bytes ({gzip_size:,} gzip bytes), "
        f"{len(facilities)} facilities "
        f"(overlays: {overlay_counts[0]}/{overlay_counts[1]}, "
        f"styles: {style_counts[0]}/{style_counts[1]}/{style_counts[2]}), "
        f"preferCanvas: true, 0 eager jQuery popups."
    )


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else INDEX_PATH
    verify(target)
