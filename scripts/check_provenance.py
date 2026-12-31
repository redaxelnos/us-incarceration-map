#!/usr/bin/env python3
"""Audit upstream BJS/PREA catalog reachability and dataset integrity.

This script is strictly read-only with respect to data/facilities.json.
It verifies the dataset SHA-256 against data/data_manifest.json, checks each
upstream catalog URL, and updates last_verified in data/data_manifest.json
only when all upstream checks succeed and the date changes.
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_FACILITIES = ROOT / "data" / "facilities.json"
DEFAULT_MANIFEST = ROOT / "data" / "data_manifest.json"
USER_AGENT = "us-incarceration-map-provenance-check/1.0 (+https://github.com/redaxelnos/us-incarceration-map)"
DEFAULT_TIMEOUT_SECONDS = 20
DEFAULT_RETRIES = 2
RETRY_BACKOFF_SECONDS = 2.0


def _compute_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _check_url(
    url: str,
    *,
    timeout: int = DEFAULT_TIMEOUT_SECONDS,
    retries: int = DEFAULT_RETRIES,
) -> dict[str, Any]:
    """Verify an upstream HTTPS catalog URL with retry handling for transient errors."""
    last_error: str = "Unknown error"

    for attempt in range(retries + 1):
        for method in ("HEAD", "GET"):
            req = urllib.request.Request(
                url,
                method=method,
                headers={"User-Agent": USER_AGENT},
            )
            try:
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    status = getattr(resp, "status", resp.getcode())
                    if 200 <= status < 300:
                        return {
                            "url": url,
                            "final_url": resp.geturl(),
                            "status": status,
                            "last_modified": resp.headers.get("Last-Modified"),
                            "etag": resp.headers.get("ETag"),
                        }
                    last_error = f"Unexpected HTTP status {status} from {url}"
                    break
            except urllib.error.HTTPError as exc:
                if method == "HEAD" and exc.code in (403, 405, 501):
                    # Some servers reject HEAD requests; fall back to GET immediately.
                    continue
                last_error = f"HTTP {exc.code} ({exc.reason}) fetching {url}"
                # Do not retry permanent 4xx errors (except 408/429).
                if 400 <= exc.code < 500 and exc.code not in (408, 429):
                    raise RuntimeError(last_error) from exc
                break
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                last_error = f"Network error fetching {url}: {exc}"
                break

        if attempt < retries:
            time.sleep(RETRY_BACKOFF_SECONDS * (attempt + 1))

    raise RuntimeError(last_error)


def run_provenance_check(
    *,
    manifest_path: Path = DEFAULT_MANIFEST,
    facilities_path: Path = DEFAULT_FACILITIES,
    check_only: bool = False,
    timeout: int = DEFAULT_TIMEOUT_SECONDS,
    retries: int = DEFAULT_RETRIES,
    today_iso: str | None = None,
) -> int:
    if not facilities_path.is_file():
        print(f"ERROR: Missing facilities dataset: {facilities_path}", file=sys.stderr)
        return 1
    if not manifest_path.is_file():
        print(f"ERROR: Missing data manifest: {manifest_path}", file=sys.stderr)
        return 1

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"ERROR: Failed to parse {manifest_path}: {exc}", file=sys.stderr)
        return 1

    if not isinstance(manifest, dict):
        print(f"ERROR: {manifest_path} must contain a JSON object.", file=sys.stderr)
        return 1

    # Verify read-only dataset integrity before any upstream network calls.
    actual_sha256 = _compute_sha256(facilities_path)
    declared_sha256 = manifest.get("dataset_sha256")
    if actual_sha256 != declared_sha256:
        print(
            "ERROR: Dataset SHA-256 mismatch for data/facilities.json "
            f"(expected {declared_sha256!r}, got {actual_sha256!r}). "
            "Refusing to mutate manifest automatically.",
            file=sys.stderr,
        )
        return 1

    sources = manifest.get("sources")
    if not isinstance(sources, list) or not sources:
        print("ERROR: Manifest 'sources' must be a non-empty list.", file=sys.stderr)
        return 1

    failures: list[str] = []
    results: list[tuple[str, dict[str, Any]]] = []

    for idx, src in enumerate(sources):
        if not isinstance(src, dict):
            failures.append(f"sources[{idx}] is not a JSON object.")
            continue
        short_name = str(src.get("short_name", f"sources[{idx}]")).strip()
        url = str(src.get("url", "")).strip()
        if not url.startswith("https://"):
            failures.append(f"{short_name}: invalid or missing HTTPS url ({url!r}).")
            continue
        try:
            info = _check_url(url, timeout=timeout, retries=retries)
            results.append((short_name, info))
        except RuntimeError as exc:
            failures.append(f"{short_name}: {exc}")

    if failures:
        print(
            f"Provenance check FAILED with {len(failures)} error(s); "
            "data/data_manifest.json was left unchanged:",
            file=sys.stderr,
        )
        for err in failures:
            print(f"  - {err}", file=sys.stderr)
        return 1

    for short_name, info in results:
        last_mod = info.get("last_modified") or "unspecified"
        print(
            f"OK: {short_name} -> HTTP {info['status']} "
            f"({info['final_url']}, Last-Modified: {last_mod})"
        )

    verified_date = today_iso or datetime.datetime.now(datetime.UTC).date().isoformat()
    previous_date = manifest.get("last_verified")

    if check_only:
        print(
            f"Provenance check PASSED (check-only mode; last_verified={previous_date}, "
            f"dataset_sha256={actual_sha256[:12]}...)."
        )
        return 0

    if previous_date != verified_date:
        manifest["last_verified"] = verified_date
        serialized = json.dumps(manifest, indent=2) + "\n"
        manifest_path.write_text(serialized, encoding="utf-8")
        print(
            f"Updated {manifest_path.name}: last_verified {previous_date!r} -> {verified_date!r}."
        )
    else:
        print(f"No changes needed: {manifest_path.name} already verified on {verified_date}.")

    return 0


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Audit upstream BJS/PREA catalog reachability and dataset integrity."
    )
    parser.add_argument(
        "--manifest",
        type=Path,
        default=DEFAULT_MANIFEST,
        help="Path to data_manifest.json (default: data/data_manifest.json)",
    )
    parser.add_argument(
        "--facilities",
        type=Path,
        default=DEFAULT_FACILITIES,
        help="Path to facilities.json (default: data/facilities.json)",
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="Verify upstream URLs and checksum without modifying data_manifest.json.",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=DEFAULT_TIMEOUT_SECONDS,
        help=f"Per-request timeout in seconds (default: {DEFAULT_TIMEOUT_SECONDS}).",
    )
    parser.add_argument(
        "--retries",
        type=int,
        default=DEFAULT_RETRIES,
        help=f"Retry count on transient errors (default: {DEFAULT_RETRIES}).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)
    return run_provenance_check(
        manifest_path=args.manifest,
        facilities_path=args.facilities,
        check_only=args.check_only,
        timeout=args.timeout,
        retries=args.retries,
    )


if __name__ == "__main__":
    raise SystemExit(main())
