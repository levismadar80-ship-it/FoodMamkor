#!/usr/bin/env python3
"""Monthly MCP check without a model (Sapir 16/12/2026, docs/ops/recurring-checks.md).

Compares the `mcp` version pinned in backend/uv.lock with the newest on PyPI.
Dependabot already proposes every release, so only a new MAJOR version is a
finding: it can change the low-level Server API that
backend/app/services/mcp_sdk.py uses.

Exit 0 = nothing to do, 1 = finding (printed), 2 = could not measure.
Run twice, same answer: it only reads.
"""
from __future__ import annotations

import json
import re
import sys
import urllib.request
from pathlib import Path

LOCK = Path(__file__).resolve().parents[2] / "backend" / "uv.lock"


def pinned_version(lock_text: str) -> str | None:
    m = re.search(r'^name = "mcp"\nversion = "([^"]+)"', lock_text, re.M)
    return m.group(1) if m else None


def major(version: str) -> int:
    return int(version.split(".")[0])


def main() -> int:
    pinned = pinned_version(LOCK.read_text(encoding="utf-8"))
    if not pinned:
        print("MCP: could not find mcp in backend/uv.lock")
        return 2
    try:
        with urllib.request.urlopen("https://pypi.org/pypi/mcp/json", timeout=30) as r:
            latest = json.load(r)["info"]["version"]
    except Exception as exc:  # network or JSON shape: say so, never report "nothing"
        print(f"MCP: could not read PyPI ({exc})")
        return 2
    if major(latest) > major(pinned):
        print(f"MCP: new major SDK {latest} (pinned {pinned}). Read the release notes "
              "against backend/app/services/mcp_sdk.py: "
              "https://github.com/modelcontextprotocol/python-sdk/releases")
        return 1
    print(f"MCP: SDK {pinned} / latest {latest}: nothing to do")
    return 0


if __name__ == "__main__":
    sys.exit(main())
