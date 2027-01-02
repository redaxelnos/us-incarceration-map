# US Incarceration Map — Spatial & Statistical Facility Analytics

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![Leaflet](https://img.shields.io/badge/Leaflet-1.9.4-199900.svg)
![Python](https://img.shields.io/badge/Python-3.11%2B%20Tooling-blue.svg)

**Author:** Alexander Morrison, MPP

## Overview

An interactive **Leaflet (Canvas) + Vanilla JavaScript** spatial and statistical analytics web application mapping **498 U.S. correctional facilities** (477 State, 16 County, and 5 Federal) compiled from Bureau of Justice Statistics (BJS) Census of State and Federal Adult Correctional Facilities (CSFCF) and Prison Rape Elimination Act (PREA) / Survey of Sexual Victimization (SSV) records.

### Key Capabilities

- **Canvas-Accelerated Spatial Explorer:** Renders all 498 geocoded facilities with `preferCanvas: true` and lazy-bound popups/tooltips for fast startup and responsive pan/zoom across High Stress (`168`), Standard (`191`), and Metrics Unavailable / unmatched (`139`) tiers.
- **Live Client-Side Multivariate Regression & Residual Mapping:** Computes exact OLS with **HC3 heteroskedasticity-robust standard errors** and Student-*t* *p*-values live in the browser on every active filter slice (national verified baseline `n = 359`; linear R² = `0.171`, `ln(1 + Rate)` R² = `0.226`), with outcome/SE toggles, a **Model Residual (`Actual - Pred`)** map coloring mode, live residual tiles in popups, and residual columns in CSV exports.
- **Virtualized Facility Directory & Filtering:** Supports real-time search, jurisdiction and risk-tier filtering, and incremental checkbox synchronization inside a virtualized facility drawer without DOM bloat.
- **Shareable URL State:** Persists active filters and map viewport coordinates in URL query parameters so analysts can share exact views.
- **Data Quality & Duplicate-Metrics Transparency:** Explicitly distinguishes `359` facilities with verified unique 8-metric profiles from `139` unmatched facilities whose unverified legacy duplicate metrics have been cleared to `null`.
- **Accessibility & Static-Site Security:** Includes skip links, keyboard map-panning controls, WCAG-aligned markup, strict Content-Security-Policy headers, Subresource Integrity (SRI) on CDN assets, and SHA-256 checksums + build provenance attestations on GitHub Pages deployment.

## Live Demo

> **Status:** `live` (see [`portfolio-metadata.json`](portfolio-metadata.json)). Explore the live application on [GitHub Pages](https://redaxelnos.github.io/us-incarceration-map/), deployed automatically via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml).
>
> Repository metadata (`description`, `topics`, and `homepage_url`) is synced automatically to GitHub on pushes to `main` touching [`portfolio-metadata.json`](portfolio-metadata.json), [`.github/workflows/sync-metadata.yml`](.github/workflows/sync-metadata.yml), or [`scripts/sync_github_metadata.py`](scripts/sync_github_metadata.py) using a short-lived GitHub App token (`vars.METADATA_SYNC_APP_ID` / `secrets.METADATA_SYNC_APP_PRIVATE_KEY` or `vars.DATA_REFRESH_APP_ID` / `secrets.DATA_REFRESH_APP_PRIVATE_KEY` with `Administration: write`, optional fallback `secrets.METADATA_SYNC_TOKEN`, or `--dry-run` with a warning annotation on `push` if credentials are not configured), and can also be triggered manually via `workflow_dispatch` or verified locally with `python scripts/sync_github_metadata.py --dry-run` (or `--check-homepage`).

## Repository Contents

| Path | Description |
| :--- | :--- |
| [`index.html`](index.html) | Static HTML entrypoint, CSP/SRI declarations, accessible navigation shell, and analytical narrative drawer. |
| [`app.js`](app.js) | Leaflet Canvas map controller, virtualized facility directory, filter engine, and URL state synchronization. |
| [`styles.css`](styles.css) | Application layout, responsive drawer styles, and accessible dark-theme styling. |
| [`data/facilities.json`](data/facilities.json) | Geocoded dataset of 498 U.S. correctional facilities with population, occupancy, staffing, custody, and PREA fields. |
| [`data/data_manifest.json`](data/data_manifest.json) | Machine-readable dataset provenance, SHA-256 checksum, vintage notes, collision summary, and deterministic HC3 regression baseline (`n = 359`). |
| [`verify_map.py`](verify_map.py) | Zero-dependency verifier checking HTML structure, raw/gzip payload budgets, Canvas rendering, and lazy popup/tooltip invariants. |
| [`scripts/validate_data.py`](scripts/validate_data.py) | Validator checking `data/facilities.json` and `data/data_manifest.json` schema, US coordinate bounds, and aggregate counts. |
| [`scripts/check_provenance.py`](scripts/check_provenance.py) | Upstream BJS/PREA catalog reachability and dataset checksum audit script. |
| [`scripts/fetch_prea_updates.py`](scripts/fetch_prea_updates.py) | Zero-dependency official PREA/SSV catalog auditor and strict zero-imputation table normalizer for `rebuild_facilities.py`. |
| [`scripts/verify_virtualization.py`](scripts/verify_virtualization.py) | Playwright end-to-end regression script verifying virtualized list DOM budgets and checkbox sync. |
| [`portfolio-metadata.json`](portfolio-metadata.json) | Standardized GitHub repository metadata manifest (`description`, `topics`, `homepage_url`, `entrypoint`, `live_demo_status`). |
| [`scripts/validate_readme_and_metadata.py`](scripts/validate_readme_and_metadata.py) | Zero-dependency CI validator checking README structure and `portfolio-metadata.json`. |
| [`scripts/sync_github_metadata.py`](scripts/sync_github_metadata.py) | Script syncing `portfolio-metadata.json` to GitHub repository settings (automated via `sync-metadata.yml` or invoked manually). |
| [`pyproject.toml`](pyproject.toml) | Project metadata, Ruff lint/format configuration, and pinned development dependencies (`ruff`, `playwright`). |
| [`requirements-dev.txt`](requirements-dev.txt) | Exact-pinned Python 3.11 development and testing dependencies compiled from `pyproject.toml`. |
| [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | CI workflow installing pinned dev dependencies and running Ruff, data/map validators, `node --check app.js`, and workflow SHA-pinning tests. |
| [`.github/workflows/docs-check.yml`](.github/workflows/docs-check.yml) | Read-only GitHub Actions workflow validating `README.md` and `portfolio-metadata.json`. |
| [`.github/workflows/sync-metadata.yml`](.github/workflows/sync-metadata.yml) | Automated GitHub Actions workflow syncing `portfolio-metadata.json` on pushes to `main` touching metadata or sync files (falling back to `--dry-run` with a warning if App credentials are absent) and manual `workflow_dispatch` using a short-lived GitHub App token (`Administration: write`). |
| [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) | Validated, checksummed, and provenance-attested GitHub Pages deployment workflow. |
| [`.github/workflows/data-refresh.yml`](.github/workflows/data-refresh.yml) | Weekly scheduled provenance audit & `--manifest-only` HC3 baseline sync, plus manual `workflow_dispatch` upstream rebuild support. |
| [`tests/`](tests/) | Automated accessibility, URL state (Playwright), workflow security, and metadata tests. |
| [`LICENSE`](LICENSE) | MIT License. |

## Local Setup & Running

### Run the Static Web App Locally

No build step or Python runtime dependencies are required to view the map:

```bash
git clone https://github.com/redaxelnos/us-incarceration-map.git
cd us-incarceration-map
python3 -m http.server 8000
```

Then open `http://127.0.0.1:8000/index.html` in your browser.

### Install Pinned Development Dependencies & Run Checks

1. Create a virtual environment and install pinned development dependencies (`ruff` and `playwright`):
   ```bash
   python3.11 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements-dev.txt
   ```

2. Run linting, formatting, data/map integrity, JavaScript syntax, and documentation/metadata checks:
   ```bash
   ruff check .
   ruff format --check .
   python3 scripts/validate_data.py
   python3 verify_map.py
   node --check app.js
   python3 scripts/validate_readme_and_metadata.py
   python3 -m unittest discover -s tests -p "test_workflow_security.py" -v
   ```

3. Run Playwright browser tests (install Chromium once via `playwright install chromium` if not already present):
   ```bash
   python3 -m unittest discover -s tests -p "test_url_state.py" -v
   python3 scripts/verify_virtualization.py
   ```

## Data Sources & Provenance

| Dataset | Source | Vintage & Scope |
| :--- | :--- | :--- |
| Facility Covariates (`population`, `occupancy`, `staff_ratio`, `psychiatric_unit`, `active_programs`, `max_custody`) | [Bureau of Justice Statistics (BJS) CSFCF](https://bjs.ojp.gov/data-collection/census-state-and-federal-adult-correctional-facilities-ccf-formerly-csfacf) | 2019 BJS CSFCF Statistical Tables (published 2021) |
| Sexual Victimization & Risk Tier (`prea_incidents`, `risk_tier`) | [BJS Survey of Sexual Victimization (SSV) / PREA Audits](https://bjs.ojp.gov/data-collection/survey-sexual-victimization-ssv) | 2019–2020 facility records |
| Checksum & Audit Manifest | Generated & verified read-only | [`data/data_manifest.json`](data/data_manifest.json) (`498` mapped facilities; `168` High Stress, `191` Standard, `139` unmatched records with null metrics) |

### Automated Provenance Verification

- **Weekly Audit & Upstream Refresh:** [`.github/workflows/data-refresh.yml`](.github/workflows/data-refresh.yml) runs every Monday at `06:00 UTC` (and via `workflow_dispatch`) to sync the deterministic HC3 regression baseline (`scripts/rebuild_facilities.py --manifest-only`), verify upstream BJS/PREA catalog reachability, and audit the SHA-256 checksum of [`data/facilities.json`](data/facilities.json) without mutating facility records. Manual `workflow_dispatch` runs with `rebuild_upstream=true` rebuild both `data/facilities.json` and `data/data_manifest.json` from upstream `--csfcf` and `--prea` tables (or an official HTTPS `prea_source_url` normalized via `scripts/fetch_prea_updates.py`) into a review PR.

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.
