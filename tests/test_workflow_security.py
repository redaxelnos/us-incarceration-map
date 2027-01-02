#!/usr/bin/env python3
"""Security and reliability tests enforcing commit-SHA pinning and job timeouts in GitHub Actions workflows."""

from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKFLOWS_DIR = ROOT / ".github" / "workflows"

# Matches a YAML `uses:` key (either as a mapping key or as the first key of a list item).
USES_LINE_RE = re.compile(r"^\s*(?:-\s+)?uses\s*:\s*(.+?)\s*$")

# Matches a YAML key whose value starts a block scalar (e.g., `run: |`, `body: >-`).
BLOCK_SCALAR_START_RE = re.compile(r"^(\s*)(?:-\s+)?[^#\s][^:]*:\s*[|>][0-9+-]*\s*(?:#.*)?$")

# Matches an external GitHub Action or reusable workflow pinned to a 40-char lowercase hex SHA.
PINNED_ACTION_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:/[^\s@]+)?@[0-9a-f]{40}$")

MAX_WORKFLOW_TIMEOUT_MINUTES = 60
JOBS_SECTION_RE = re.compile(r"^jobs\s*:\s*(?:#.*)?$")
JOB_HEADER_RE = re.compile(r"^([A-Za-z0-9_-]+)\s*:\s*(?:#.*)?$")
TIMEOUT_MINUTES_RE = re.compile(r"^timeout-minutes\s*:\s*(.*)$")
INTEGER_LITERAL_RE = re.compile(r"^[+-]?[0-9]+$")


def _strip_yaml_value(raw_value: str) -> str:
    """Extract the unquoted scalar value from a YAML line, stripping inline comments."""
    value = raw_value.strip()
    if not value:
        return ""
    if value[0] in ("'", '"'):
        quote = value[0]
        end = value.find(quote, 1)
        if end != -1:
            return value[1:end].strip()
        return value[1:].strip()
    # Strip trailing inline YAML comment (` # ...`).
    return re.split(r"\s+#", value, maxsplit=1)[0].strip()


def extract_uses_references(content: str) -> list[tuple[int, str]]:
    """Return `(line_number, target)` pairs for all `uses:` entries in workflow YAML text."""
    references: list[tuple[int, str]] = []
    block_scalar_indent: int | None = None

    for line_no, line in enumerate(content.splitlines(), start=1):
        stripped = line.strip()

        if block_scalar_indent is not None:
            if not stripped:
                continue
            indent = len(line) - len(line.lstrip(" "))
            if indent > block_scalar_indent:
                continue
            block_scalar_indent = None

        if not stripped or stripped.startswith("#"):
            continue

        block_match = BLOCK_SCALAR_START_RE.match(line)
        if block_match:
            block_scalar_indent = len(block_match.group(1))
            continue

        uses_match = USES_LINE_RE.match(line)
        if uses_match:
            target = _strip_yaml_value(uses_match.group(1))
            if target:
                references.append((line_no, target))

    return references


def find_unpinned_uses(content: str) -> list[tuple[int, str]]:
    """Return `(line_number, target)` pairs for external `uses:` entries not pinned to a 40-char SHA."""
    violations: list[tuple[int, str]] = []
    for line_no, target in extract_uses_references(content):
        if target.startswith("./") or target.startswith("docker://"):
            continue
        if not PINNED_ACTION_RE.fullmatch(target):
            violations.append((line_no, target))
    return violations


def _strip_inline_comment(raw_value: str) -> str:
    """Strip an unquoted trailing YAML `# ...` comment while preserving quotes for type checks."""
    value = raw_value.strip()
    if not value or value.startswith("#"):
        return ""
    return re.split(r"\s+#", value, maxsplit=1)[0].strip()


