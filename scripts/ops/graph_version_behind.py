"""
Module:   graph_version_behind
Purpose:  Say months ahead that a Meta Graph API version we pin is near its
          end. Meta's own Python SDK carries the version in its release number
          (27.0.2 = Graph v27.0), so PyPI tells the newest one with no key.
Touches:  pypi.org (one public read). Prints to stdout.
Does NOT: upgrade anything, read the value set in Railway (docs/ACCESS.md §9
          holds that row), or fail CI: the weekly job of recurring-checks.yml
          runs it. Exit 2 when it could not check.
Related:  scripts/checks/expiry-register-check.sh (the dates we know),
          backend/app/services/credential_probes.py (tells when Meta moved us).
History:  MEH-4467 (creation, 30/12/2026: v21.0 was found by chance, 3 weeks
          before its end; 01/01/2027: one pin, whatsapp.GRAPH_VERSION).
"""

from __future__ import annotations

import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# MEH-4467 (01/01/2027): one pin for every Meta call. It used to read the
# default in config.py, which Railway's WHATSAPP_API_VERSION overrode, so the
# check could not see the v21.0 that production really asked.
PINS = {
    "backend/app/services/whatsapp.py": r'^GRAPH_VERSION = "v(\d+)\.0"',
}
# v21.0 ends when v27.0 is the newest, six ahead. Four leaves some months.
WARN_BEHIND = 4
SDK_URL = "https://pypi.org/pypi/facebook-business/json"


def newest_major(payload: dict) -> int:
    return int(payload["info"]["version"].split(".")[0])


def lines(newest: int, root: Path = ROOT) -> list[str]:
    """One EXPIRY WARN line per pinned version that is WARN_BEHIND or more behind."""
    out = []
    for path, pattern in PINS.items():
        found = re.search(pattern, (root / path).read_text(encoding="utf-8"), re.MULTILINE)
        if not found:
            raise ValueError(f"no Graph version found in {path}")
        pinned = int(found.group(1))
        if newest - pinned >= WARN_BEHIND:
            out.append(
                f"EXPIRY WARN: Graph API v{pinned}.0 in {path}: "
                f"the newest is v{newest}.0, move before Meta retires it"
            )
    return out


def main() -> int:
    try:
        with urllib.request.urlopen(SDK_URL, timeout=20) as answer:  # noqa: S310 — fixed https address
            found = lines(newest_major(json.load(answer)))
    except Exception as exc:  # noqa: BLE001 — any failure means «not checked»
        print(f"graph_version_behind: could not check ({type(exc).__name__}: {exc})")
        return 2
    print("\n".join(found) or "graph_version_behind: every pinned version is recent")
    return 0


if __name__ == "__main__":
    sys.exit(main())
