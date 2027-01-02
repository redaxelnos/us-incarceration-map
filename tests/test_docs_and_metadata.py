#!/usr/bin/env python3
"""Tests for scripts/validate_readme_and_metadata.py and scripts/sync_github_metadata.py."""

from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import re
import tempfile
import unittest
import urllib.error
from pathlib import Path
from typing import Any
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = REPO_ROOT / "scripts"


def _load_script(name: str) -> Any:
    path = SCRIPTS_DIR / f"{name}.py"
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


validate_readme_and_metadata = _load_script("validate_readme_and_metadata")
sync_github_metadata = _load_script("sync_github_metadata")


def _write_valid_fixture(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("<!doctype html><html></html>\n", encoding="utf-8")
    (tmp_path / "LICENSE").write_text("MIT\n", encoding="utf-8")
    (tmp_path / "README.md").write_text(
        "# Sample Project\n\n"
        "## Overview\n\n"
        "See [LICENSE](LICENSE).\n\n"
        "```bash\n"
        "python3 -m http.server 8000\n"
        "```\n",
        encoding="utf-8",
    )
    (tmp_path / "portfolio-metadata.json").write_text(
        json.dumps(
            {
                "description": "Sample portfolio repository.",
                "topics": ["javascript", "leaflet", "geospatial"],
                "homepage_url": "https://example.github.io/sample/",
                "entrypoint": "index.html",
                "live_demo_status": "live",
            }
        ),
        encoding="utf-8",
    )


class DocsAndMetadataTest(unittest.TestCase):
    def test_repository_readme_and_metadata_pass(self) -> None:
        errors = validate_readme_and_metadata.validate_repository(REPO_ROOT)
        self.assertEqual(errors, [])

    def test_duplicate_h2_heading_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            _write_valid_fixture(tmp_path)
            (tmp_path / "README.md").write_text(
                "# Sample\n\n## Overview\n\nText.\n\n## Overview\n\nDuplicate.\n",
                encoding="utf-8",
            )
            errors = validate_readme_and_metadata.validate_repository(tmp_path)
            self.assertTrue(any("Duplicate H2 heading" in err for err in errors))

    def test_broken_relative_link_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            _write_valid_fixture(tmp_path)
            (tmp_path / "README.md").write_text(
                "# Sample\n\n## Overview\n\nSee [Missing](does_not_exist.js).\n",
                encoding="utf-8",
            )
            errors = validate_readme_and_metadata.validate_repository(tmp_path)
            self.assertTrue(any("Broken relative link target" in err for err in errors))

    def test_invalid_metadata_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            _write_valid_fixture(tmp_path)
            (tmp_path / "portfolio-metadata.json").write_text(
                json.dumps(
                    {
                        "description": "",
                        "topics": ["OnlyOne"],
                        "homepage_url": "",
                        "entrypoint": "missing.html",
                        "live_demo_status": "live",
                    }
                ),
                encoding="utf-8",
            )
            errors = validate_readme_and_metadata.validate_repository(tmp_path)
            self.assertTrue(any("description" in err for err in errors))
            self.assertTrue(any("topics" in err for err in errors))
            self.assertTrue(any("homepage_url" in err for err in errors))
            self.assertTrue(any("entrypoint" in err for err in errors))

    def test_sync_script_dry_run_succeeds(self) -> None:
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            exit_code = sync_github_metadata.main(
                [
                    "--repo-root",
                    str(REPO_ROOT),
                    "--repo",
                    "redaxelnos/us-incarceration-map",
                    "--method",
                    "api",
                    "--dry-run",
                ]
            )
        self.assertEqual(exit_code, 0)
        payload = json.loads(buf.getvalue())
        self.assertEqual(payload["repo"], "redaxelnos/us-incarceration-map")
        self.assertEqual(payload["method"], "api")
        self.assertEqual(payload["homepage"], "https://redaxelnos.github.io/us-incarceration-map/")
        self.assertEqual(len(payload["topics"]), 6)

    def test_check_homepage_reachability_accepts_2xx_and_3xx(self) -> None:
        class _FakeResponse:
            def __init__(self, status: int) -> None:
                self.status = status

            def __enter__(self) -> _FakeResponse:
                return self

            def __exit__(self, *args: object) -> None:
                return None

        fake_opener = mock.MagicMock()
        fake_opener.open.return_value = _FakeResponse(200)
        with mock.patch.object(
            sync_github_metadata.urllib.request, "build_opener", return_value=fake_opener
        ):
            self.assertEqual(
                sync_github_metadata.check_homepage_reachability("https://example.com"), 200
            )

        fake_opener.open.side_effect = urllib.error.HTTPError(
            "https://example.com", 302, "Found", {}, io.BytesIO(b"")
        )
        with mock.patch.object(
            sync_github_metadata.urllib.request, "build_opener", return_value=fake_opener
        ):
            self.assertEqual(
                sync_github_metadata.check_homepage_reachability("https://example.com"), 302
            )

    def test_check_homepage_reachability_falls_back_to_get_on_405(self) -> None:
        class _FakeResponse:
            def __init__(self, status: int) -> None:
                self.status = status

            def __enter__(self) -> _FakeResponse:
                return self

            def __exit__(self, *args: object) -> None:
                return None

        methods_seen: list[str] = []

        def fake_open(req: Any, timeout: float = 15.0) -> _FakeResponse:
            methods_seen.append(req.get_method())
            if req.get_method() == "HEAD":
                raise urllib.error.HTTPError(
                    req.full_url, 405, "Method Not Allowed", {}, io.BytesIO(b"")
                )
            return _FakeResponse(200)

        fake_opener = mock.MagicMock()
        fake_opener.open.side_effect = fake_open
        with mock.patch.object(
            sync_github_metadata.urllib.request, "build_opener", return_value=fake_opener
        ):
            self.assertEqual(
                sync_github_metadata.check_homepage_reachability("https://example.com"), 200
            )
        self.assertEqual(methods_seen, ["HEAD", "GET"])

    def test_check_homepage_reachability_rejects_4xx_and_network_errors(self) -> None:
        fake_opener = mock.MagicMock()
        fake_opener.open.side_effect = urllib.error.HTTPError(
            "https://example.com", 404, "Not Found", {}, io.BytesIO(b"")
        )
        with (
            mock.patch.object(
                sync_github_metadata.urllib.request, "build_opener", return_value=fake_opener
            ),
            self.assertRaisesRegex(RuntimeError, "HTTP 404"),
        ):
            sync_github_metadata.check_homepage_reachability("https://example.com")

        fake_opener.open.side_effect = urllib.error.URLError("DNS lookup failed")
        with (
            mock.patch.object(
                sync_github_metadata.urllib.request, "build_opener", return_value=fake_opener
            ),
            self.assertRaisesRegex(RuntimeError, "unreachable"),
        ):
            sync_github_metadata.check_homepage_reachability("https://example.com")

    def test_sync_script_check_homepage_flag_behavior(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            _write_valid_fixture(tmp_path)
            buf = io.StringIO()
            with (
                mock.patch.object(
                    sync_github_metadata, "check_homepage_reachability", return_value=200
                ) as mock_check,
                contextlib.redirect_stdout(buf),
            ):
                exit_code = sync_github_metadata.main(
                    [
                        "--repo-root",
                        str(tmp_path),
                        "--repo",
                        "redaxelnos/us-incarceration-map",
                        "--check-homepage",
                        "--dry-run",
                    ]
                )
            self.assertEqual(exit_code, 0)
            mock_check.assert_called_once_with("https://example.github.io/sample/")

            (tmp_path / "portfolio-metadata.json").write_text(
                json.dumps(
                    {
                        "description": "Sample portfolio repository.",
                        "topics": ["javascript", "leaflet", "geospatial"],
                        "homepage_url": "",
                        "entrypoint": "index.html",
                        "live_demo_status": "pending_deployment",
                    }
                ),
                encoding="utf-8",
            )
            with (
                mock.patch.object(sync_github_metadata, "check_homepage_reachability") as mock_skip,
                contextlib.redirect_stdout(io.StringIO()),
            ):
                skip_code = sync_github_metadata.main(
                    [
                        "--repo-root",
                        str(tmp_path),
                        "--repo",
                        "redaxelnos/us-incarceration-map",
                        "--check-homepage",
                        "--dry-run",
                    ]
                )
            self.assertEqual(skip_code, 0)
            mock_skip.assert_not_called()

    def test_sync_metadata_workflow_uses_github_app_token_and_broadened_paths(self) -> None:
        wf_text = (REPO_ROOT / ".github" / "workflows" / "sync-metadata.yml").read_text(
            encoding="utf-8"
        )
        self.assertIsNone(re.search(r"^\s*contents:\s*write\b", wf_text, re.MULTILINE))
        self.assertIn(
            "actions/create-github-app-token@acaece7d8da19e4b5d04e168913c70a76932682e", wf_text
        )
        self.assertIn("vars.DATA_REFRESH_APP_ID", wf_text)
        self.assertIn("secrets.DATA_REFRESH_APP_PRIVATE_KEY", wf_text)
        self.assertIn("permission-administration: write", wf_text)
        self.assertIn("secrets.METADATA_SYNC_TOKEN", wf_text)
        self.assertIn('"portfolio-metadata.json"', wf_text)
        self.assertIn('".github/workflows/sync-metadata.yml"', wf_text)
        self.assertIn('"scripts/sync_github_metadata.py"', wf_text)
        self.assertIn("workflow_dispatch:", wf_text)

    def test_sync_metadata_workflow_supports_dedicated_app_and_push_dry_run_fallback(self) -> None:
        wf_text = (REPO_ROOT / ".github" / "workflows" / "sync-metadata.yml").read_text(
            encoding="utf-8"
        )
        self.assertIn("vars.METADATA_SYNC_APP_ID", wf_text)
        self.assertIn("secrets.METADATA_SYNC_APP_PRIVATE_KEY", wf_text)
        self.assertIn('if [ "${CREDENTIAL_SOURCE}" = "dry_run" ]', wf_text)
        self.assertIn("::warning title=Metadata sync running in dry-run mode::", wf_text)
        self.assertIn(
            'python scripts/sync_github_metadata.py --dry-run --repo "${TARGET_REPO}"', wf_text
        )
        self.assertIn("::error title=Metadata sync credentials missing::", wf_text)

        agents_text = (REPO_ROOT / "AGENTS.md").read_text(encoding="utf-8")
        readme_text = (REPO_ROOT / "README.md").read_text(encoding="utf-8")
        for doc_text in (agents_text, readme_text):
            self.assertIn("sync-metadata.yml", doc_text)
            self.assertIn("python scripts/sync_github_metadata.py --dry-run", doc_text)
            self.assertIn("Administration: write", doc_text)


if __name__ == "__main__":
    unittest.main()
