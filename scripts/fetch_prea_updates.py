#!/usr/bin/env python3
"""Official PREA/SSV catalog audit and deterministic table ingestion script.

Supports two auditable modes using only the Python standard library:
1. Catalog Audit (--check-only): Verifies reachability and HTTP metadata
   (Last-Modified, ETag, content SHA-256) of official BJS SSV and National PREA
   Resource Center (PRC) directory pages without mutating repository datasets.
2. Strict Table Ingestion (--input PATH or --source-url HTTPS_URL): Parses a
   raw PREA CSV/TSV/JSON export, enforces zero-imputation and cross-state
   disambiguation guardrails against data/facilities.json, and writes a
   deterministic CSV compatible with ``scripts/rebuild_facilities.py --prea``.
"""

from __future__ import annotations

import argparse
import collections
import csv
import datetime
import hashlib
import io
import json
import math
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_ROSTER = ROOT / "data" / "facilities.json"
DEFAULT_OUTPUT = ROOT / "data" / "raw" / "prea_normalized.csv"
USER_AGENT = (
    "us-incarceration-map-prea-ingest/1.0 (+https://github.com/redaxelnos/us-incarceration-map)"
)
DEFAULT_TIMEOUT_SECONDS = 20
DEFAULT_RETRIES = 2
RETRY_BACKOFF_SECONDS = 2.0

OFFICIAL_PREA_CATALOG_URLS: tuple[tuple[str, str], ...] = (
    (
        "BJS SSV",
        "https://bjs.ojp.gov/data-collection/survey-sexual-victimization-ssv",
    ),
    (
        "National PREA Resource Center",
        "https://www.prearesourcecenter.org/audit/list-of-audited-facilities",
    ),
)

STATE_ABBR_TO_NAME: dict[str, str] = {
    "AL": "ALABAMA",
    "AK": "ALASKA",
    "AZ": "ARIZONA",
    "AR": "ARKANSAS",
    "CA": "CALIFORNIA",
    "CO": "COLORADO",
    "CT": "CONNECTICUT",
    "DE": "DELAWARE",
    "DC": "DISTRICT OF COLUMBIA",
    "FL": "FLORIDA",
    "GA": "GEORGIA",
    "HI": "HAWAII",
    "ID": "IDAHO",
    "IL": "ILLINOIS",
    "IN": "INDIANA",
    "IA": "IOWA",
    "KS": "KANSAS",
    "KY": "KENTUCKY",
    "LA": "LOUISIANA",
    "ME": "MAINE",
    "MD": "MARYLAND",
    "MA": "MASSACHUSETTS",
    "MI": "MICHIGAN",
    "MN": "MINNESOTA",
    "MS": "MISSISSIPPI",
    "MO": "MISSOURI",
    "MT": "MONTANA",
    "NE": "NEBRASKA",
    "NV": "NEVADA",
    "NH": "NEW HAMPSHIRE",
    "NJ": "NEW JERSEY",
    "NM": "NEW MEXICO",
    "NY": "NEW YORK",
    "NC": "NORTH CAROLINA",
    "ND": "NORTH DAKOTA",
    "OH": "OHIO",
    "OK": "OKLAHOMA",
    "OR": "OREGON",
    "PA": "PENNSYLVANIA",
    "PR": "PUERTO RICO",
    "RI": "RHODE ISLAND",
    "SC": "SOUTH CAROLINA",
    "SD": "SOUTH DAKOTA",
    "TN": "TENNESSEE",
    "TX": "TEXAS",
    "UT": "UTAH",
    "VT": "VERMONT",
    "VA": "VIRGINIA",
    "WA": "WASHINGTON",
    "WV": "WEST VIRGINIA",
    "WI": "WISCONSIN",
    "WY": "WYOMING",
}
STATE_NAME_SET: frozenset[str] = frozenset(STATE_ABBR_TO_NAME.values())
STATE_NAME_TO_ABBR: dict[str, str] = {v: k for k, v in STATE_ABBR_TO_NAME.items()}

JURISDICTION_ALIASES: dict[str, str] = {
    "STATE": "STATE",
    "ST": "STATE",
    "DOC": "STATE",
    "FEDERAL": "FEDERAL",
    "FED": "FEDERAL",
    "BOP": "FEDERAL",
    "COUNTY": "COUNTY",
    "LOCAL": "COUNTY",
    "MUNICIPAL": "COUNTY",
    "JAIL": "COUNTY",
}