def extract_job_timeouts(content: str) -> list[tuple[str, int, str | None]]:
    """Return `(job_name, line_number, raw_timeout)` for every job under top-level `jobs:`."""
    jobs: list[list[object]] = []
    in_jobs = False
    job_indent: int | None = None
    current_job_idx: int | None = None
    current_job_key_indent: int | None = None
    block_scalar_indent: int | None = None

    for line_no, line in enumerate(content.splitlines(), start=1):
        stripped = line.strip()
        indent = len(line) - len(line.lstrip(" "))

        if block_scalar_indent is not None:
            if not stripped or indent > block_scalar_indent:
                continue
            block_scalar_indent = None

        if not stripped or stripped.startswith("#"):
            continue

        if not in_jobs:
            if indent == 0 and JOBS_SECTION_RE.match(stripped):
                in_jobs = True
                continue
            block_match = BLOCK_SCALAR_START_RE.match(line)
            if block_match:
                block_scalar_indent = len(block_match.group(1))
            continue

        if indent == 0:
            in_jobs = False
            current_job_idx = None
            block_match = BLOCK_SCALAR_START_RE.match(line)
            if block_match:
                block_scalar_indent = len(block_match.group(1))
            continue

        if job_indent is None:
            job_indent = indent

        if indent == job_indent:
            job_match = JOB_HEADER_RE.match(stripped)
            if job_match:
                jobs.append([job_match.group(1), line_no, None])
                current_job_idx = len(jobs) - 1
                current_job_key_indent = None
            continue

        if current_job_idx is not None and indent > job_indent:
            if current_job_key_indent is None:
                current_job_key_indent = indent
            if indent == current_job_key_indent:
                timeout_match = TIMEOUT_MINUTES_RE.match(stripped)
                if timeout_match:
                    jobs[current_job_idx][2] = _strip_inline_comment(timeout_match.group(1))

        block_match = BLOCK_SCALAR_START_RE.match(line)
        if block_match:
            block_scalar_indent = len(block_match.group(1))

    return [(str(name), int(line_no), raw) for name, line_no, raw in jobs]


def find_timeout_violations(
    content: str,
    max_minutes: int = MAX_WORKFLOW_TIMEOUT_MINUTES,
) -> list[tuple[str, int, str]]:
    """Return `(job_name, line_number, reason)` for jobs missing a valid bounded `timeout-minutes`."""
    violations: list[tuple[str, int, str]] = []
    for job_name, line_no, raw_timeout in extract_job_timeouts(content):
        if raw_timeout is None or raw_timeout == "":
            violations.append((job_name, line_no, "missing job-level timeout-minutes"))
            continue
        if not INTEGER_LITERAL_RE.fullmatch(raw_timeout):
            violations.append(
                (job_name, line_no, f"invalid non-integer timeout-minutes: {raw_timeout!r}")
            )
            continue
        minutes = int(raw_timeout)
        if minutes <= 0:
            violations.append(
                (job_name, line_no, f"timeout-minutes must be positive (got {minutes})")
            )
        elif minutes > max_minutes:
            violations.append(
                (job_name, line_no, f"timeout-minutes exceeds {max_minutes} (got {minutes})")
            )
    return violations


