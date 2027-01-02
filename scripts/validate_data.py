#!/usr/bin/env python3
"""Validate data/facilities.json and data/data_manifest.json integrity."""

from __future__ import annotations

import collections
import datetime
import hashlib
import json
import math
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
FACILITIES_PATH = ROOT / "data" / "facilities.json"
MANIFEST_PATH = ROOT / "data" / "data_manifest.json"

PLACEHOLDER_VINTAGE_TERMS = (
    "unspecified",
    "pending",
    "tbd",
    "unknown",
    "placeholder",
)
YEAR_PATTERN = re.compile(r"\b(?:19|20)\d{2}\b")
ISO_DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")

REQUIRED_BASE_FIELDS: dict[str, tuple[type, ...]] = {
    "name": (str,),
    "jurisdiction": (str,),
    "state": (str,),
    "latitude": (int, float),
    "longitude": (int, float),
    "metrics_status": (str,),
    "match_confidence": (str,),
}

REQUIRED_FACILITY_FIELDS: dict[str, tuple[type, ...]] = {
    **REQUIRED_BASE_FIELDS,
    "population": (int,),
    "occupancy": (int, float),
    "staff_ratio": (int, float),
    "psychiatric_unit": (bool,),
    "active_programs": (int,),
    "max_custody": (int, float),
    "prea_incidents": (int,),
    "risk_tier": (str,),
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
VALID_MANIFEST_TIERS = {"high_stress", "standard", "unmatched"}
VALID_METRICS_STATUSES = {"verified", "unmatched", "unverified_duplicate_join"}
VALID_MATCH_CONFIDENCES = {
    "exact_composite",
    "disambiguated_county",
    "disambiguated_city",
    "disambiguated_geo",
    "legacy_unique",
    "unmatched",
}

# Bounding box covering all 50 US states (including Hawaii and Alaska) and DC/territories
US_LAT_MIN, US_LAT_MAX = 18.0, 72.0
US_LNG_MIN, US_LNG_MAX = -180.0, -65.0


def _is_valid_type(value: object, expected_types: tuple[type, ...]) -> bool:
    if isinstance(value, bool):
        return bool in expected_types
    return isinstance(value, expected_types)


def _validate_iso_date(value: object) -> str | None:
    if not isinstance(value, str) or not ISO_DATE_PATTERN.match(value):
        return f"Manifest 'last_verified' must be an ISO-8601 YYYY-MM-DD date, got {value!r}."
    try:
        datetime.date.fromisoformat(value)
    except ValueError:
        return f"Manifest 'last_verified' is not a valid calendar date: {value!r}."
    return None


def _validate_https_url(value: object, idx: int) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return f"Manifest sources[{idx}] missing non-empty 'url'."
    parsed = urlparse(value.strip())
    if parsed.scheme != "https" or not parsed.netloc:
        return f"Manifest sources[{idx}] 'url' must be a valid https:// URL, got {value!r}."
    return None


def _validate_vintage(value: object, idx: int) -> list[str]:
    if not isinstance(value, str) or not value.strip():
        return [f"Manifest sources[{idx}] missing non-empty 'vintage'."]
    lowered = value.lower()
    vintage_errors = [
        f"Manifest sources[{idx}] 'vintage' contains placeholder text ({term!r}): {value!r}."
        for term in PLACEHOLDER_VINTAGE_TERMS
        if term in lowered
    ]
    if not YEAR_PATTERN.search(value):
        vintage_errors.append(
            f"Manifest sources[{idx}] 'vintage' must include a four-digit survey/audit year: {value!r}."
        )
    return vintage_errors


def validate(
    facilities_path: Path = FACILITIES_PATH,
    manifest_path: Path = MANIFEST_PATH,
) -> list[str]:
    errors: list[str] = []

    if not facilities_path.is_file():
        return [f"Missing facilities dataset: {facilities_path}"]
    if not manifest_path.is_file():
        return [f"Missing data manifest: {manifest_path}"]

    raw_facilities_bytes = facilities_path.read_bytes()
    try:
        facilities = json.loads(raw_facilities_bytes.decode("utf-8"))
    except json.JSONDecodeError as exc:
        return [f"Invalid JSON in {facilities_path}: {exc}"]

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return [f"Invalid JSON in {manifest_path}: {exc}"]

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
            "last_verified",
            "dataset_sha256",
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

    if "last_verified" in manifest:
        date_err = _validate_iso_date(manifest["last_verified"])
        if date_err:
            errors.append(date_err)

    if "dataset_sha256" in manifest:
        declared_sha = manifest["dataset_sha256"]
        actual_sha = hashlib.sha256(raw_facilities_bytes).hexdigest()
        if not isinstance(declared_sha, str) or not SHA256_PATTERN.match(declared_sha):
            errors.append(
                f"Manifest 'dataset_sha256' must be a 64-char lowercase hex digest, got {declared_sha!r}."
            )
        elif declared_sha != actual_sha:
            errors.append(
                f"Manifest 'dataset_sha256' mismatch: manifest declares {declared_sha}, "
                f"actual data/facilities.json SHA-256 is {actual_sha}."
            )

    notes = manifest.get("methodology_notes")
    if not isinstance(notes, dict) or not str(notes.get("duplicate_metrics", "")).strip():
        errors.append("Manifest 'methodology_notes.duplicate_metrics' must be a non-empty string.")

    if not isinstance(manifest.get("sources"), list) or not manifest["sources"]:
        errors.append("Manifest 'sources' must be a non-empty list.")
    else:
        for idx, src in enumerate(manifest["sources"]):
            if not isinstance(src, dict):
                errors.append(f"Manifest sources[{idx}] must be a JSON object.")
                continue
            errors.extend(
                f"Manifest sources[{idx}] missing non-empty '{field}'."
                for field in ("name", "short_name")
                if not str(src.get(field, "")).strip()
            )
            errors.extend(_validate_vintage(src.get("vintage"), idx))
            url_err = _validate_https_url(src.get("url"), idx)
            if url_err:
                errors.append(url_err)

    tier_counts: collections.Counter[str] = collections.Counter()
    jurisdiction_counts: collections.Counter[str] = collections.Counter()
    verified_prea_counts: collections.Counter[int] = collections.Counter()
    metric_groups: dict[tuple[object, ...], list[tuple[int, dict[str, object]]]] = (
        collections.defaultdict(list)
    )
    unmatched_facilities = 0

    for idx, record in enumerate(facilities):
        if not isinstance(record, dict):
            errors.append(f"Record {idx} is not a JSON object.")
            continue

        metrics_status = record.get("metrics_status")
        if metrics_status not in VALID_METRICS_STATUSES:
            errors.append(f"Record {idx} invalid metrics_status: {metrics_status!r}")

        is_unmatched = metrics_status == "unmatched"

        for field, expected_types in REQUIRED_BASE_FIELDS.items():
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

        for id_field in ("upstream_csfcf_id", "upstream_prea_id"):
            if id_field not in record:
                errors.append(f"Record {idx} missing field '{id_field}'.")
            else:
                id_val = record[id_field]
                if id_val is not None and (not isinstance(id_val, str) or not id_val.strip()):
                    errors.append(
                        f"Record {idx} ({record.get('name')}): {id_field} must be a non-empty string or null."
                    )

        match_confidence = record.get("match_confidence")
        if match_confidence not in VALID_MATCH_CONFIDENCES:
            errors.append(f"Record {idx} invalid match_confidence: {match_confidence!r}")
        elif is_unmatched and match_confidence != "unmatched":
            errors.append(
                f"Record {idx} ({record.get('name')}): unmatched record must have "
                f"match_confidence='unmatched', got {match_confidence!r}."
            )
        elif not is_unmatched and match_confidence == "unmatched":
            errors.append(
                f"Record {idx} ({record.get('name')}): matched record cannot have "
                "match_confidence='unmatched'."
            )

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

        jurisdiction = record.get("jurisdiction")
        if jurisdiction not in VALID_JURISDICTIONS:
            errors.append(f"Record {idx} invalid jurisdiction: {jurisdiction!r}")
        else:
            jurisdiction_counts[jurisdiction] += 1

        collision_group_id = record.get("collision_group_id")
        if collision_group_id is not None and (
            not isinstance(collision_group_id, str) or not collision_group_id.strip()
        ):
            errors.append(
                f"Record {idx} ({record.get('name')}): collision_group_id must be a non-empty string or null."
            )

        if is_unmatched:
            unmatched_facilities += 1
            tier_counts["unmatched"] += 1
            if collision_group_id is not None:
                errors.append(
                    f"Record {idx} ({record.get('name')}): unmatched record must have "
                    f"collision_group_id=null, got {collision_group_id!r}."
                )
            for field in METRIC_TUPLE_FIELDS:
                if field not in record:
                    errors.append(f"Record {idx} missing field '{field}'.")
                elif record[field] is not None:
                    errors.append(
                        f"Record {idx} ({record.get('name')}): unmatched record must have "
                        f"'{field}' set to null, got {record[field]!r}."
                    )
            continue

        for field in METRIC_TUPLE_FIELDS:
            expected_types = REQUIRED_FACILITY_FIELDS[field]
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
        elif (
            metrics_status == "verified"
            and isinstance(record.get("prea_incidents"), int)
            and not isinstance(record.get("prea_incidents"), bool)
        ):
            verified_prea_counts[record["prea_incidents"]] += 1

        risk_tier = record.get("risk_tier")
        if risk_tier not in VALID_RISK_TIERS:
            errors.append(f"Record {idx} invalid risk_tier: {risk_tier!r}")
        else:
            tier_counts[risk_tier] += 1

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
            names = ", ".join(f"{rec.get('name')} ({rec.get('state')})" for _, rec in members)
            errors.append(
                f"Cross-state duplicate 8-metric collision is forbidden in CI: [{names}] "
                f"share identical metrics across {len(states)} states."
            )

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
        for tier in VALID_MANIFEST_TIERS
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
        "unmatched_facilities": unmatched_facilities,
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
        if manifest_collision_summary.get("cross_state_collision_groups", 0) != 0:
            errors.append(
                "Manifest 'metric_collision_summary.cross_state_collision_groups' must be 0."
            )
        if manifest_collision_summary.get("cross_state_flagged_facilities", 0) != 0:
            errors.append(
                "Manifest 'metric_collision_summary.cross_state_flagged_facilities' must be 0."
            )

    expected_prea_scaling = _format_prea_scaling_note(verified_prea_counts, unmatched_facilities)
    actual_prea_scaling = notes.get("prea_scaling") if isinstance(notes, dict) else None
    if not isinstance(actual_prea_scaling, str) or not actual_prea_scaling.strip():
        errors.append("Manifest 'methodology_notes.prea_scaling' must be a non-empty string.")
    elif actual_prea_scaling != expected_prea_scaling:
        errors.append(
            "Manifest 'methodology_notes.prea_scaling' mismatch: "
            f"expected {expected_prea_scaling!r}, got {actual_prea_scaling!r}."
        )

    if manifest.get("regression_sample_size") != verified_facilities:
        errors.append(
            "Manifest 'regression_sample_size' mismatch: expected "
            f"{verified_facilities} verified facilities, got "
            f"{manifest.get('regression_sample_size')!r}."
        )

    reg_baseline = manifest.get("regression_baseline")
    if reg_baseline is not None:
        if not isinstance(reg_baseline, dict):
            errors.append("Manifest 'regression_baseline' must be a JSON object when present.")
        else:
            for model_key in ("linear_hc3", "log_hc3"):
                model_obj = reg_baseline.get(model_key)
                if not isinstance(model_obj, dict):
                    errors.append(
                        f"Manifest 'regression_baseline.{model_key}' must be a JSON object."
                    )
                elif model_obj.get("sample_size") != verified_facilities:
                    errors.append(
                        f"Manifest 'regression_baseline.{model_key}.sample_size' mismatch: "
                        f"expected {verified_facilities}, got {model_obj.get('sample_size')!r}."
                    )

    return errors


def _format_prea_scaling_note(
    prea_counts: collections.Counter[int],
    unmatched_count: int,
) -> str:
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
        f"{manifest['tier_counts']['standard']} standard, "
        f"{manifest['tier_counts']['unmatched']} unmatched; "
        f"{summary['verified_facilities']} verified, "
        f"{summary['unmatched_facilities']} unmatched, "
        f"{summary['cross_state_collision_groups']} cross-state collisions)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
