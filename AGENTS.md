# Agent & Contributor Verification Guide

Before committing or opening a pull request, run the exact verification checks executed by `.github/workflows/ci.yml` from the repository root:

```bash
python3 scripts/validate_data.py
python3 verify_map.py
node --check app.js
```

## Notes

- **No Python dependency installation required**: Both `scripts/validate_data.py` and `verify_map.py` use only the Python standard library, so no `pip install` or virtual environment setup is needed.
- **What each check verifies**:
  - `python3 scripts/validate_data.py` — validates `data/facilities.json` and `data/data_manifest.json` JSON syntax, required fields, US coordinate bounds, numeric ranges, and aggregate tier/jurisdiction counts.
  - `python3 verify_map.py` — verifies `index.html` raw and gzip byte budgets, `preferCanvas: true` in `app.js`, facility dataset counts, absence of eager jQuery calls, and lazy `bindPopup`/`bindTooltip` callbacks with `escapeHtml`.
  - `node --check app.js` — verifies JavaScript syntax in `app.js` using Node.js without executing browser code.
- **Exit codes**: Every command must exit with status `0` before pushing changes.
