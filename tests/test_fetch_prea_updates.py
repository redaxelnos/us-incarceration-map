#!/usr/bin/env python3
"""Unit tests for scripts/fetch_prea_updates.py and rebuild_facilities.py integration."""

from __future__ import annotations

import csv
import importlib.util
import io
import json
import tempfile
import unittest
import urllib.error
from pathlib import Path
from typing import Any
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent


def _load_script(name: str) -> Any:
    path = ROOT / "scripts" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


fetch_prea_updates = _load_script("fetch_prea_updates")
rebuild_facilities = _load_script("rebuild_facilities")
validate_data = _load_script("validate_data")


class FetchPreaUpdatesTest(unittest.TestCase):
    def test_https_only_enforced(self) -> None:
        with self.assertRaises(ValueError):
            fetch_prea_updates.validate_https_url("http://example.com/prea.csv")
        with self.assertRaises(ValueError):
            fetch_prea_updates.validate_https_url("file:///etc/passwd")
        self.assertEqual(
            fetch_prea_updates.validate_https_url("https://bjs.ojp.gov/prea.csv"),
            "https://bjs.ojp.gov/prea.csv",
        )

    def test_zero_imputation_and_cross_state_ambiguity_rejection(self) -> None:
        roster_index = {
            "COLUMBIA CORRECTIONAL INSTITUTION": {"FLORIDA", "WISCONSIN"},
            "SAN QUENTIN STATE PRISON": {"CALIFORNIA"},
        }
        raw_rows = [
            # Ambiguous multi-state name with NO state column -> MUST be dropped
            {
                "Facility_Name": "Columbia Correctional Institution",
                "All_Time_Abuse_Allegations": "10",
                "All_Time_Harassment_Allegations": "2",
                "Latest_Audit_Date": "2024-05-12",
            },
            # Explicit state -> preserved
            {
                "Facility_Name": "Columbia Correctional Institution",
                "State": "FL",
                "Jurisdiction": "STATE",
                "All_Time_Abuse_Allegations": "18",
                "All_Time_Harassment_Allegations": "6",
                "Latest_Audit_Date": "2025-03-01",
            },
            # Unique roster state -> resolved safely
            {
                "Facility_Name": "San Quentin State Prison",
                "All_Time_Abuse_Allegations": "12",
                "All_Time_Harassment_Allegations": "",
                "Latest_Audit_Date": "2024-11-10",
            },
            # Missing BOTH abuse & harassment counts -> MUST be dropped (zero imputation)
            {
                "Facility_Name": "Folsom State Prison",
                "State": "CA",
                "All_Time_Abuse_Allegations": "",
                "All_Time_Harassment_Allegations": "",
                "Latest_Audit_Date": "2024-01-01",
            },
        ]

        normalized, stats = fetch_prea_updates.normalize_prea_rows(
            raw_rows,
            roster_name_states=roster_index,
        )
        self.assertEqual(stats["dropped_ambiguous_state"], 1)
        self.assertEqual(stats["dropped_missing_incidents"], 1)
        self.assertEqual(stats["normalized_rows"], 2)

        by_state = {r["state"]: r for r in normalized}
        self.assertEqual(by_state["FLORIDA"]["prea_incidents"], 24)
        self.assertEqual(by_state["FLORIDA"]["latest_audit_year"], "2025")
        self.assertEqual(by_state["CALIFORNIA"]["prea_incidents"], 12)
        self.assertEqual(by_state["CALIFORNIA"]["latest_audit_year"], "2024")

    def test_normalized_output_feeds_rebuild_facilities_and_passes_validation(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            raw_prea_path = tmp / "prea_facility_rankings.csv"
            norm_prea_path = tmp / "prea_normalized.csv"
            roster_path = tmp / "roster.json"
            csfcf_path = tmp / "csfcf.csv"
            out_fac = tmp / "facilities.json"
            out_man = tmp / "manifest.json"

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
            with raw_prea_path.open("w", encoding="utf-8", newline="") as fh:
                writer = csv.DictWriter(
                    fh,
                    fieldnames=[
                        "Facility_Name",
                        "State",
                        "Jurisdiction",
                        "All_Time_Abuse_Allegations",
                        "All_Time_Harassment_Allegations",
                        "Latest_Audit_Date",
                    ],
                )
                writer.writeheader()
                writer.writerow(
                    {
                        "Facility_Name": "Phoenix State Prison",
                        "State": "AZ",
                        "Jurisdiction": "STATE",
                        "All_Time_Abuse_Allegations": "9",
                        "All_Time_Harassment_Allegations": "3",
                        "Latest_Audit_Date": "2025-08-14",
                    }
                )

            rc_ingest = fetch_prea_updates.main(
                [
                    "--input",
                    str(raw_prea_path),
                    "--roster",
                    str(roster_path),
                    "--output",
                    str(norm_prea_path),
                ]
            )
            self.assertEqual(rc_ingest, 0)
            self.assertTrue(norm_prea_path.is_file())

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

            base_manifest = json.loads(
                (ROOT / "data" / "data_manifest.json").read_text(encoding="utf-8")
            )
            out_man.write_text(json.dumps(base_manifest), encoding="utf-8")

            rc_rebuild = rebuild_facilities.main(
                [
                    "--roster",
                    str(roster_path),
                    "--csfcf",
                    str(csfcf_path),
                    "--prea",
                    str(norm_prea_path),
                    "--output",
                    str(out_fac),
                    "--manifest",
                    str(out_man),
                    "--last-verified",
                    "2027-01-02",
                ]
            )
            self.assertEqual(rc_rebuild, 0)
            self.assertEqual(validate_data.validate(out_fac, out_man), [])
            rebuilt = json.loads(out_fac.read_text(encoding="utf-8"))
            self.assertEqual(rebuilt[0]["prea_incidents"], 12)
            self.assertEqual(rebuilt[0]["metrics_status"], "verified")

    def test_catalog_audit_head_fallback_to_get_on_405(self) -> None:
        class _FakeResponse:
            def __init__(self, url: str) -> None:
                self.status = 200
                self._url = url
                self.headers = {"Last-Modified": "Fri, 02 Jan 2027 00:00:00 GMT"}

            def geturl(self) -> str:
                return self._url

            def read(self) -> bytes:
                return b"<html>ok</html>"

            def __enter__(self) -> _FakeResponse:
                return self

            def __exit__(self, *args: object) -> None:
                return None

        methods: list[str] = []

        def fake_urlopen(req: Any, timeout: int = 20) -> _FakeResponse:
            methods.append(req.get_method())
            if req.get_method() == "HEAD":
                raise urllib.error.HTTPError(
                    req.full_url, 405, "Method Not Allowed", {}, io.BytesIO(b"")
                )
            return _FakeResponse(req.full_url)

        with mock.patch.object(
            fetch_prea_updates.urllib.request, "urlopen", side_effect=fake_urlopen
        ):
            rc, report = fetch_prea_updates.run_catalog_audit(
                urls=(
                    (
                        "Test PRC",
                        "https://www.prearesourcecenter.org/audit/list-of-audited-facilities",
                    ),
                ),
                retries=0,
            )
        self.assertEqual(rc, 0)
        self.assertTrue(report["ok"])
        self.assertEqual(methods, ["HEAD", "GET"])


if __name__ == "__main__":
    unittest.main()
