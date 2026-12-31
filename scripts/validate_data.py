#!/usr/bin/env python3
"""Validate data/facilities.json and data/data_manifest.json integrity."""

from __future__ import annotations

import collections
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FACILITIES_PATH = ROOT / "data" / "facilities.json"
MANIFEST_PATH = ROOT / "data" / "data_manifest.json"

REQUIRED_FACILITY_FIELDS: dict[str, tuple[type, ...]] = {
    "name": (str,),
    "jurisdiction": (str,),
    "state": (str,),
    "latitude": (int, float),
    "longitude": (int, float),
    "population": (int,),
    "occupancy": (int, float),
    "staff_ratio": (int, float),
    "psychiatric_unit": (bool,),
    "active_programs": (int,),
    "max_custody": (int, float),
    "prea_incidents": (int,),
    "risk_tier": (str,),
    "metrics_status": (str,),
}

METRIC_TUPLE_FIELDS: tuple[str, ...] = (
    "population",
    "occupancy",
    "staff_ratio",
    "psychiatric_unit",
    "active_programs",
    "max_custody",
    "prea_incidents",
    "risk_tier",
)

VALID_JURISDICTIONS = {"STATE", "FEDERAL", "COUNTY"}
VALID_RISK_TIERS = {"high_stress", "standard"}
VALID_METRICS_STATUSES = {"verified", "unverified_duplicate_join"}

# Bounding box covering all 50 US states (including Hawaii and Alaska) and DC/territories
US_LAT_MIN, US_LAT_MAX = 18.0, 72.0
US_LNG_MIN, US_LNG_MAX = -180.0, -65.0


def _is_valid_type(value: object, expected_types: tuple[type, ...]) -> bool:
    if isinstance(value, bool):
        return bool in expected_types
    return isinstance(value, expected_types)