NAME_TOKEN_EXPANSIONS: dict[str, str] = {
    "CORR": "CORRECTIONAL",
    "CORRECTIONS": "CORRECTIONAL",
    "INST": "INSTITUTION",
    "FAC": "FACILITY",
    "CTR": "CENTER",
    "CNTR": "CENTER",
    "PEN": "PENITENTIARY",
    "DEPT": "DEPARTMENT",
    "CO": "COUNTY",
    "FED": "FEDERAL",
    "ST": "STATE",
    "MT": "MOUNT",
    "FT": "FORT",
}

NON_ALNUM_RE = re.compile(r"[^A-Z0-9\s]+")
WHITESPACE_RE = re.compile(r"\s+")
YEAR_RE = re.compile(r"\b((?:19|20)\d{2})\b")

NORMALIZED_CSV_FIELDS: tuple[str, ...] = (
    "prea_id",
    "facility_name",
    "state",
    "jurisdiction",
    "county",
    "city",
    "prea_incidents",
    "risk_tier",
    "latest_audit_year",
    "source_url",
)


def normalize_state(value: Any) -> str:
    """Return canonical uppercase full US state name, or empty string if unrecognized."""
    cleaned = WHITESPACE_RE.sub(" ", str(value or "").strip().upper())
    if not cleaned:
        return ""
    if cleaned in STATE_ABBR_TO_NAME:
        return STATE_ABBR_TO_NAME[cleaned]
    if cleaned in STATE_NAME_SET:
        return cleaned
    return ""


def normalize_jurisdiction(value: Any) -> str:
    """Return canonical jurisdiction (STATE, FEDERAL, COUNTY) or default STATE."""
    cleaned = WHITESPACE_RE.sub(" ", str(value or "").strip().upper())
    if not cleaned:
        return "STATE"
    if cleaned in JURISDICTION_ALIASES:
        return JURISDICTION_ALIASES[cleaned]
    if "FEDERAL" in cleaned or "BOP" in cleaned:
        return "FEDERAL"
    if "COUNTY" in cleaned or "JAIL" in cleaned or "LOCAL" in cleaned:
        return "COUNTY"
    return "STATE"


def normalize_facility_name(value: Any) -> str:
    """Normalize a facility name consistently with scripts/rebuild_facilities.py."""
    text = str(value or "").upper().replace("'", "").replace("\u2019", "")
    text = NON_ALNUM_RE.sub(" ", text)
    tokens = [NAME_TOKEN_EXPANSIONS.get(tok, tok) for tok in text.split() if tok]
    return " ".join(tokens)


def infer_state_from_name(raw_name: str) -> str:
    """Extract an unambiguous state name only when explicitly present in the facility name."""
    upper = WHITESPACE_RE.sub(" ", str(raw_name or "").upper())
    if not upper:
        return ""
    matches: list[str] = []
    for full_name in sorted(STATE_NAME_SET, key=len, reverse=True):
        if re.search(rf"\b{re.escape(full_name)}\b", upper):
            if not any(full_name in existing for existing in matches):
                matches.append(full_name)
    if len(matches) == 1:
        return matches[0]
    return ""


