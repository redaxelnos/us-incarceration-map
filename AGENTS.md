# Agent & Contributor Verification Guide

Before committing or opening a pull request, run the exact verification checks executed by `.github/workflows/ci.yml` from the repository root.

## Dependency Management

- `pyproject.toml` is the source of truth for direct dev dependencies under `[project.optional-dependencies].dev` (`requires-python = ">=3.11"`).
- `requirements-dev.txt` is an exact-pinned (`==`) lockfile compiled for Linux Python 3.11 (`x86_64-unknown-linux-gnu`) and must use LF line endings. Do not hand-edit `requirements-dev.txt`.

### Regenerating `requirements-dev.txt`

After adding, removing, or modifying a dev dependency in `pyproject.toml`, regenerate `requirements-dev.txt` with:

```bash
uv pip compile pyproject.toml --extra dev --python-version 3.11 --python-platform x86_64-unknown-linux-gnu -o requirements-dev.txt
```

To intentionally upgrade pinned package versions:

```bash
uv pip compile pyproject.toml --extra dev --upgrade --python-version 3.11 --python-platform x86_64-unknown-linux-gnu -o requirements-dev.txt
```

### Verifying the Lockfile Locally

```bash
uv pip compile pyproject.toml --extra dev --python-version 3.11 --python-platform x86_64-unknown-linux-gnu -o requirements-dev.txt && git diff --exit-code requirements-dev.txt
```

## Local Verification Commands

### 1. Lint and Format Check (Ruff)

CI pins `ruff==0.17.6` (matching `.pre-commit-config.yaml`). Run:

```bash
ruff check .
ruff format --check .
```

### 2. Pre-commit Hooks

Run all configured pre-commit checks (whitespace, EOF, YAML, JSON, merge conflicts, Ruff lint, and Ruff format):

```bash
pre-commit run --all-files
```

### 3. Dataset and Map Verification Scripts

Validate `data/facilities.json` and `data/data_manifest.json` integrity, and verify `index.html` and `app.js` payload budgets and rendering invariants:

```bash
python3 scripts/validate_data.py
python3 verify_map.py
node --check app.js
python3 -m unittest discover -s tests -p "test_workflow_security.py" -v
```

### 4. Playwright Browser and Unit Tests

CI runs the Playwright Chromium browser tests and Python unit tests in a parallel `browser-tests` job using the pinned dependencies in `requirements-dev.txt` (`playwright==1.65.2`). To run the full test suite locally:

```bash
python3 -m pip install -r requirements-dev.txt
python3 -m playwright install --with-deps chromium
python3 -m unittest discover -s tests -p "test_*.py" -v
```

## Notes

- **Python dependencies**: Both `scripts/validate_data.py` and `verify_map.py` use only the Python standard library. CI and local dev checks install pinned dependencies from `requirements-dev.txt`: `ruff==0.17.6` for lint/format checks and `playwright==1.65.2` for the Chromium browser tests (`tests/test_url_state.py` and `tests/test_a11y_primitives.py`).
- **What each check verifies**:
  - `ruff check .` — enforces the Python lint rules configured in `pyproject.toml`.
  - `ruff format --check .` — verifies Python formatting matches `pyproject.toml` without modifying files.
  - `python3 scripts/validate_data.py` — validates `data/facilities.json` and `data/data_manifest.json` JSON syntax, required fields, US coordinate bounds, numeric ranges, and aggregate tier/jurisdiction counts.
  - `python3 verify_map.py` — verifies `index.html` raw and gzip byte budgets, `preferCanvas: true` in `app.js`, facility dataset counts, absence of eager jQuery calls, and lazy `bindPopup`/`bindTooltip` callbacks with `escapeHtml`.
  - `node --check app.js` — verifies JavaScript syntax in `app.js` using Node.js without executing browser code.
  - `python3 -m unittest discover -s tests -p "test_workflow_security.py" -v` — verifies commit-SHA pinning and bounded job-level `timeout-minutes` across all `.github/workflows/` files.
  - `python3 -m unittest discover -s tests -p "test_*.py" -v` — executes the Playwright Chromium browser tests (`tests/test_url_state.py` for shareable URL filter/viewport persistence and `tests/test_a11y_primitives.py` for virtualization/focus/accessibility invariants) along with the Python unit and workflow security tests (`tests/test_workflow_security.py` and `tests/test_rebuild_facilities.py`).
- **Exit codes**: Every command must exit with status `0` before pushing changes.

## Additional Local Code Quality Checks

Auto-format Python scripts with Ruff locally:

```bash
ruff format .
```

## Standards