class WorkflowSecurityTest(unittest.TestCase):
    def test_all_workflow_actions_are_pinned_to_full_commit_sha(self) -> None:
        workflow_files = sorted(
            [*WORKFLOWS_DIR.glob("*.yml"), *WORKFLOWS_DIR.glob("*.yaml")],
        )
        self.assertTrue(workflow_files, f"No workflow files found under {WORKFLOWS_DIR}")

        failures: list[str] = []
        total_checked = 0

        for workflow_path in workflow_files:
            content = workflow_path.read_text(encoding="utf-8")
            refs = extract_uses_references(content)
            total_checked += len(refs)
            for line_no, target in find_unpinned_uses(content):
                rel_path = workflow_path.relative_to(ROOT)
                failures.append(
                    f"{rel_path}:{line_no}: '{target}' is not pinned to a 40-character commit SHA",
                )

        self.assertGreater(total_checked, 0, "Expected at least one `uses:` entry in workflows")
        self.assertEqual(
            failures,
            [],
            "Found unpinned GitHub Actions references:\n" + "\n".join(failures),
        )

    def test_all_workflow_jobs_define_bounded_timeout_minutes(self) -> None:
        workflow_files = sorted(
            [*WORKFLOWS_DIR.glob("*.yml"), *WORKFLOWS_DIR.glob("*.yaml")],
        )
        self.assertTrue(workflow_files, f"No workflow files found under {WORKFLOWS_DIR}")

        failures: list[str] = []
        total_jobs = 0

        for workflow_path in workflow_files:
            content = workflow_path.read_text(encoding="utf-8")
            rel_path = workflow_path.relative_to(ROOT)
            jobs = extract_job_timeouts(content)
            self.assertTrue(jobs, f"{rel_path} defines no jobs")
            total_jobs += len(jobs)
            for job_name, line_no, reason in find_timeout_violations(content):
                failures.append(f"{rel_path}:{line_no} (job '{job_name}'): {reason}")

        self.assertGreater(total_jobs, 0, "Expected at least one workflow job")
        self.assertEqual(
            failures,
            [],
            "Found GitHub Actions jobs with missing or invalid timeout-minutes:\n"
            + "\n".join(failures),
        )

    def test_timeout_validator_accepts_positive_bounded_integers(self) -> None:
        sample = """
jobs:
  fast-check:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: echo ok
  long-etl:
    runs-on: ubuntu-latest
    timeout-minutes: 60 # Tier 4 limit
    steps:
      - run: |
          echo "timeout-minutes: 999"
"""
        self.assertEqual(find_timeout_violations(sample), [])

    def test_timeout_validator_rejects_missing_non_positive_or_unbounded_values(self) -> None:
        sample = """
jobs:
  missing-timeout:
    runs-on: ubuntu-latest
    steps:
      - name: Step-only timeout should not satisfy job-level timeout
        timeout-minutes: 10
        run: echo ok
  zero-timeout:
    runs-on: ubuntu-latest
    timeout-minutes: 0
    steps:
      - run: echo ok
  negative-timeout:
    runs-on: ubuntu-latest
    timeout-minutes: -5
    steps:
      - run: echo ok
  excessive-timeout:
    runs-on: ubuntu-latest
    timeout-minutes: 61
    steps:
      - run: echo ok
  string-timeout:
    runs-on: ubuntu-latest
    timeout-minutes: "15"
    steps:
      - run: echo ok
"""
        violations = find_timeout_violations(sample)
        self.assertEqual(
            [job_name for job_name, _, _ in violations],
            [
                "missing-timeout",
                "zero-timeout",
                "negative-timeout",
                "excessive-timeout",
                "string-timeout",
            ],
        )

    def test_validator_accepts_pinned_local_and_docker_references(self) -> None:
        sample = """
jobs:
  build:
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: "actions/configure-pages@983d7736d9b0ae728b81ab479565c72886d7745b"
      - uses: 'owner/repo/.github/workflows/reusable.yml@184611a949513b20f61dfa428290541c8711cfdf'
      - uses: ./.github/actions/local-setup
      - uses: docker://alpine:3.20
      # uses: actions/commented-out@v1
      - name: Print example
        run: |
          echo "example:"
          uses: actions/not-a-step@v1
"""
        self.assertEqual(find_unpinned_uses(sample), [])

    def test_validator_rejects_mutable_tags_and_invalid_shas(self) -> None:
        sample = """
jobs:
  build:
    steps:
      - uses: actions/configure-pages@v5
      - uses: actions/checkout@main
      - uses: actions/setup-python@6d4fd22
      - uses: actions/upload-artifact@CF430E030DDBB5B0ABF93D22962F4752F3646CD9
      - uses: actions/missing-ref
"""
        violations = find_unpinned_uses(sample)
        self.assertEqual(
            [target for _, target in violations],
            [
                "actions/configure-pages@v5",
                "actions/checkout@main",
                "actions/setup-python@6d4fd22",
                "actions/upload-artifact@CF430E030DDBB5B0ABF93D22962F4752F3646CD9",
                "actions/missing-ref",
            ],
        )

    def test_data_refresh_workflow_uses_github_app_token_and_read_only_github_token(self) -> None:
        wf_text = (WORKFLOWS_DIR / "data-refresh.yml").read_text(encoding="utf-8")
        pr_pin = "peter-evans/create-pull-request@e5b5aa8e18f676760a46ca8f5678522165749f77"

        self.assertIsNone(re.search(r"^\s*contents:\s*write\b", wf_text, re.MULTILINE))
        self.assertIsNone(re.search(r"^\s*pull-requests:\s*write\b", wf_text, re.MULTILINE))
        self.assertRegex(wf_text, r"actions/create-github-app-token@[0-9a-f]{40}\b")
        self.assertIn("vars.DATA_REFRESH_APP_ID", wf_text)
        self.assertIn("secrets.DATA_REFRESH_APP_PRIVATE_KEY", wf_text)
        self.assertIn("permission-contents: write", wf_text)
        self.assertIn("permission-pull-requests: write", wf_text)
        self.assertIn(pr_pin, wf_text)
        self.assertIn("token: ${{ steps.app-token.outputs.token }}", wf_text)
        self.assertLess(
            wf_text.index("actions/create-github-app-token@"),
            wf_text.index(pr_pin),
        )

    def test_data_refresh_workflow_has_pr_failure_annotation_and_artifact_fallback(self) -> None:
        wf_text = (WORKFLOWS_DIR / "data-refresh.yml").read_text(encoding="utf-8")
        pr_pin = "peter-evans/create-pull-request@e5b5aa8e18f676760a46ca8f5678522165749f77"
        upload_pin = "actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"

        self.assertIn("id: create-pr", wf_text)
        self.assertIn("::error", wf_text)
        self.assertIn("Allow GitHub Actions to create and approve pull requests", wf_text)
        self.assertIn("steps.create-pr.outcome == 'failure'", wf_text)
        self.assertIn(upload_pin, wf_text)
        self.assertIn("retention-days: 7", wf_text)
        self.assertIn("data/data_manifest.json", wf_text)
        self.assertLess(wf_text.index(pr_pin), wf_text.index(upload_pin))

    def test_deploy_pages_workflow_enforces_workflow_mode_guard_and_python_311(self) -> None:
        wf_text = (WORKFLOWS_DIR / "deploy-pages.yml").read_text(encoding="utf-8")

        # Top-level permissions remain read-only; build job grants pages: read.
        top_level_section = wf_text.split("jobs:", maxsplit=1)[0]
        self.assertIn("contents: read", top_level_section)
        self.assertNotIn("pages: write", top_level_section)
        self.assertNotIn("contents: write", wf_text)

        build_section = wf_text.split("  deploy:", maxsplit=1)[0]
        self.assertIn("pages: read", build_section)
        self.assertIn('python-version: "3.11"', build_section)
        self.assertNotIn('python-version: "3.12"', build_section)

        # Pre-deploy guard queries Pages build_type with GITHUB_TOKEN and fails fast
        # with remediation instructions before configuring or uploading Pages artifacts.
        self.assertIn("GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}", build_section)
        self.assertIn('gh api "repos/${GITHUB_REPOSITORY}/pages" --jq .build_type', build_section)
        self.assertIn(
            "gh api -X PUT repos/${GITHUB_REPOSITORY}/pages -f build_type=workflow",
            build_section,
        )
        self.assertLess(
            build_section.index('gh api "repos/${GITHUB_REPOSITORY}/pages" --jq .build_type'),
            build_section.index("actions/configure-pages@"),
        )


if __name__ == "__main__":
    unittest.main()
