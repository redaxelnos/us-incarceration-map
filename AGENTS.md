# Agent & Contributor Verification Guide

Before committing or opening a pull request, run the exact verification checks executed by `.github/workflows/ci.yml` from the repository root.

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
  - `python3 -m unittest discover -s tests -p "test_*.py" -v` — executes the Playwright Chromium browser tests (`tests/test_url_state.py` for shareable URL filter/viewport persistence and `tests/test_a11y_primitives.py` for virtualization/focus/accessibility invariants) along with the Python unit and workflow security tests (`tests/test_workflow_security.py`, `tests/test_docs_and_metadata.py`, and `tests/test_rebuild_facilities.py`).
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