- Ruff configuration is defined in `pyproject.toml` (pinned to `ruff==0.17.6` in `.pre-commit-config.yaml` and `.github/workflows/ci.yml`).
- Do not disable lint rules, add `# noqa` suppressions for fixable issues, or mask failures with `--exit-zero`.

## Release & GitHub Pages Deployment

- GitHub Pages deploys through `.github/workflows/deploy-pages.yml` using GitHub Actions (`build_type: "workflow"`).
- Only the validated, checksummed, and provenance-attested static assets staged in `_site/` (`index.html`, `styles.css`, `app.js`, `data/`, and `.nojekyll`) are published; `AGENTS.md` (along with `verify_map.py` and `scripts/`) stays excluded from `_site/`.
- A pre-deploy guard in `.github/workflows/deploy-pages.yml` queries the GitHub Pages API before staging or uploading artifacts and fails fast if `build_type` is not `"workflow"` (or if the API check fails).
- Verify the active GitHub Pages build type with the read-only command:

```bash
gh api repos/redaxelnos/us-incarceration-map/pages --jq .build_type
```

- If GitHub Pages is still set to `"legacy"` (or is ever reverted), switch it to `"workflow"` mode with repository admin permissions:

```bash
gh api -X PUT repos/redaxelnos/us-incarceration-map/pages -f build_type=workflow
```

## Automated Data-Refresh Pull Requests

- `.github/workflows/data-refresh.yml` opens or updates pull requests on branch `automated/data-refresh` for `data/data_manifest.json` provenance updates.
- **Permissions**: The workflow keeps `GITHUB_TOKEN` read-only (`permissions: contents: read`) and mints a short-lived GitHub App token via `actions/create-github-app-token` using `vars.DATA_REFRESH_APP_ID` and `secrets.DATA_REFRESH_APP_PRIVATE_KEY` (`contents: write`, `pull-requests: write`). If running on a fork or falling back to `GITHUB_TOKEN`, enable **Settings -> Actions -> General -> Workflow permissions -> Allow GitHub Actions to create and approve pull requests** in GitHub repository settings; otherwise PR creation fails with `GitHub Actions is not permitted to create or approve pull requests`.
- **Failure fallback**: If token generation or PR creation fails, the workflow emits an actionable `::error::` annotation and uploads `data/data_manifest.json` as a 7-day fallback artifact (`us-incarceration-map-data-refresh-fallback`) while still failing the run.
- **Manual `workflow_dispatch` verification**:

```bash
gh workflow run data-refresh.yml --ref main
```

- **CI trigger note**: Pull requests created with the default `GITHUB_TOKEN` do not automatically trigger `.github/workflows/ci.yml`. If a refresh PR is opened with `GITHUB_TOKEN`, close and reopen the PR or push a follow-up/empty commit to run `ci.yml` before merging (PRs opened with the configured GitHub App token trigger `ci.yml` automatically).

## Automated Repository Metadata Sync

- `.github/workflows/sync-metadata.yml` installs the commit-SHA-pinned `portfolio-docs-tooling` package, validates `README.md` and `portfolio-metadata.json`, and syncs repository `description`, `homepage_url`, and `topics` to GitHub on pushes to `main` touching `portfolio-metadata.json` or `.github/workflows/sync-metadata.yml`, as well as on manual `workflow_dispatch`.
- **Permissions and credentials**: The workflow keeps `GITHUB_TOKEN` read-only (`permissions: contents: read` at both workflow and job levels) and mints a short-lived GitHub App token via `actions/create-github-app-token` requesting only `permission-administration: write`. Configure either dedicated App credentials (`vars.METADATA_SYNC_APP_ID` and `secrets.METADATA_SYNC_APP_PRIVATE_KEY`) or the shared portfolio App credentials (`vars.DATA_REFRESH_APP_ID` and `secrets.DATA_REFRESH_APP_PRIVATE_KEY`) with `Administration: write` enabled on the repository installation (optional fallback: `secrets.METADATA_SYNC_TOKEN`).
- **Dry-run fallback vs. manual runs**: On `push` to `main` when App credentials (and fallback secret) are not configured, the workflow skips token minting, emits a `::warning::` annotation, and runs `sync-github-metadata --dry-run --repo "${{ github.repository }}"` so validation passes without mutating GitHub. On `workflow_dispatch` without credentials, the workflow fails with exit code `1` and an actionable `::error::` annotation.
- **Local verification**:

```bash
pip install --no-deps "portfolio-docs-tooling @ git+https://github.com/redaxelnos/econ_dev.git@5ffd4ba7db71780454aa37b6edfe82a3ff31f03e#subdirectory=packages/portfolio-docs-tooling"
validate-readme-and-metadata
sync-github-metadata --dry-run
```
