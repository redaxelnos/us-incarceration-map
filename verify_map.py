#!/usr/bin/env python3
"""Automated verification for Canvas marker rendering and lazy popups/tooltips."""

import gzip
import json
import re
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
INDEX_PATH = ROOT / "index.html"
APP_JS_PATH = ROOT / "app.js"
FACILITIES_PATH = ROOT / "data" / "facilities.json"

MAX_RAW_BYTES = 95_000
MAX_GZIP_BYTES = 25_000

HTML_VOID_ELEMENTS = frozenset(
    {
        "area",
        "base",
        "br",
        "col",
        "embed",
        "hr",
        "img",
        "input",
        "link",
        "meta",
        "param",
        "source",
        "track",
        "wbr",
    }
)


class _HTMLStructureValidator(HTMLParser):
    """Validates unique DOM IDs and balanced non-void tag nesting."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.seen_ids: dict[str, int] = {}
        self.duplicate_ids: list[str] = []
        self.tag_stack: list[tuple[str, int]] = []
        self.tag_errors: list[str] = []

    def _record_id(self, attrs: list[tuple[str, str | None]]) -> None:
        line = self.getpos()[0]
        for attr_name, attr_val in attrs:
            if attr_name.lower() == "id" and attr_val is not None:
                if attr_val in self.seen_ids:
                    self.duplicate_ids.append(
                        f"#{attr_val} (lines {self.seen_ids[attr_val]} and {line})"
                    )
                else:
                    self.seen_ids[attr_val] = line

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_lower = tag.lower()
        self._record_id(attrs)
        if tag_lower not in HTML_VOID_ELEMENTS:
            self.tag_stack.append((tag_lower, self.getpos()[0]))

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._record_id(attrs)

    def handle_endtag(self, tag: str) -> None:
        tag_lower = tag.lower()
        line = self.getpos()[0]
        if not self.tag_stack:
            self.tag_errors.append(f"Unexpected closing </{tag_lower}> at line {line}")
            return
        open_tag, open_line = self.tag_stack[-1]
        if open_tag != tag_lower:
            self.tag_errors.append(
                f"Mismatched closing </{tag_lower}> at line {line} "
                f"(expected </{open_tag}> opened at line {open_line})"
            )
            return
        self.tag_stack.pop()


def _check_js_syntax(app_js_path: Path) -> None:
    try:
        result = subprocess.run(
            ["node", "--check", str(app_js_path)],
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError as exc:
        raise AssertionError("Node.js ('node') is required on PATH to syntax-check app.js") from exc

    if result.returncode != 0:
        details = (result.stderr or result.stdout or "").strip()
        raise AssertionError(f"JavaScript syntax check failed for {app_js_path.name}:\n{details}")


def _check_html_structure(html_text: str, index_path: Path) -> None:
    parser = _HTMLStructureValidator()
    parser.feed(html_text)
    parser.close()

    assert not parser.duplicate_ids, (
        f"Duplicate DOM id attribute(s) in {index_path.name}: " + ", ".join(parser.duplicate_ids)
    )
    unclosed = [f"<{tag}> opened at line {line}" for tag, line in parser.tag_stack]
    all_tag_errors = parser.tag_errors + [f"Unclosed {item}" for item in unclosed]
    assert not all_tag_errors, (
        f"Unbalanced HTML tag nesting in {index_path.name}:\n  - " + "\n  - ".join(all_tag_errors)
    )


def _load_manifest_expectations(manifest_path: Path) -> tuple[int, dict[str, int]]:
    assert manifest_path.is_file(), f"Missing data manifest: {manifest_path}"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert isinstance(manifest, dict), "data/data_manifest.json must be a JSON object"

    expected_total = manifest.get("total_facilities")
    assert (
        isinstance(expected_total, int)
        and not isinstance(expected_total, bool)
        and expected_total > 0
    ), f"Invalid total_facilities in {manifest_path.name}: {expected_total!r}"

    expected_tiers = manifest.get("tier_counts")
    assert isinstance(expected_tiers, dict), (
        f"Invalid tier_counts in {manifest_path.name}: {expected_tiers!r}"
    )
    expected_keys = {"high_stress", "standard", "unmatched"}
    assert set(expected_tiers.keys()) == expected_keys, (
        f"tier_counts keys in {manifest_path.name} must be {sorted(expected_keys)}, "
        f"got {sorted(expected_tiers.keys())}"
    )
    for tier, count in expected_tiers.items():
        assert isinstance(count, int) and not isinstance(count, bool) and count >= 0, (
            f"Invalid tier_counts[{tier!r}] in {manifest_path.name}: {count!r}"
        )
    assert sum(expected_tiers.values()) == expected_total, (
        f"Sum of tier_counts ({sum(expected_tiers.values())}) != "
        f"total_facilities ({expected_total}) in {manifest_path.name}"
    )
    return expected_total, expected_tiers


def verify(root: Path = ROOT) -> None:
    index_path = root / "index.html"
    app_js_path = root / "app.js"
    facilities_path = root / "data" / "facilities.json"
    manifest_path = root / "data" / "data_manifest.json"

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

    # 2. JavaScript syntax validation via Node.js
    _check_js_syntax(app_js_path)

    # 3. HTML unique IDs and balanced non-void tag nesting
    _check_html_structure(html_text, index_path)

    # 4. Canvas renderer enabled in app.js (no L.svg() renderer instantiation)
    assert re.search(r"preferCanvas\s*:\s*true", app_js), (
        "Missing preferCanvas: true in L.map options"
    )
    assert not re.search(r"preferCanvas\s*:\s*false", app_js), "Found preferCanvas: false in app.js"
    assert not re.search(r"\bL\.svg\s*\(", app_js), (
        "Found unexpected L.svg() instantiation in app.js; hit targets must use Canvas"
    )

    # 4b. Search debouncing helpers defined in app.js
    assert re.search(r"\bSEARCH_DEBOUNCE_MS\s*=\s*\d+", app_js), (
        "Missing SEARCH_DEBOUNCE_MS constant in app.js"
    )
    assert re.search(r"\bfunction\s+scheduleSearchFilter\s*\(", app_js), (
        "Missing scheduleSearchFilter() debounce helper in app.js"
    )
    assert re.search(r"\bfunction\s+flushSearchFilter\s*\(", app_js), (
        "Missing flushSearchFilter() debounce helper in app.js"
    )

    # 5. Structured JSON facility dataset integrity (validated against data_manifest.json)
    expected_total, expected_tier_counts = _load_manifest_expectations(manifest_path)
    facilities = json.loads(facilities_path.read_text(encoding="utf-8"))
    assert isinstance(facilities, list), "data/facilities.json must be a JSON array"
    assert len(facilities) == expected_total, (
        f"Expected {expected_total} facilities (from data_manifest.json), found {len(facilities)}"
    )
    tier_counts = {"high_stress": 0, "standard": 0, "unmatched": 0}
    for idx, rec in enumerate(facilities):
        if rec.get("metrics_status") == "unmatched":
            assert rec.get("risk_tier") is None, (
                f"Unmatched record at {idx} must have risk_tier=null, got {rec.get('risk_tier')!r}"
            )
            tier_counts["unmatched"] += 1
            continue
        tier = rec.get("risk_tier")
        assert tier in ("high_stress", "standard"), f"Invalid risk_tier at {idx}: {tier!r}"
        tier_counts[tier] += 1
    assert tier_counts == expected_tier_counts, (
        f"Tier counts {tier_counts} != expected {expected_tier_counts} (from data_manifest.json)"
    )

    # 6. Zero eager jQuery popup DOM parsing
    assert "$(" not in html_text, "Found unexpected jQuery '$(' in index.html"
    assert "$(" not in app_js, "Found unexpected jQuery '$(' in app.js"

    # 7. Lazy bindPopup and bindTooltip builders with HTML escaping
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
        f"(high_stress: {tier_counts['high_stress']}, standard: {tier_counts['standard']}, "
        f"unmatched: {tier_counts['unmatched']}), "
        f"preferCanvas: true, lazy bindPopup & bindTooltip enabled, "
        f"JS syntax valid, HTML IDs unique & tags balanced."
    )


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT
    verify(target)