def validate() -> list[str]:
    errors: list[str] = []

    if not FACILITIES_PATH.is_file():
        return [f"Missing facilities dataset: {FACILITIES_PATH}"]
    if not MANIFEST_PATH.is_file():
        return [f"Missing data manifest: {MANIFEST_PATH}"]

    try:
        facilities = json.loads(FACILITIES_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return [f"Invalid JSON in {FACILITIES_PATH}: {exc}"]

    try:
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return [f"Invalid JSON in {MANIFEST_PATH}: {exc}"]

    if not isinstance(facilities, list):
        errors.append("data/facilities.json must contain a JSON array.")
        return errors

    if not isinstance(manifest, dict):
        errors.append("data/data_manifest.json must contain a JSON object.")
        return errors

    # Validate manifest required keys
    errors.extend(
        f"Manifest missing required key: '{key}'"
        for key in (
            "dataset_version",
            "total_facilities",
            "tier_counts",
            "jurisdiction_counts",
            "metric_collision_summary",
            "regression_sample_size",
            "sources",
            "published_model_coefficients",
            "methodology_notes",
        )
        if key not in manifest
    )

    notes = manifest.get("methodology_notes")
    if not isinstance(notes, dict) or not str(notes.get("duplicate_metrics", "")).strip():
        errors.append("Manifest 'methodology_notes.duplicate_metrics' must be a non-empty string.")

    if not isinstance(manifest.get("sources"), list) or not manifest["sources"]:
        errors.append("Manifest 'sources' must be a non-empty list.")
    else:
        for idx, src in enumerate(manifest["sources"]):
            errors.extend(
                f"Manifest sources[{idx}] missing non-empty '{field}'."
                for field in ("name", "short_name", "vintage")
                if not isinstance(src, dict) or not str(src.get(field, "")).strip()
            )

    tier_counts: collections.Counter[str] = collections.Counter()
    jurisdiction_counts: collections.Counter[str] = collections.Counter()
    metric_groups: dict[tuple[object, ...], list[tuple[int, dict[str, object]]]] = (
        collections.defaultdict(list)
    )

    for idx, record in enumerate(facilities):
        if not isinstance(record, dict):
            errors.append(f"Record {idx} is not a JSON object.")
            continue

        for field, expected_types in REQUIRED_FACILITY_FIELDS.items():
            if field not in record:
                errors.append(f"Record {idx} missing field '{field}'.")
                continue
            val = record[field]
            if not _is_valid_type(val, expected_types):
                errors.append(
                    f"Record {idx} field '{field}' expected {expected_types}, got {type(val).__name__}."
                )
            elif isinstance(val, str) and not val.strip():
                errors.append(f"Record {idx} field '{field}' must be non-empty.")
            elif isinstance(val, float) and not math.isfinite(val):
                errors.append(f"Record {idx} field '{field}' must be finite.")

        lat = record.get("latitude")
        lng = record.get("longitude")
        if (
            isinstance(lat, (int, float))
            and not isinstance(lat, bool)
            and not (US_LAT_MIN <= lat <= US_LAT_MAX)
        ):
            errors.append(f"Record {idx} ({record.get('name')}): latitude {lat} out of US bounds.")
        if (
            isinstance(lng, (int, float))
            and not isinstance(lng, bool)
            and not (US_LNG_MIN <= lng <= US_LNG_MAX)
        ):
            errors.append(f"Record {idx} ({record.get('name')}): longitude {lng} out of US bounds.")

        if isinstance(record.get("population"), int) and record["population"] <= 0:
            errors.append(f"Record {idx} ({record.get('name')}): population must be > 0.")
        if isinstance(record.get("occupancy"), (int, float)) and record["occupancy"] < 0:
            errors.append(f"Record {idx} ({record.get('name')}): occupancy must be >= 0.")
        if isinstance(record.get("staff_ratio"), (int, float)) and record["staff_ratio"] < 0:
            errors.append(f"Record {idx} ({record.get('name')}): staff_ratio must be >= 0.")
        if isinstance(record.get("active_programs"), int) and record["active_programs"] < 0:
            errors.append(f"Record {idx} ({record.get('name')}): active_programs must be >= 0.")
        if isinstance(record.get("max_custody"), (int, float)) and not (
            0 <= record["max_custody"] <= 100
        ):
            errors.append(f"Record {idx} ({record.get('name')}): max_custody must be in [0, 100].")
        if isinstance(record.get("prea_incidents"), int) and record["prea_incidents"] < 0:
            errors.append(f"Record {idx} ({record.get('name')}): prea_incidents must be >= 0.")

        jurisdiction = record.get("jurisdiction")
        if jurisdiction not in VALID_JURISDICTIONS:
            errors.append(f"Record {idx} invalid jurisdiction: {jurisdiction!r}")
        else:
            jurisdiction_counts[jurisdiction] += 1

        risk_tier = record.get("risk_tier")
        if risk_tier not in VALID_RISK_TIERS:
            errors.append(f"Record {idx} invalid risk_tier: {risk_tier!r}")
        else:
            tier_counts[risk_tier] += 1

        metrics_status = record.get("metrics_status")
        if metrics_status not in VALID_METRICS_STATUSES:
            errors.append(f"Record {idx} invalid metrics_status: {metrics_status!r}")

        collision_group_id = record.get("collision_group_id")
        if collision_group_id is not None and (
            not isinstance(collision_group_id, str) or not collision_group_id.strip()
        ):
            errors.append(
                f"Record {idx} ({record.get('name')}): collision_group_id must be a non-empty string or null."
            )

        if all(
            field in record and _is_valid_type(record[field], REQUIRED_FACILITY_FIELDS[field])
            for field in METRIC_TUPLE_FIELDS
        ):
            metric_tuple = tuple(record[field] for field in METRIC_TUPLE_FIELDS)
            metric_groups[metric_tuple].append((idx, record))

    # Detect 8-metric tuple collisions and enforce explicit verification annotations
    verified_facilities = 0
    flagged_facilities = 0
    collision_groups = 0
    cross_state_collision_groups = 0
    cross_state_flagged_facilities = 0
    seen_group_ids: dict[str, tuple[object, ...]] = {}

    for metric_tuple, members in metric_groups.items():
        if len(members) == 1:
            idx, rec = members[0]
            if rec.get("metrics_status") != "verified":
                errors.append(
                    f"Record {idx} ({rec.get('name')}): unique 8-metric tuple must have "
                    f"metrics_status='verified', got {rec.get('metrics_status')!r}."
                )
            if rec.get("collision_group_id") is not None:
                errors.append(
                    f"Record {idx} ({rec.get('name')}): unique 8-metric tuple must have "
                    f"collision_group_id=null, got {rec.get('collision_group_id')!r}."
                )
            verified_facilities += 1
            continue

        collision_groups += 1
        flagged_facilities += len(members)
        states = {str(rec.get("state", "")) for _, rec in members}
        if len(states) > 1:
            cross_state_collision_groups += 1
            cross_state_flagged_facilities += len(members)

        group_ids: set[str] = set()
        for idx, rec in members:
            status = rec.get("metrics_status")
            if status != "unverified_duplicate_join":
                errors.append(
                    f"Record {idx} ({rec.get('name')}, {rec.get('state')}): shares an identical "
                    f"8-metric tuple with {len(members) - 1} other facility record(s) but has "
                    f"metrics_status={status!r} instead of 'unverified_duplicate_join'."
                )
            cgid = rec.get("collision_group_id")
            if not isinstance(cgid, str) or not cgid.strip():
                errors.append(
                    f"Record {idx} ({rec.get('name')}, {rec.get('state')}): colliding 8-metric "
                    f"tuple record is missing a non-empty 'collision_group_id'."
                )
            else:
                group_ids.add(cgid)

        if len(group_ids) > 1:
            names = ", ".join(f"{rec.get('name')} ({rec.get('state')})" for _, rec in members)
            errors.append(
                f"Colliding 8-metric tuple [{names}] has inconsistent collision_group_id values: "
                f"{sorted(group_ids)}."
            )
        elif len(group_ids) == 1:
            cgid = next(iter(group_ids))
            if cgid in seen_group_ids and seen_group_ids[cgid] != metric_tuple:
                errors.append(
                    f"Duplicate collision_group_id {cgid!r} reused across distinct 8-metric tuples."
                )
            seen_group_ids[cgid] = metric_tuple

    # Verify aggregate counts against manifest
    expected_total = manifest.get("total_facilities")
    if len(facilities) != expected_total:
        errors.append(
            f"Facility count mismatch: facilities.json has {len(facilities)}, "
            f"manifest declares {expected_total}."
        )

    manifest_tiers = manifest.get("tier_counts", {})
    errors.extend(
        f"Tier count mismatch for '{tier}': facilities.json has {tier_counts[tier]}, "
        f"manifest declares {manifest_tiers.get(tier)}."
        for tier in VALID_RISK_TIERS
        if tier_counts[tier] != manifest_tiers.get(tier)
    )

    manifest_jurisdictions = manifest.get("jurisdiction_counts", {})
    errors.extend(
        f"Jurisdiction count mismatch for '{jur}': facilities.json has {jurisdiction_counts[jur]}, "
        f"manifest declares {manifest_jurisdictions.get(jur)}."
        for jur in VALID_JURISDICTIONS
        if jurisdiction_counts[jur] != manifest_jurisdictions.get(jur)
    )

    computed_collision_summary = {
        "verified_facilities": verified_facilities,
        "flagged_facilities": flagged_facilities,
        "unique_metric_tuples": len(metric_groups),
        "collision_groups": collision_groups,
        "cross_state_collision_groups": cross_state_collision_groups,
        "cross_state_flagged_facilities": cross_state_flagged_facilities,
    }
    manifest_collision_summary = manifest.get("metric_collision_summary")
    if not isinstance(manifest_collision_summary, dict):
        errors.append("Manifest 'metric_collision_summary' must be a JSON object.")
    else:
        errors.extend(
            f"Collision summary mismatch for '{key}': computed {expected_val}, "
            f"manifest declares {manifest_collision_summary.get(key)}."
            for key, expected_val in computed_collision_summary.items()
            if manifest_collision_summary.get(key) != expected_val
        )

    return errors


def main() -> int:
    errors = validate()
    if errors:
        print(f"Data validation FAILED with {len(errors)} error(s):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    summary = manifest["metric_collision_summary"]
    print(
        f"Data validation PASSED: {manifest['total_facilities']} facilities "
        f"({manifest['tier_counts']['high_stress']} high_stress, "
        f"{manifest['tier_counts']['standard']} standard; "
        f"{summary['verified_facilities']} verified, "
        f"{summary['flagged_facilities']} flagged across "
        f"{summary['collision_groups']} collision groups)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