def _parse_optional_float(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    text = str(value).strip().replace(",", "")
    if not text:
        return None
    try:
        parsed = float(text)
    except ValueError:
        return None
    return parsed if math.isfinite(parsed) else None


def _parse_optional_int(value: Any) -> int | None:
    parsed = _parse_optional_float(value)
    if parsed is None:
        return None
    return round(parsed)


def _parse_year(value: Any) -> int | None:
    if value is None:
        return None
    match = YEAR_RE.search(str(value))
    return int(match.group(1)) if match else None


def _pick_field(row: dict[str, Any], candidates: tuple[str, ...]) -> Any:
    lower_map = {str(k).strip().lower(): v for k, v in row.items() if k is not None}
    for key in candidates:
        val = lower_map.get(key.lower())
        if val not in (None, ""):
            return val
    return None


def validate_https_url(url: str) -> str:
    """Enforce strict HTTPS-only URLs for upstream ingestion."""
    cleaned = str(url or "").strip()
    if not cleaned.startswith("https://"):
        raise ValueError(f"Only https:// URLs are permitted for upstream PREA fetch (got {url!r})")
    return cleaned


def fetch_https_bytes(
    url: str,
    *,
    timeout: int = DEFAULT_TIMEOUT_SECONDS,
    retries: int = DEFAULT_RETRIES,
    method: str = "GET",
) -> tuple[bytes, dict[str, Any]]:
    """Fetch an HTTPS URL with retry handling and return (body, metadata)."""
    safe_url = validate_https_url(url)
    methods_to_try = ("HEAD", "GET") if method.upper() == "HEAD" else ("GET",)
    last_error = "Unknown network error"

    for attempt in range(retries + 1):
        for verb in methods_to_try:
            req = urllib.request.Request(
                safe_url,
                method=verb,
                headers={"User-Agent": USER_AGENT},
            )
            try:
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    status = (
                        resp.status if getattr(resp, "status", None) is not None else resp.getcode()
                    )
                    if 200 <= status < 300:
                        body = b"" if verb == "HEAD" else resp.read()
                        meta = {
                            "url": safe_url,
                            "final_url": resp.geturl(),
                            "status": status,
                            "method": verb,
                            "last_modified": resp.headers.get("Last-Modified"),
                            "etag": resp.headers.get("ETag"),
                            "content_type": resp.headers.get("Content-Type"),
                            "sha256": hashlib.sha256(body).hexdigest() if body else None,
                            "bytes": len(body),
                        }
                        return body, meta
                    last_error = f"Unexpected HTTP status {status} from {safe_url}"
                    break
            except urllib.error.HTTPError as exc:
                if verb == "HEAD" and exc.code in (403, 405, 501):
                    continue
                last_error = f"HTTP {exc.code} ({exc.reason}) fetching {safe_url}"
                if 400 <= exc.code < 500 and exc.code not in (408, 429):
                    raise RuntimeError(last_error) from exc
                break
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                last_error = f"Network error fetching {safe_url}: {exc}"
                break

        if attempt < retries:
            time.sleep(RETRY_BACKOFF_SECONDS * (attempt + 1))

    raise RuntimeError(last_error)


def parse_raw_table_bytes(data: bytes, *, hint_name: str = "") -> list[dict[str, Any]]:
    """Parse CSV, TSV, or JSON array bytes into a list of row dicts."""
    text = data.decode("utf-8-sig")
    stripped = text.lstrip()
    lower_hint = hint_name.lower()

    if lower_hint.endswith(".json") or stripped.startswith("[") or stripped.startswith("{"):
        parsed = json.loads(text)
        if isinstance(parsed, list):
            return [dict(item) for item in parsed if isinstance(item, dict)]
        if isinstance(parsed, dict):
            for key in ("records", "data", "facilities", "items", "results"):
                val = parsed.get(key)
                if isinstance(val, list):
                    return [dict(item) for item in val if isinstance(item, dict)]
        raise ValueError("JSON payload must contain an array of facility PREA objects.")

    first_line = stripped.splitlines()[0] if stripped else ""
    delimiter = (
        "\t"
        if (lower_hint.endswith(".tsv") or first_line.count("\t") > first_line.count(","))
        else ","
    )
    reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
    return [dict(row) for row in reader]


def build_roster_name_state_index(roster_path: Path | None) -> dict[str, set[str]]:
    """Map normalized facility names in the existing roster to the set of states they occupy."""
    index: dict[str, set[str]] = collections.defaultdict(set)
    if roster_path is None or not roster_path.is_file():
        return index
    try:
        roster = json.loads(roster_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return index
    if not isinstance(roster, list):
        return index
    for rec in roster:
        if not isinstance(rec, dict):
            continue
        norm_name = normalize_facility_name(rec.get("name"))
        st = normalize_state(rec.get("state"))
        if norm_name and st:
            index[norm_name].add(st)
    return index


def _extract_incidents_strict(row: dict[str, Any]) -> int | None:
    """Extract non-negative PREA incident count without ever imputing missing values."""
    direct = _parse_optional_int(
        _pick_field(
            row,
            ("prea_incidents", "prea_count", "incidents", "total_allegations", "allegations"),
        )
    )
    if direct is not None:
        return direct if direct >= 0 else None

    abuse = _parse_optional_float(
        _pick_field(row, ("all_time_abuse_allegations", "abuse_allegations", "sexual_abuse"))
    )
    harass = _parse_optional_float(
        _pick_field(
            row,
            ("all_time_harassment_allegations", "harassment_allegations", "sexual_harassment"),
        )
    )
    if abuse is None and harass is None:
        return None
    total = (abuse or 0.0) + (harass or 0.0)
    if total < 0:
        return None
    return round(total)


def normalize_prea_rows(
    raw_rows: list[dict[str, Any]],
    *,
    roster_name_states: dict[str, set[str]] | None = None,
    source_url: str = "",
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Normalize raw PREA records with strict zero-imputation and cross-state guardrails."""
    roster_index = roster_name_states or {}
    stats = {
        "input_rows": len(raw_rows),
        "normalized_rows": 0,
        "dropped_missing_name": 0,
        "dropped_missing_incidents": 0,
        "dropped_ambiguous_state": 0,
        "deduplicated_rows": 0,
    }

    seen_by_key: dict[tuple[str, str, str], dict[str, Any]] = {}

    for row in raw_rows:
        raw_name = _pick_field(
            row,
            ("facility_name", "name", "facility", "prea_facility_name", "institution_name"),
        )
        name_str = str(raw_name or "").strip()
        norm_name = normalize_facility_name(name_str)
        if not name_str or len(norm_name) < 3:
            stats["dropped_missing_name"] += 1
            continue

        incidents = _extract_incidents_strict(row)
        if incidents is None:
            stats["dropped_missing_incidents"] += 1
            continue

        explicit_state = normalize_state(
            _pick_field(row, ("state", "state_abbr", "state_name", "st"))
        )
        if not explicit_state:
            inferred = infer_state_from_name(name_str)
            if inferred:
                explicit_state = inferred
            else:
                roster_states = roster_index.get(norm_name, set())
                if len(roster_states) == 1:
                    explicit_state = next(iter(roster_states))
                else:
                    stats["dropped_ambiguous_state"] += 1
                    continue

        jurisdiction = normalize_jurisdiction(
            _pick_field(row, ("jurisdiction", "authority", "agency_type", "facility_type"))
        )
        county = str(_pick_field(row, ("county", "county_name")) or "").strip()
        city = str(_pick_field(row, ("city", "city_name")) or "").strip()
        audit_year = _parse_year(
            _pick_field(
                row,
                ("latest_audit_year", "latest_audit_date", "audit_year", "audit_date", "year"),
            )
        )
        raw_tier = str(_pick_field(row, ("risk_tier", "tier")) or "").strip().lower()
        risk_tier = raw_tier if raw_tier in {"high_stress", "standard"} else ""

        raw_id = _pick_field(row, ("prea_id", "upstream_prea_id", "audit_id", "facility_id", "id"))
        if raw_id not in (None, ""):
            prea_id = str(raw_id).strip()
        else:
            digest = hashlib.sha256(
                f"{explicit_state}|{jurisdiction}|{norm_name}".encode()
            ).hexdigest()[:10]
            prea_id = f"PREA-{STATE_NAME_TO_ABBR.get(explicit_state, 'US')}-{digest}"

        record = {
            "prea_id": prea_id,
            "facility_name": name_str,
            "state": explicit_state,
            "jurisdiction": jurisdiction,
            "county": county,
            "city": city,
            "prea_incidents": incidents,
            "risk_tier": risk_tier,
            "latest_audit_year": "" if audit_year is None else str(audit_year),
            "source_url": source_url,
        }

        dedupe_key = (norm_name, explicit_state, jurisdiction)
        if dedupe_key in seen_by_key:
            existing = seen_by_key[dedupe_key]
            existing_yr = _parse_year(existing.get("latest_audit_year")) or 0
            new_yr = audit_year or 0
            if new_yr > existing_yr or (
                new_yr == existing_yr and incidents > int(existing["prea_incidents"])
            ):
                seen_by_key[dedupe_key] = record
            stats["deduplicated_rows"] += 1
        else:
            seen_by_key[dedupe_key] = record

    normalized = sorted(
        seen_by_key.values(),
        key=lambda r: (
            r["state"],
            normalize_facility_name(r["facility_name"]),
            r["jurisdiction"],
            r["prea_id"],
        ),
    )
    stats["normalized_rows"] = len(normalized)
    return normalized, stats


def write_normalized_csv(path: Path, rows: list[dict[str, Any]]) -> str:
    """Deterministically serialize normalized PREA records to CSV and return SHA-256."""
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=list(NORMALIZED_CSV_FIELDS), lineterminator="\n")
    writer.writeheader()
    for row in rows:
        writer.writerow({field: row.get(field, "") for field in NORMALIZED_CSV_FIELDS})
    payload = buf.getvalue().encode("utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(payload)
    return hashlib.sha256(payload).hexdigest()


def run_catalog_audit(
    *,
    urls: tuple[tuple[str, str], ...] = OFFICIAL_PREA_CATALOG_URLS,
    timeout: int = DEFAULT_TIMEOUT_SECONDS,
    retries: int = DEFAULT_RETRIES,
    status_output: Path | None = None,
) -> tuple[int, dict[str, Any]]:
    """Verify official BJS SSV & National PREA Resource Center catalog endpoints."""
    checked_at = datetime.datetime.now(datetime.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    results: list[dict[str, Any]] = []
    failures: list[str] = []

    for label, url in urls:
        try:
            _, meta = fetch_https_bytes(url, timeout=timeout, retries=retries, method="HEAD")
            results.append({"name": label, **meta})
        except (RuntimeError, ValueError) as exc:
            failures.append(f"{label}: {exc}")

    report = {
        "checked_at_utc": checked_at,
        "ok": len(failures) == 0,
        "endpoints": results,
        "failures": failures,
    }
    if status_output is not None:
        status_output.parent.mkdir(parents=True, exist_ok=True)
        status_output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    return (0 if not failures else 1), report


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Audit official BJS SSV / National PREA Resource Center catalogs or ingest and "
            "normalize an official PREA CSV/TSV/JSON table for scripts/rebuild_facilities.py."
        )
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="Audit official PREA catalog endpoints without writing a normalized CSV.",
    )
    parser.add_argument(
        "--source-url",
        default="",
        help="Official HTTPS URL to a PREA CSV, TSV, or JSON table to fetch and normalize.",
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=None,
        help="Local path to a raw PREA CSV, TSV, or JSON table to normalize.",
    )
    parser.add_argument(
        "--roster",
        type=Path,
        default=DEFAULT_ROSTER,
        help="Path to geocoded facilities.json roster for cross-state ambiguity checks.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help="Destination path for normalized PREA CSV (default: data/raw/prea_normalized.csv).",
    )
    parser.add_argument(
        "--status-output",
        type=Path,
        default=None,
        help="Optional JSON path to record audit/ingestion metadata.",
    )
    parser.add_argument(
        "--allow-noop",
        action="store_true",
        help="Exit 0 with a warning if catalog check fails transiently in scheduled CI.",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=DEFAULT_TIMEOUT_SECONDS,
        help=f"Per-request timeout in seconds (default: {DEFAULT_TIMEOUT_SECONDS}).",
    )
    parser.add_argument(
        "--retries",
        type=int,
        default=DEFAULT_RETRIES,
        help=f"Retry count on transient errors (default: {DEFAULT_RETRIES}).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)

    if args.check_only or (not args.source_url and args.input is None):
        rc, report = run_catalog_audit(
            timeout=args.timeout,
            retries=args.retries,
            status_output=args.status_output,
        )
        if rc == 0:
            for ep in report["endpoints"]:
                print(
                    f"OK: {ep['name']} -> HTTP {ep['status']} "
                    f"({ep['final_url']}, Last-Modified: {ep.get('last_modified') or 'unspecified'})"
                )
            return 0
        for err in report["failures"]:
            prefix = "::warning::" if args.allow_noop else "ERROR: "
            print(f"{prefix}{err}", file=sys.stderr)
        return 0 if args.allow_noop else 1

    if args.source_url and args.input is not None:
        print("ERROR: Supply either --source-url or --input, not both.", file=sys.stderr)
        return 2

    source_label = ""
    try:
        if args.source_url:
            source_label = validate_https_url(args.source_url)
            raw_bytes, meta = fetch_https_bytes(
                source_label,
                timeout=args.timeout,
                retries=args.retries,
                method="GET",
            )
            hint_name = meta.get("final_url") or source_label
        else:
            assert args.input is not None
            if not args.input.is_file():
                print(f"ERROR: Input PREA file not found: {args.input}", file=sys.stderr)
                return 2
            source_label = str(args.input)
            raw_bytes = args.input.read_bytes()
            hint_name = args.input.name

        raw_rows = parse_raw_table_bytes(raw_bytes, hint_name=hint_name)
    except (RuntimeError, ValueError, OSError, json.JSONDecodeError) as exc:
        print(f"ERROR: Failed to load PREA source ({source_label}): {exc}", file=sys.stderr)
        return 1

    roster_index = build_roster_name_state_index(args.roster)
    normalized_rows, stats = normalize_prea_rows(
        raw_rows,
        roster_name_states=roster_index,
        source_url=args.source_url or "",
    )

    if not normalized_rows:
        print(
            "ERROR: Zero verifiable PREA records remained after strict validation "
            f"(stats={json.dumps(stats)}); refusing to overwrite {args.output}.",
            file=sys.stderr,
        )
        return 1

    out_sha256 = write_normalized_csv(args.output, normalized_rows)
    summary = {
        "source": source_label,
        "output": str(args.output),
        "output_sha256": out_sha256,
        **stats,
    }
    if args.status_output is not None:
        args.status_output.parent.mkdir(parents=True, exist_ok=True)
        args.status_output.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    print(
        f"Normalized {stats['normalized_rows']} PREA records -> {args.output} "
        f"(sha256={out_sha256[:12]}..., dropped_ambiguous={stats['dropped_ambiguous_state']}, "
        f"dropped_missing_incidents={stats['dropped_missing_incidents']})."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
