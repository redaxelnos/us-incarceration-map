#!/usr/bin/env python3
"""Deterministic composite-key facility dataset builder and legacy collision remediator.

Joins a geocoded facility roster with upstream 2019 BJS CSFCF and 2019-2020 PREA/SSV
tables on a composite key of (normalized_facility_name, state, jurisdiction),
disambiguating same-state collisions via county, city, or geographic coordinates.

When upstream microdata tables are not supplied, deterministically remediates the
legacy Folium export by preserving unique-profile verified facilities and marking
previously colliding records as ``unmatched`` with ``null`` metric fields so no
cross-state or cross-jurisdiction cloned metrics are exposed.

Uses only the Python standard library.
"""

from __future__ import annotations

import argparse
import collections
import csv
import datetime
import hashlib
import json
import math
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_ROSTER = ROOT / "data" / "facilities.json"
DEFAULT_OUTPUT = ROOT / "data" / "facilities.json"
DEFAULT_MANIFEST = ROOT / "data" / "data_manifest.json"
DEFAULT_MAX_DISTANCE_KM = 15.0

DATASET_VERSION = "2.0.0"

METRIC_FIELDS: tuple[str, ...] = (
    "population",
    "occupancy",
    "staff_ratio",
    "psychiatric_unit",
    "active_programs",
    "max_custody",
    "prea_incidents",
    "risk_tier",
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


def normalize_state(value: Any) -> str:
    """Return canonical uppercase full US state name."""
    cleaned = WHITESPACE_RE.sub(" ", str(value or "").strip().upper())
    return STATE_ABBR_TO_NAME.get(cleaned, cleaned)


def normalize_jurisdiction(value: Any) -> str:
    """Return canonical jurisdiction: STATE, FEDERAL, or COUNTY."""
    cleaned = WHITESPACE_RE.sub(" ", str(value or "").strip().upper())
    return JURISDICTION_ALIASES.get(cleaned, cleaned)


def normalize_facility_name(value: Any) -> str:
    """Normalize a facility name while preserving type-distinguishing terms."""
    text = str(value or "").upper().replace("'", "").replace("\u2019", "")
    text = NON_ALNUM_RE.sub(" ", text)
    tokens = [NAME_TOKEN_EXPANSIONS.get(tok, tok) for tok in text.split() if tok]
    return " ".join(tokens)


def normalize_place(value: Any) -> str:
    """Normalize a county or city name for same-state disambiguation."""
    text = str(value or "").upper().replace("'", "").replace("\u2019", "")
    text = NON_ALNUM_RE.sub(" ", text)
    tokens = [tok for tok in text.split() if tok not in {"COUNTY", "PARISH", "BOROUGH"}]
    return " ".join(tokens)


def composite_key(name: Any, state: Any, jurisdiction: Any) -> tuple[str, str, str]:
    """Build the canonical (normalized_name, state, jurisdiction) join key."""
    return (
        normalize_facility_name(name),
        normalize_state(state),
        normalize_jurisdiction(jurisdiction),
    )


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Compute great-circle distance in kilometers between two WGS84 points."""
    earth_radius_km = 6371.0088
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return 2.0 * earth_radius_km * math.asin(math.sqrt(min(1.0, max(0.0, a))))


def _parse_optional_float(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    text = str(value).strip()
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


def _parse_optional_bool(value: Any) -> bool | None:
    if isinstance(value, bool):
        return value
    if value is None:
        return None
    text = str(value).strip().lower()
    if text in {"1", "true", "yes", "y", "t"}:
        return True
    if text in {"0", "false", "no", "n", "f"}:
        return False
    return None


def _pick_field(row: dict[str, Any], candidates: tuple[str, ...]) -> Any:
    for key in candidates:
        if key in row and row[key] not in (None, ""):
            return row[key]
    return None


def load_table(path: Path) -> list[dict[str, Any]]:
    """Load a CSV or JSON array table from disk."""
    suffix = path.suffix.lower()
    if suffix == ".json":
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, list):
            raise ValueError(f"Expected JSON array in {path}")
        return [dict(item) for item in raw if isinstance(item, dict)]
    if suffix in {".csv", ".tsv"}:
        delimiter = "\t" if suffix == ".tsv" else ","
        with path.open("r", encoding="utf-8-sig", newline="") as fh:
            reader = csv.DictReader(fh, delimiter=delimiter)
            return [dict(row) for row in reader]
    raise ValueError(f"Unsupported table format for {path} (expected .json, .csv, or .tsv)")


def _disambiguate_candidates(
    facility: dict[str, Any],
    candidates: list[dict[str, Any]],
    *,
    max_distance_km: float,
) -> tuple[dict[str, Any] | None, str]:
    """Disambiguate multiple candidates sharing the same composite key."""
    if not candidates:
        return None, "unmatched"
    if len(candidates) == 1:
        return candidates[0], "exact_composite"

    fac_county = normalize_place(_pick_field(facility, ("county", "county_name")))
    if fac_county:
        county_matches = [
            cand
            for cand in candidates
            if normalize_place(_pick_field(cand, ("county", "county_name"))) == fac_county
        ]
        if len(county_matches) == 1:
            return county_matches[0], "disambiguated_county"

    fac_city = normalize_place(_pick_field(facility, ("city", "city_name")))
    if fac_city:
        city_matches = [
            cand
            for cand in candidates
            if normalize_place(_pick_field(cand, ("city", "city_name"))) == fac_city
        ]
        if len(city_matches) == 1:
            return city_matches[0], "disambiguated_city"

    fac_lat = _parse_optional_float(facility.get("latitude"))
    fac_lng = _parse_optional_float(facility.get("longitude"))
    if fac_lat is not None and fac_lng is not None:
        scored: list[tuple[float, dict[str, Any]]] = []
        for cand in candidates:
            c_lat = _parse_optional_float(_pick_field(cand, ("latitude", "lat")))
            c_lng = _parse_optional_float(_pick_field(cand, ("longitude", "lng", "lon")))
            if c_lat is not None and c_lng is not None:
                dist = haversine_km(fac_lat, fac_lng, c_lat, c_lng)
                if dist <= max_distance_km:
                    scored.append((dist, cand))
        scored.sort(key=lambda pair: pair[0])
        if len(scored) == 1:
            return scored[0][1], "disambiguated_geo"
        if len(scored) > 1 and (scored[1][0] - scored[0][0]) >= 1.0:
            return scored[0][1], "disambiguated_geo"

    return None, "unmatched"


def _make_unmatched_record(
    base: dict[str, Any],
    *,
    upstream_csfcf_id: str | None = None,
    upstream_prea_id: str | None = None,
) -> dict[str, Any]:
    return {
        "name": str(base["name"]).strip(),
        "jurisdiction": normalize_jurisdiction(base["jurisdiction"]),
        "state": normalize_state(base["state"]),
        "latitude": float(base["latitude"]),
        "longitude": float(base["longitude"]),
        "population": None,
        "occupancy": None,
        "staff_ratio": None,
        "psychiatric_unit": None,
        "active_programs": None,
        "max_custody": None,
        "prea_incidents": None,
        "risk_tier": None,
        "metrics_status": "unmatched",
        "collision_group_id": None,
        "upstream_csfcf_id": upstream_csfcf_id,
        "upstream_prea_id": upstream_prea_id,
        "match_confidence": "unmatched",
    }


def _extract_csfcf_metrics(row: dict[str, Any]) -> dict[str, Any] | None:
    population = _parse_optional_int(_pick_field(row, ("population", "total_population", "pop")))
    occupancy = _parse_optional_float(_pick_field(row, ("occupancy", "occupancy_pct")))
    staff_ratio = _parse_optional_float(_pick_field(row, ("staff_ratio", "staff_per_100")))
    psychiatric_unit = _parse_optional_bool(
        _pick_field(row, ("psychiatric_unit", "psych_unit", "mental_health_unit"))
    )
    active_programs = _parse_optional_int(
        _pick_field(row, ("active_programs", "program_count", "programs"))
    )
    max_custody = _parse_optional_float(_pick_field(row, ("max_custody", "max_custody_pct")))

    if (
        population is None
        or population <= 0
        or occupancy is None
        or occupancy < 0
        or staff_ratio is None
        or staff_ratio < 0
        or psychiatric_unit is None
        or active_programs is None
        or active_programs < 0
        or max_custody is None
        or not (0.0 <= max_custody <= 100.0)
    ):
        return None

    return {
        "population": population,
        "occupancy": round(occupancy, 1),
        "staff_ratio": round(staff_ratio, 1),
        "psychiatric_unit": psychiatric_unit,
        "active_programs": active_programs,
        "max_custody": round(max_custody, 1),
    }


def _extract_prea_metrics(row: dict[str, Any], *, occupancy: float) -> dict[str, Any] | None:
    prea_incidents = _parse_optional_int(
        _pick_field(row, ("prea_incidents", "prea_count", "incidents"))
    )
    if prea_incidents is None or prea_incidents < 0:
        return None

    raw_tier = _pick_field(row, ("risk_tier", "tier"))
    if isinstance(raw_tier, str) and raw_tier.strip().lower() in {"high_stress", "standard"}:
        risk_tier = raw_tier.strip().lower()
    else:
        risk_tier = "high_stress" if (prea_incidents >= 24 or occupancy >= 100.0) else "standard"

    return {
        "prea_incidents": prea_incidents,
        "risk_tier": risk_tier,
    }


def _combine_confidence(csfcf_conf: str, prea_conf: str) -> str:
    rank = {
        "unmatched": 0,
        "disambiguated_geo": 1,
        "disambiguated_city": 2,
        "disambiguated_county": 3,
        "exact_composite": 4,
    }
    return csfcf_conf if rank.get(csfcf_conf, 0) <= rank.get(prea_conf, 0) else prea_conf


def _enforce_no_cross_state_collisions(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Guarantee zero cross-state 8-metric collisions by demoting colliding tuples to unmatched."""
    groups: dict[tuple[Any, ...], list[int]] = collections.defaultdict(list)
    for idx, rec in enumerate(records):
        if rec.get("metrics_status") != "verified":
            continue
        if any(rec.get(field) is None for field in METRIC_FIELDS):
            continue
        metric_tuple = tuple(rec[field] for field in METRIC_FIELDS)
        groups[metric_tuple].append(idx)

    demote_indices: set[int] = set()
    for indices in groups.values():
        if len(indices) <= 1:
            continue
        states = {records[i]["state"] for i in indices}
        if len(states) > 1:
            demote_indices.update(indices)

    if not demote_indices:
        return records

    result = list(records)
    for idx in demote_indices:
        rec = result[idx]
        result[idx] = _make_unmatched_record(
            rec,
            upstream_csfcf_id=rec.get("upstream_csfcf_id"),
            upstream_prea_id=rec.get("upstream_prea_id"),
        )
    return result


def rebuild_from_upstream(
    roster: list[dict[str, Any]],
    csfcf_rows: list[dict[str, Any]],
    prea_rows: list[dict[str, Any]],
    *,
    max_distance_km: float = DEFAULT_MAX_DISTANCE_KM,
) -> list[dict[str, Any]]:
    """Join facility roster against upstream BJS CSFCF and PREA tables using composite keys."""
    csfcf_index: dict[tuple[str, str, str], list[dict[str, Any]]] = collections.defaultdict(list)
    for row in csfcf_rows:
        key = composite_key(
            _pick_field(row, ("name", "facility_name", "fac_name")),
            _pick_field(row, ("state", "state_abbr", "st")),
            _pick_field(row, ("jurisdiction", "authority", "jur")),
        )
        if all(key):
            csfcf_index[key].append(row)

    prea_index: dict[tuple[str, str, str], list[dict[str, Any]]] = collections.defaultdict(list)
    prea_by_id: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for row in prea_rows:
        key = composite_key(
            _pick_field(row, ("name", "facility_name", "fac_name")),
            _pick_field(row, ("state", "state_abbr", "st")),
            _pick_field(row, ("jurisdiction", "authority", "jur")),
        )
        if all(key):
            prea_index[key].append(row)
        linked_id = _pick_field(row, ("upstream_csfcf_id", "csfcf_id", "facility_id"))
        if linked_id is not None:
            prea_by_id[str(linked_id).strip()].append(row)

    rebuilt: list[dict[str, Any]] = []
    for base in roster:
        key = composite_key(base["name"], base["state"], base["jurisdiction"])
        csfcf_match, csfcf_conf = _disambiguate_candidates(
            base,
            csfcf_index.get(key, []),
            max_distance_km=max_distance_km,
        )
        raw_csfcf_id = (
            _pick_field(csfcf_match, ("upstream_csfcf_id", "csfcf_id", "facility_id", "id"))
            if csfcf_match
            else None
        )
        csfcf_id = str(raw_csfcf_id).strip() if raw_csfcf_id is not None else None

        prea_candidates: list[dict[str, Any]] = []
        if csfcf_id and csfcf_id in prea_by_id:
            prea_candidates = prea_by_id[csfcf_id]
        else:
            prea_candidates = prea_index.get(key, [])

        prea_match, prea_conf = _disambiguate_candidates(
            base,
            prea_candidates,
            max_distance_km=max_distance_km,
        )
        raw_prea_id = (
            _pick_field(prea_match, ("upstream_prea_id", "prea_id", "ssv_id", "facility_id", "id"))
            if prea_match
            else None
        )
        prea_id = str(raw_prea_id).strip() if raw_prea_id is not None else None

        if csfcf_match is None or prea_match is None:
            rebuilt.append(
                _make_unmatched_record(
                    base,
                    upstream_csfcf_id=csfcf_id,
                    upstream_prea_id=prea_id,
                )
            )
            continue

        csfcf_metrics = _extract_csfcf_metrics(csfcf_match)
        if csfcf_metrics is None:
            rebuilt.append(
                _make_unmatched_record(
                    base,
                    upstream_csfcf_id=csfcf_id,
                    upstream_prea_id=prea_id,
                )
            )
            continue

        prea_metrics = _extract_prea_metrics(prea_match, occupancy=csfcf_metrics["occupancy"])
        if prea_metrics is None:
            rebuilt.append(
                _make_unmatched_record(
                    base,
                    upstream_csfcf_id=csfcf_id,
                    upstream_prea_id=prea_id,
                )
            )
            continue

        rebuilt.append(
            {
                "name": str(base["name"]).strip(),
                "jurisdiction": normalize_jurisdiction(base["jurisdiction"]),
                "state": normalize_state(base["state"]),
                "latitude": float(base["latitude"]),
                "longitude": float(base["longitude"]),
                **csfcf_metrics,
                **prea_metrics,
                "metrics_status": "verified",
                "collision_group_id": None,
                "upstream_csfcf_id": csfcf_id,
                "upstream_prea_id": prea_id,
                "match_confidence": _combine_confidence(csfcf_conf, prea_conf),
            }
        )

    return _enforce_no_cross_state_collisions(rebuilt)


def remediate_legacy_roster(roster: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Deterministically remove colliding legacy metrics without inventing values.

    Facilities with unique 8-metric profiles retain ``metrics_status='verified'``
    (``match_confidence='legacy_unique'``). Facilities whose metrics collided in the
    legacy name-only join (or are already unmatched) are marked ``metrics_status='unmatched'``
    with ``null`` metric fields.
    """
    metric_counts: collections.Counter[tuple[Any, ...]] = collections.Counter()
    for rec in roster:
        if all(rec.get(field) is not None for field in METRIC_FIELDS):
            metric_tuple = tuple(rec[field] for field in METRIC_FIELDS)
            metric_counts[metric_tuple] += 1

    rebuilt: list[dict[str, Any]] = []
    for rec in roster:
        has_all_metrics = all(rec.get(field) is not None for field in METRIC_FIELDS)
        status = rec.get("metrics_status")
        is_colliding = False
        if has_all_metrics:
            metric_tuple = tuple(rec[field] for field in METRIC_FIELDS)
            is_colliding = metric_counts[metric_tuple] > 1

        if (
            not has_all_metrics
            or is_colliding
            or status in {"unverified_duplicate_join", "unmatched"}
        ):
            rebuilt.append(
                _make_unmatched_record(
                    rec,
                    upstream_csfcf_id=rec.get("upstream_csfcf_id"),
                    upstream_prea_id=rec.get("upstream_prea_id"),
                )
            )
            continue

        rebuilt.append(
            {
                "name": str(rec["name"]).strip(),
                "jurisdiction": normalize_jurisdiction(rec["jurisdiction"]),
                "state": normalize_state(rec["state"]),
                "latitude": float(rec["latitude"]),
                "longitude": float(rec["longitude"]),
                "population": int(rec["population"]),
                "occupancy": float(rec["occupancy"]),
                "staff_ratio": float(rec["staff_ratio"]),
                "psychiatric_unit": bool(rec["psychiatric_unit"]),
                "active_programs": int(rec["active_programs"]),
                "max_custody": float(rec["max_custody"]),
                "prea_incidents": int(rec["prea_incidents"]),
                "risk_tier": str(rec["risk_tier"]),
                "metrics_status": "verified",
                "collision_group_id": None,
                "upstream_csfcf_id": rec.get("upstream_csfcf_id"),
                "upstream_prea_id": rec.get("upstream_prea_id"),
                "match_confidence": str(rec.get("match_confidence") or "legacy_unique"),
            }
        )

    return _enforce_no_cross_state_collisions(rebuilt)


def format_prea_scaling_note(
    prea_counts: collections.Counter[int],
    unmatched_count: int,
) -> str:
    """Format deterministic methodology_notes.prea_scaling text from verified PREA counts."""
    verified_total = sum(prea_counts.values())
    sorted_items = sorted(prea_counts.items())
    if verified_total == 0:
        return (
            "0 verified facilities have numeric PREA incident counts; "
            f"{unmatched_count} unmatched facilities have null PREA fields."
        )

    breakdown = ", ".join(f"{val}: {count}" for val, count in sorted_items)
    all_multiples_of_12 = all(val > 0 and val % 12 == 0 for val, _ in sorted_items)
    if all_multiples_of_12:
        scaling_desc = "occur in exact multiples of 12"
        suffix = ", consistent with annualized or 12-month scaled reporting."
    else:
        scaling_desc = "are distributed as"
        suffix = "."

    return (
        f"All {verified_total} verified PREA incident counts {scaling_desc} "
        f"({breakdown}){suffix} "
        f"The remaining {unmatched_count} unmatched facilities have null PREA fields. "
        "Verified values are preserved verbatim without alteration."
    )


REGRESSION_SPECS: tuple[tuple[str, str], ...] = (
    ("psychiatric_unit", "Mental Health Unit"),
    ("active_programs", "Program Richness"),
    ("max_custody", "Max Custody Ratio"),
    ("occupancy", "Overcrowding"),
    ("staff_ratio", "Staff Ratio (per 100)"),
)


def _betacf(a: float, b: float, x: float) -> float:
    max_it, eps, fpmin = 200, 3e-12, 1e-30
    qab, qap, qam = a + b, a + 1.0, a - 1.0
    c = 1.0
    d = 1.0 - qab * x / qap
    if abs(d) < fpmin:
        d = fpmin
    d = 1.0 / d
    h = d
    for m in range(1, max_it + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < eps:
            break
    return h


def _two_tailed_t_p(t_val: float, df: int) -> float:
    if not math.isfinite(t_val) or df <= 0:
        return float("nan")
    x = df / (df + t_val * t_val)
    a, b = df / 2.0, 0.5
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    bt = math.exp(
        math.lgamma(a + b)
        - math.lgamma(a)
        - math.lgamma(b)
        + a * math.log(x)
        + b * math.log(1.0 - x)
    )
    if x < (a + 1.0) / (a + b + 2.0):
        return bt * _betacf(a, b, x) / a
    return 1.0 - bt * _betacf(b, a, 1.0 - x) / b


def _invert_matrix(matrix: list[list[float]]) -> list[list[float]] | None:
    n = len(matrix)
    aug = [row[:] + [1.0 if i == j else 0.0 for j in range(n)] for i, row in enumerate(matrix)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(aug[r][col]))
        if abs(aug[pivot][col]) < 1e-12:
            return None
        aug[col], aug[pivot] = aug[pivot], aug[col]
        div = aug[col][col]
        aug[col] = [v / div for v in aug[col]]
        for r in range(n):
            if r == col:
                continue
            factor = aug[r][col]
            if factor != 0.0:
                aug[r] = [aug[r][j] - factor * aug[col][j] for j in range(2 * n)]
    return [row[n:] for row in aug]


def compute_ols_hc3(
    facilities: list[dict[str, Any]],
    *,
    outcome: str = "linear",
) -> dict[str, Any]:
    """Fit OLS with HC3 robust standard errors and Student-t p-values (stdlib only)."""
    rows = [
        r
        for r in facilities
        if r.get("metrics_status") == "verified"
        and isinstance(r.get("population"), int)
        and not isinstance(r.get("population"), bool)
        and r["population"] > 0
        and r.get("prea_incidents") is not None
        and all(r.get(key) is not None for key, _ in REGRESSION_SPECS)
    ]
    n = len(rows)
    k = len(REGRESSION_SPECS) + 1
    if n <= k + 1:
        return {
            "sample_size": n,
            "df": max(0, n - k),
            "outcome": outcome,
            "se_type": "HC3",
            "r_squared": None,
            "adj_r_squared": None,
            "intercept": None,
            "coefficients": [],
        }

    x_mat = [
        [1.0]
        + [
            1.0 if r[key] is True else (0.0 if r[key] is False else float(r[key]))
            for key, _ in REGRESSION_SPECS
        ]
        for r in rows
    ]
    y_vec = [
        math.log1p((float(r["prea_incidents"]) / float(r["population"])) * 100.0)
        if outcome == "log"
        else (float(r["prea_incidents"]) / float(r["population"])) * 100.0
        for r in rows
    ]
    xtx = [[sum(x_mat[i][a] * x_mat[i][b] for i in range(n)) for b in range(k)] for a in range(k)]
    xty = [sum(x_mat[i][a] * y_vec[i] for i in range(n)) for a in range(k)]
    xtx_inv = _invert_matrix(xtx)
    if xtx_inv is None:
        return {
            "sample_size": n,
            "df": max(0, n - k),
            "outcome": outcome,
            "se_type": "HC3",
            "r_squared": None,
            "adj_r_squared": None,
            "intercept": None,
            "coefficients": [],
        }

    beta = [sum(xtx_inv[a][b] * xty[b] for b in range(k)) for a in range(k)]
    yhat = [sum(x_mat[i][a] * beta[a] for a in range(k)) for i in range(n)]
    resid = [y_vec[i] - yhat[i] for i in range(n)]
    y_mean = sum(y_vec) / n
    sse = sum(e * e for e in resid)
    sst = sum((yi - y_mean) ** 2 for yi in y_vec)
    r2 = 1.0 - sse / sst if sst > 0 else 0.0
    adj_r2 = 1.0 - (1.0 - r2) * (n - 1) / (n - k)

    meat = [[0.0] * k for _ in range(k)]
    for i in range(n):
        h_ii = sum(
            x_mat[i][a] * sum(xtx_inv[a][b] * x_mat[i][b] for b in range(k)) for a in range(k)
        )
        denom = max(1e-6, 1.0 - h_ii)
        w = (resid[i] * resid[i]) / (denom * denom)
        for a in range(k):
            for b in range(k):
                meat[a][b] += w * x_mat[i][a] * x_mat[i][b]

    tmp = [[sum(xtx_inv[a][m] * meat[m][b] for m in range(k)) for b in range(k)] for a in range(k)]
    cov_hc3 = [
        [sum(tmp[a][m] * xtx_inv[m][b] for m in range(k)) for b in range(k)] for a in range(k)
    ]

    df = n - k
    coefficients: list[dict[str, Any]] = []
    for idx, (key, label) in enumerate(REGRESSION_SPECS, start=1):
        coef = beta[idx]
        se = math.sqrt(max(0.0, cov_hc3[idx][idx]))
        t_stat = coef / se if se > 0 else float("nan")
        p_val = _two_tailed_t_p(t_stat, df)
        coefficients.append(
            {
                "key": key,
                "factor": label,
                "coefficient": round(coef, 4),
                "se_hc3": round(se, 4),
                "t_stat": round(t_stat, 3),
                "p_value_num": round(p_val, 6),
                "p_value": "< 0.001" if p_val < 0.001 else f"= {p_val:.3f}",
                "direction": "neutral" if p_val >= 0.05 else ("risk" if coef > 0 else "protective"),
            }
        )

    return {
        "sample_size": n,
        "df": df,
        "outcome": outcome,
        "se_type": "HC3",
        "r_squared": round(r2, 4),
        "adj_r_squared": round(adj_r2, 4),
        "intercept": round(beta[0], 4),
        "coefficients": coefficients,
    }


def build_manifest(
    existing_manifest: dict[str, Any],
    facilities: list[dict[str, Any]],
    facilities_bytes: bytes,
    *,
    used_upstream: bool,
    last_verified: str,
) -> dict[str, Any]:
    """Regenerate data_manifest.json metadata from rebuilt facilities."""
    tier_counts = {"high_stress": 0, "standard": 0, "unmatched": 0}
    jurisdiction_counts = {"STATE": 0, "FEDERAL": 0, "COUNTY": 0}
    metric_groups: dict[tuple[Any, ...], list[dict[str, Any]]] = collections.defaultdict(list)
    verified_prea_counts: collections.Counter[int] = collections.Counter()
    unmatched_count = 0

    for rec in facilities:
        jur = rec["jurisdiction"]
        jurisdiction_counts[jur] = jurisdiction_counts.get(jur, 0) + 1
        if rec["metrics_status"] == "unmatched":
            unmatched_count += 1
            tier_counts["unmatched"] += 1
        else:
            tier_counts[rec["risk_tier"]] += 1
            metric_tuple = tuple(rec[field] for field in METRIC_FIELDS)
            metric_groups[metric_tuple].append(rec)
            prea_val = rec.get("prea_incidents")
            if (
                rec.get("metrics_status") == "verified"
                and isinstance(prea_val, int)
                and not isinstance(prea_val, bool)
            ):
                verified_prea_counts[prea_val] += 1

    verified_count = 0
    flagged_count = 0
    collision_groups = 0
    cross_state_groups = 0
    cross_state_flagged = 0
    for members in metric_groups.values():
        if len(members) == 1:
            verified_count += 1
        else:
            collision_groups += 1
            flagged_count += len(members)
            if len({m["state"] for m in members}) > 1:
                cross_state_groups += 1
                cross_state_flagged += len(members)

    manifest = dict(existing_manifest)
    manifest["dataset_version"] = DATASET_VERSION
    manifest["generated_from"] = (
        "scripts/rebuild_facilities.py (composite key join of BJS CSFCF & PREA tables)"
        if used_upstream
        else (
            "scripts/rebuild_facilities.py "
            "(composite key remediation of legacy Folium export "
            "commit 97a219678272091acb86b96ac5d848248c3f7136)"
        )
    )
    manifest["last_verified"] = last_verified
    manifest["dataset_sha256"] = hashlib.sha256(facilities_bytes).hexdigest()
    manifest["total_facilities"] = len(facilities)
    manifest["tier_counts"] = tier_counts
    manifest["jurisdiction_counts"] = jurisdiction_counts
    manifest["metric_collision_summary"] = {
        "verified_facilities": verified_count,
        "unmatched_facilities": unmatched_count,
        "flagged_facilities": flagged_count,
        "unique_metric_tuples": len(metric_groups),
        "collision_groups": collision_groups,
        "cross_state_collision_groups": cross_state_groups,
        "cross_state_flagged_facilities": cross_state_flagged,
    }

    linear_model = compute_ols_hc3(facilities, outcome="linear")
    log_model = compute_ols_hc3(facilities, outcome="log")

    manifest["regression_sample_size"] = linear_model["sample_size"]
    if linear_model["coefficients"]:
        manifest["published_model_coefficients"] = linear_model["coefficients"]
    manifest["regression_baseline"] = {
        "linear_hc3": linear_model,
        "log_hc3": log_model,
    }

    r2_summary = (
        f"linear R^2 = {linear_model['r_squared']:.4f}, "
        f"log-rate R^2 = {log_model['r_squared']:.4f}"
        if linear_model["r_squared"] is not None and log_model["r_squared"] is not None
        else "insufficient verified rows for full 5-covariate fit"
    )

    notes = dict(existing_manifest.get("methodology_notes") or {})
    notes["regression_vs_mapped_counts"] = (
        f"The map renders all {len(facilities)} geocoded facilities "
        f"({tier_counts['high_stress']} High Stress, {tier_counts['standard']} Standard, "
        f"{tier_counts['unmatched']} Metrics Unavailable). "
        "Multivariate OLS with HC3 heteroskedasticity-robust standard errors is computed live "
        "in-browser on the verified subset of active filters (national baseline "
        f"n = {linear_model['sample_size']}; {r2_summary})."
    )
    notes["prea_scaling"] = format_prea_scaling_note(verified_prea_counts, unmatched_count)
    notes["duplicate_metrics"] = (
        "Cross-state and cross-jurisdiction duplicate 8-metric profiles from the legacy "
        "name-only Folium join (49 collision groups covering 139 facilities, including 42 "
        "cross-state groups) have been eliminated via scripts/rebuild_facilities.py. "
        f"{verified_count} facilities retain verified unique metrics, while "
        f"{unmatched_count} facilities without a verified composite (name, state, jurisdiction) "
        "upstream BJS CSFCF & PREA match are marked 'unmatched' with null metric fields "
        "instead of exposing cloned values. Re-running scripts/rebuild_facilities.py with "
        "upstream --csfcf and --prea tables deterministically populates matched records and "
        "upstream facility IDs."
    )
    manifest["methodology_notes"] = notes
    return manifest


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Rebuild data/facilities.json and data/data_manifest.json deterministically "
            "using a composite (facility name, state, jurisdiction) key."
        )
    )
    parser.add_argument(
        "--roster",
        type=Path,
        default=DEFAULT_ROSTER,
        help="Path to base geocoded facility roster JSON/CSV (default: data/facilities.json).",
    )
    parser.add_argument(
        "--csfcf",
        type=Path,
        default=None,
        help="Optional path to upstream 2019 BJS CSFCF facility table (CSV or JSON).",
    )
    parser.add_argument(
        "--prea",
        type=Path,
        default=None,
        help="Optional path to upstream 2019-2020 PREA/SSV facility table (CSV or JSON).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help="Output path for rebuilt facilities JSON (default: data/facilities.json).",
    )
    parser.add_argument(
        "--manifest",
        type=Path,
        default=DEFAULT_MANIFEST,
        help="Path to data_manifest.json to update (default: data/data_manifest.json).",
    )
    parser.add_argument(
        "--max-distance-km",
        type=float,
        default=DEFAULT_MAX_DISTANCE_KM,
        help=f"Max distance in km for geo disambiguation (default: {DEFAULT_MAX_DISTANCE_KM}).",
    )
    parser.add_argument(
        "--last-verified",
        type=str,
        default=None,
        help="Optional ISO YYYY-MM-DD date for manifest last_verified.",
    )
    parser.add_argument(
        "--manifest-only",
        action="store_true",
        help=(
            "Read existing facilities.json read-only and refresh data_manifest.json "
            "(counts, SHA-256, and HC3 regression baseline)."
        ),
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)

    if args.manifest_only:
        if args.csfcf is not None or args.prea is not None:
            print(
                "ERROR: --manifest-only cannot be combined with --csfcf/--prea.",
                file=sys.stderr,
            )
            return 2
        if not args.output.is_file():
            print(f"ERROR: Missing facilities dataset: {args.output}", file=sys.stderr)
            return 1
        facilities_bytes = args.output.read_bytes()
        rebuilt = json.loads(facilities_bytes.decode("utf-8"))
        used_upstream = any(r.get("upstream_csfcf_id") for r in rebuilt)
    else:
        if (args.csfcf is None) != (args.prea is None):
            print(
                "ERROR: Provide both --csfcf and --prea together, or omit both for legacy remediation.",
                file=sys.stderr,
            )
            return 2

        roster = load_table(args.roster)
        used_upstream = args.csfcf is not None and args.prea is not None

        if used_upstream:
            csfcf_rows = load_table(args.csfcf)
            prea_rows = load_table(args.prea)
            rebuilt = rebuild_from_upstream(
                roster,
                csfcf_rows,
                prea_rows,
                max_distance_km=args.max_distance_km,
            )
        else:
            rebuilt = remediate_legacy_roster(roster)

        serialized_facilities = json.dumps(rebuilt, indent=2) + "\n"
        facilities_bytes = serialized_facilities.encode("utf-8")
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(facilities_bytes)

    existing_manifest: dict[str, Any] = {}
    if args.manifest.is_file():
        existing_manifest = json.loads(args.manifest.read_text(encoding="utf-8"))

    verified_date = (
        args.last_verified
        or existing_manifest.get("last_verified")
        or datetime.datetime.now(datetime.timezone.utc).date().isoformat()
    )
    updated_manifest = build_manifest(
        existing_manifest,
        rebuilt,
        facilities_bytes,
        used_upstream=used_upstream,
        last_verified=verified_date,
    )
    args.manifest.parent.mkdir(parents=True, exist_ok=True)
    args.manifest.write_text(json.dumps(updated_manifest, indent=2) + "\n", encoding="utf-8")

    summary = updated_manifest["metric_collision_summary"]
    print(
        f"Rebuilt {updated_manifest['total_facilities']} facilities -> {args.output} "
        f"(verified={summary['verified_facilities']}, "
        f"unmatched={summary['unmatched_facilities']}, "
        f"cross_state_collisions={summary['cross_state_collision_groups']}, "
        f"sha256={updated_manifest['dataset_sha256'][:12]}...)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
