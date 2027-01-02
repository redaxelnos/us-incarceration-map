#!/usr/bin/env python3
"""Unit tests for composite-key facility rebuilding and cross-state collision rejection."""

from __future__ import annotations

import csv
import hashlib
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent


def _load_script(name: str) -> Any:
    path = ROOT / "scripts" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


rebuild_facilities = _load_script("rebuild_facilities")
validate_data = _load_script("validate_data")


class RebuildFacilitiesTest(unittest.TestCase):
    def test_composite_key_resolves_cross_state_name_collisions(self) -> None:
        roster = [
            {
                "name": "COLUMBIA CORRECTIONAL INSTITUTION",
                "state": "FLORIDA",
                "jurisdiction": "STATE",
                "latitude": 30.20,
                "longitude": -82.64,
            },
            {
                "name": "COLUMBIA CORRECTIONAL INSTITUTION",
                "state": "WISCONSIN",
                "jurisdiction": "STATE",
                "latitude": 43.54,
                "longitude": -89.46,
            },
        ]
        csfcf = [
            {
                "csfcf_id": "CSFCF-FL-001",
                "facility_name": "Columbia Corr. Inst.",
                "state": "FL",
                "jurisdiction": "STATE",
                "population": 1350,
                "occupancy": 102.4,
                "staff_ratio": 18.2,
                "psychiatric_unit": True,
                "active_programs": 2,
                "max_custody": 14.5,
            },
            {
                "csfcf_id": "CSFCF-WI-002",
                "facility_name": "Columbia Correctional Institution",
                "state": "WI",
                "jurisdiction": "STATE",
                "population": 820,
                "occupancy": 94.0,
                "staff_ratio": 25.1,
                "psychiatric_unit": False,
                "active_programs": 3,
                "max_custody": 41.0,
            },
        ]
        prea = [
            {
                "prea_id": "PREA-FL-001",
                "facility_name": "COLUMBIA CORRECTIONAL INSTITUTION",
                "state": "FLORIDA",
                "jurisdiction": "STATE",
                "prea_incidents": 24,
                "risk_tier": "high_stress",
            },
            {
                "prea_id": "PREA-WI-002",
                "facility_name": "COLUMBIA CORRECTIONAL INSTITUTION",
                "state": "WISCONSIN",
                "jurisdiction": "STATE",
                "prea_incidents": 12,
                "risk_tier": "standard",
            },
        ]

        rebuilt = rebuild_facilities.rebuild_from_upstream(roster, csfcf, prea)
        self.assertEqual(len(rebuilt), 2)

        fl, wi = rebuilt[0], rebuilt[1]
        self.assertEqual(fl["metrics_status"], "verified")
        self.assertEqual(fl["population"], 1350)
        self.assertEqual(fl["prea_incidents"], 24)
        self.assertEqual(fl["upstream_csfcf_id"], "CSFCF-FL-001")
        self.assertEqual(fl["upstream_prea_id"], "PREA-FL-001")
        self.assertEqual(fl["match_confidence"], "exact_composite")

        self.assertEqual(wi["metrics_status"], "verified")
        self.assertEqual(wi["population"], 820)
        self.assertEqual(wi["prea_incidents"], 12)
        self.assertEqual(wi["upstream_csfcf_id"], "CSFCF-WI-002")
        self.assertEqual(wi["upstream_prea_id"], "PREA-WI-002")
        self.assertEqual(wi["match_confidence"], "exact_composite")

    def test_same_state_collision_disambiguation_by_county_city_and_coords(self) -> None:
        roster = [
            {
                "name": "CENTRAL CORRECTIONAL FACILITY",
                "state": "TEXAS",
                "jurisdiction": "STATE",
                "county": "Travis County",
                "city": "Austin",
                "latitude": 30.27,
                "longitude": -97.74,
            },
            {
                "name": "CENTRAL CORRECTIONAL FACILITY",
                "state": "TEXAS",
                "jurisdiction": "STATE",
                "county": "Harris County",
                "city": "Houston",
                "latitude": 29.76,
                "longitude": -95.36,
            },
            {
                "name": "VALLEY UNIT",
                "state": "CALIFORNIA",
                "jurisdiction": "STATE",
                "latitude": 36.74,
                "longitude": -119.78,
            },
        ]
        csfcf = [
            {
                "csfcf_id": "TX-TRAVIS",
                "name": "CENTRAL CORRECTIONAL FACILITY",
                "state": "TX",
                "jurisdiction": "STATE",
                "county": "TRAVIS",
                "population": 1100,
                "occupancy": 98.0,
                "staff_ratio": 19.0,
                "psychiatric_unit": True,
                "active_programs": 2,
                "max_custody": 10.0,
            },
            {
                "csfcf_id": "TX-HARRIS",
                "name": "CENTRAL CORRECTIONAL FACILITY",
                "state": "TX",
                "jurisdiction": "STATE",
                "county": "HARRIS",
                "population": 2200,
                "occupancy": 112.0,
                "staff_ratio": 14.5,
                "psychiatric_unit": False,
                "active_programs": 1,
                "max_custody": 20.0,
            },
            {
                "csfcf_id": "CA-FRESNO",
                "name": "VALLEY UNIT",
                "state": "CA",
                "jurisdiction": "STATE",
                "latitude": 36.75,
                "longitude": -119.77,
                "population": 1500,
                "occupancy": 105.0,
                "staff_ratio": 21.0,
                "psychiatric_unit": True,
                "active_programs": 3,
                "max_custody": 5.0,
            },
            {
                "csfcf_id": "CA-SAC",
                "name": "VALLEY UNIT",
                "state": "CA",
                "jurisdiction": "STATE",
                "latitude": 38.58,
                "longitude": -121.49,
                "population": 900,
                "occupancy": 88.0,
                "staff_ratio": 24.0,
                "psychiatric_unit": False,
                "active_programs": 2,
                "max_custody": 12.0,
            },
        ]
        prea = [
            {
                "prea_id": "P-TX-1",
                "upstream_csfcf_id": "TX-TRAVIS",
                "prea_incidents": 12,
                "risk_tier": "standard",
            },
            {
                "prea_id": "P-TX-2",
                "upstream_csfcf_id": "TX-HARRIS",
                "prea_incidents": 24,
                "risk_tier": "high_stress",
            },
            {
                "prea_id": "P-CA-1",
                "upstream_csfcf_id": "CA-FRESNO",
                "prea_incidents": 12,
                "risk_tier": "high_stress",
            },
        ]

        rebuilt = rebuild_facilities.rebuild_from_upstream(roster, csfcf, prea)
        self.assertEqual(rebuilt[0]["upstream_csfcf_id"], "TX-TRAVIS")
        self.assertEqual(rebuilt[0]["match_confidence"], "disambiguated_county")
        self.assertEqual(rebuilt[0]["population"], 1100)

        self.assertEqual(rebuilt[1]["upstream_csfcf_id"], "TX-HARRIS")
        self.assertEqual(rebuilt[1]["match_confidence"], "disambiguated_county")
        self.assertEqual(rebuilt[1]["population"], 2200)

        self.assertEqual(rebuilt[2]["upstream_csfcf_id"], "CA-FRESNO")
        self.assertEqual(rebuilt[2]["match_confidence"], "disambiguated_geo")
        self.assertEqual(rebuilt[2]["population"], 1500)

    def test_unmatched_facility_emits_null_metrics_without_cloning(self) -> None:
        roster = [
            {
                "name": "UNMATCHED PRISON",
                "state": "NEVADA",
                "jurisdiction": "STATE",
                "latitude": 39.16,
                "longitude": -119.76,
            }
        ]
        rebuilt = rebuild_facilities.rebuild_from_upstream(roster, [], [])
        self.assertEqual(len(rebuilt), 1)
        rec = rebuilt[0]
        self.assertEqual(rec["metrics_status"], "unmatched")
        self.assertEqual(rec["match_confidence"], "unmatched")
        self.assertIsNone(rec["collision_group_id"])
        for field in rebuild_facilities.METRIC_FIELDS:
            self.assertIsNone(rec[field], f"Expected {field} to be None for unmatched record")

    def test_cli_is_deterministic_from_csv_inputs(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            roster_path = tmp / "roster.json"
            csfcf_path = tmp / "csfcf.csv"
            prea_path = tmp / "prea.csv"
            out1 = tmp / "out1.json"
            out2 = tmp / "out2.json"
            man1 = tmp / "man1.json"
            man2 = tmp / "man2.json"

            roster_path.write_text(
                json.dumps(
                    [
                        {
                            "name": "PHOENIX STATE PRISON",
                            "state": "ARIZONA",
                            "jurisdiction": "STATE",
                            "latitude": 33.45,
                            "longitude": -112.02,
                        }
                    ]
                ),
                encoding="utf-8",
            )
            with csfcf_path.open("w", encoding="utf-8", newline="") as fh:
                writer = csv.DictWriter(
                    fh,
                    fieldnames=[
                        "csfcf_id",
                        "name",
                        "state",
                        "jurisdiction",
                        "population",
                        "occupancy",
                        "staff_ratio",
                        "psychiatric_unit",
                        "active_programs",
                        "max_custody",
                    ],
                )
                writer.writeheader()
                writer.writerow(
                    {
                        "csfcf_id": "AZ-101",
                        "name": "PHOENIX STATE PRISON",
                        "state": "AZ",
                        "jurisdiction": "STATE",
                        "population": "612",
                        "occupancy": "88.5",
                        "staff_ratio": "31.2",
                        "psychiatric_unit": "true",
                        "active_programs": "2",
                        "max_custody": "45.0",
                    }
                )
            with prea_path.open("w", encoding="utf-8", newline="") as fh:
                writer = csv.DictWriter(
                    fh,
                    fieldnames=[
                        "prea_id",
                        "name",
                        "state",
                        "jurisdiction",
                        "prea_incidents",
                        "risk_tier",
                    ],
                )
                writer.writeheader()
                writer.writerow(
                    {
                        "prea_id": "PREA-AZ-101",
                        "name": "PHOENIX STATE PRISON",
                        "state": "ARIZONA",
                        "jurisdiction": "STATE",
                        "prea_incidents": "12",
                        "risk_tier": "standard",
                    }
                )

            base_manifest = json.loads((ROOT / "data" / "data_manifest.json").read_text())
            man1.write_text(json.dumps(base_manifest), encoding="utf-8")
            man2.write_text(json.dumps(base_manifest), encoding="utf-8")

            rc1 = rebuild_facilities.main(
                [
                    "--roster",
                    str(roster_path),
                    "--csfcf",
                    str(csfcf_path),
                    "--prea",
                    str(prea_path),
                    "--output",
                    str(out1),
                    "--manifest",
                    str(man1),
                    "--last-verified",
                    "2027-01-01",
                ]
            )
            rc2 = rebuild_facilities.main(
                [
                    "--roster",
                    str(roster_path),
                    "--csfcf",
                    str(csfcf_path),
                    "--prea",
                    str(prea_path),
                    "--output",
                    str(out2),
                    "--manifest",
                    str(man2),
                    "--last-verified",
                    "2027-01-01",
                ]
            )
            self.assertEqual(rc1, 0)
            self.assertEqual(rc2, 0)
            self.assertEqual(out1.read_bytes(), out2.read_bytes())
            self.assertEqual(man1.read_bytes(), man2.read_bytes())
            self.assertEqual(validate_data.validate(out1, man1), [])

    def test_validate_data_rejects_cross_state_collision(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            fac_path = tmp / "facilities.json"
            man_path = tmp / "manifest.json"

            colliding = [
                {
                    "name": "COLUMBIA CORRECTIONAL INSTITUTION",
                    "jurisdiction": "STATE",
                    "state": "FLORIDA",
                    "latitude": 30.20,
                    "longitude": -82.64,
                    "population": 1350,
                    "occupancy": 102.4,
                    "staff_ratio": 18.2,
                    "psychiatric_unit": True,
                    "active_programs": 2,
                    "max_custody": 14.5,
                    "prea_incidents": 24,
                    "risk_tier": "high_stress",
                    "metrics_status": "unverified_duplicate_join",
                    "collision_group_id": "collision-01",
                    "upstream_csfcf_id": None,
                    "upstream_prea_id": None,
                    "match_confidence": "legacy_unique",
                },
                {
                    "name": "COLUMBIA CORRECTIONAL INSTITUTION",
                    "jurisdiction": "STATE",
                    "state": "WISCONSIN",
                    "latitude": 43.54,
                    "longitude": -89.46,
                    "population": 1350,
                    "occupancy": 102.4,
                    "staff_ratio": 18.2,
                    "psychiatric_unit": True,
                    "active_programs": 2,
                    "max_custody": 14.5,
                    "prea_incidents": 24,
                    "risk_tier": "high_stress",
                    "metrics_status": "unverified_duplicate_join",
                    "collision_group_id": "collision-01",
                    "upstream_csfcf_id": None,
                    "upstream_prea_id": None,
                    "match_confidence": "legacy_unique",
                },
            ]
            fac_bytes = (json.dumps(colliding, indent=2) + "\n").encode("utf-8")
            fac_path.write_bytes(fac_bytes)

            manifest = json.loads((ROOT / "data" / "data_manifest.json").read_text())
            manifest["dataset_sha256"] = hashlib.sha256(fac_bytes).hexdigest()
            manifest["total_facilities"] = 2
            manifest["tier_counts"] = {"high_stress": 2, "standard": 0, "unmatched": 0}
            manifest["jurisdiction_counts"] = {"STATE": 2, "FEDERAL": 0, "COUNTY": 0}
            manifest["metric_collision_summary"] = {
                "verified_facilities": 0,
                "unmatched_facilities": 0,
                "flagged_facilities": 2,
                "unique_metric_tuples": 1,
                "collision_groups": 1,
                "cross_state_collision_groups": 1,
                "cross_state_flagged_facilities": 2,
            }
            man_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

            errors = validate_data.validate(fac_path, man_path)
            self.assertTrue(
                any("Cross-state duplicate 8-metric collision is forbidden" in e for e in errors),
                f"Expected cross-state collision rejection error, got: {errors}",
            )

    def test_prea_scaling_generated_and_drift_rejected(self) -> None:
        manifest = json.loads((ROOT / "data" / "data_manifest.json").read_text(encoding="utf-8"))
        prea_note = manifest["methodology_notes"]["prea_scaling"]
        self.assertIn("12: 297", prea_note)
        self.assertIn("24: 62", prea_note)
        self.assertIn("139 unmatched", prea_note)
        self.assertNotIn("393", prea_note)
        self.assertNotIn("36: 9", prea_note)

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            fac_path = tmp / "facilities.json"
            man_path = tmp / "manifest.json"
            fac_bytes = (ROOT / "data" / "facilities.json").read_bytes()
            fac_path.write_bytes(fac_bytes)

            drifted_manifest = json.loads(json.dumps(manifest))
            drifted_manifest["methodology_notes"]["prea_scaling"] = (
                "All 498 PREA incident counts preserved from the source export occur in exact "
                "multiples of 12 (12: 393, 24: 96, 36: 9)."
            )
            man_path.write_text(json.dumps(drifted_manifest, indent=2) + "\n", encoding="utf-8")

            errors = validate_data.validate(fac_path, man_path)
            self.assertTrue(
                any("methodology_notes.prea_scaling" in err for err in errors),
                f"Expected prea_scaling drift error, got: {errors}",
            )

            # Verify build_manifest automatically reflects future threshold counts (e.g. 36).
            synthetic = [
                {
                    "name": "ALPHA PRISON",
                    "jurisdiction": "STATE",
                    "state": "TEXAS",
                    "latitude": 30.2,
                    "longitude": -97.7,
                    "population": 1000,
                    "occupancy": 100.0,
                    "staff_ratio": 20.0,
                    "psychiatric_unit": True,
                    "active_programs": 2,
                    "max_custody": 15.0,
                    "prea_incidents": 36,
                    "risk_tier": "high_stress",
                    "metrics_status": "verified",
                    "collision_group_id": None,
                    "upstream_csfcf_id": "TX-1",
                    "upstream_prea_id": "P-1",
                    "match_confidence": "exact_composite",
                },
                {
                    "name": "BETA PRISON",
                    "jurisdiction": "STATE",
                    "state": "MAINE",
                    "latitude": 44.3,
                    "longitude": -69.7,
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
                    "upstream_csfcf_id": None,
                    "upstream_prea_id": None,
                    "match_confidence": "unmatched",
                },
            ]
            syn_bytes = (json.dumps(synthetic, indent=2) + "\n").encode("utf-8")
            syn_manifest = rebuild_facilities.build_manifest(
                manifest,
                synthetic,
                syn_bytes,
                used_upstream=True,
                last_verified="2027-01-01",
            )
            self.assertIn("36: 1", syn_manifest["methodology_notes"]["prea_scaling"])
            self.assertIn("1 unmatched", syn_manifest["methodology_notes"]["prea_scaling"])
            syn_fac_path = tmp / "syn_facilities.json"
            syn_man_path = tmp / "syn_manifest.json"
            syn_fac_path.write_bytes(syn_bytes)
            syn_man_path.write_text(json.dumps(syn_manifest, indent=2) + "\n", encoding="utf-8")
            self.assertEqual(validate_data.validate(syn_fac_path, syn_man_path), [])


if __name__ == "__main__":
    unittest.main()
