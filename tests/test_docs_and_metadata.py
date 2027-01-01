#!/usr/bin/env python3
"""Tests for scripts/validate_readme_and_metadata.py and scripts/sync_github_metadata.py."""

from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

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


if __name__ == "__main__":
    unittest.main()
