#!/usr/bin/env python3
"""
Module:   scripts/code_map.py
Purpose:  Ask a map of the code who calls a function, where it is defined, or
          which tests run it, in fewer tokens than a text search. Graphify
          builds the map from the code alone, with no AI and no key.
Touches:  ~/.cache/mehamakor-code-map (its own Python environment and one map
          per checkout, about 400 MB). The first question downloads the pinned
          packages of scripts/code-map-requirements.txt from PyPI.
Does NOT: write in the repo (a list made from the code and kept in git was a
          conflict in 543 commits, MEH-4440). Find a file by topic: that is
          scripts/code_index.py; the map's own search was no better at it (27/12). Install anything outside a cloud session.
Related:  docs/CODE_INDEX.md · tests/test_code_map.py
History:  PR «code map», 27/12/2026 (Sapir: «ובוא נוסיף את grafify»).

Usage:
  python3 scripts/code_map.py callers retire_slug     # file:line + function; a text search adds what the map missed
  python3 scripts/code_map.py def|callees|tests NAME
  python3 scripts/code_map.py importers|outline FILE
  python3 scripts/code_map.py chain FROM TO
The first question in a new container, and the first after HEAD moved, builds
the map (1-2 minutes, no tokens): give that command a 5-minute timeout.
"""

from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import sys
import venv
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
LOCK = REPO / "scripts" / "code-map-requirements.txt"
COMMANDS = {
    "def": 1,
    "callers": 1,
    "callees": 1,
    "tests": 1,
    "importers": 1,
    "outline": 1,
    "chain": 2,
}


def cache_dir() -> Path:
    return Path(
        os.environ.get("CODE_MAP_CACHE")
        or Path.home() / ".cache" / "mehamakor-code-map"
    )


def tool_env() -> dict[str, str]:
    """No AI backend, no question log, and no key the tool could pick up."""
    env = {
        k: v
        for k, v in os.environ.items()
        if not k.endswith(("_API_KEY", "_AUTH_TOKEN"))
    }
    return {**env, "GRAPHIFY_BACKEND": "none", "GRAPHIFY_QUERY_LOG_DISABLE": "1"}


def git(*args: str) -> str:
    return subprocess.run(
        ["git", "-C", str(REPO), *args], capture_output=True, text=True, check=True
    ).stdout.strip()


def installed_tool() -> Path:
    """The graphify command of the pinned version; installs it once per lock file."""
    home = cache_dir() / f"env-{hashlib.sha256(LOCK.read_bytes()).hexdigest()[:12]}"
    tool = home / "bin" / "graphify"
    if (home / "ready").exists():
        return tool
    if os.environ.get("CLAUDE_CODE_REMOTE") != "true":
        sys.exit(
            "code_map: installs itself only in a cloud session. Here, use rg or scripts/code_index.py."
        )
    print(
        "code_map: installing the pinned Graphify (once per container)", file=sys.stderr
    )
    shutil.rmtree(home, ignore_errors=True)
    venv.create(home, with_pip=True)
    pip = [
        str(home / "bin" / "python"),
        "-m",
        "pip",
        "install",
        "--quiet",
        "--disable-pip-version-check",
    ]
    subprocess.run(
        [*pip, "--require-hashes", "--only-binary", ":all:", "-r", str(LOCK)],
        check=True,
    )
    (home / "ready").touch()
    return tool


def current_map(tool: Path) -> Path:
    """graph.json built from HEAD; says which files changed since."""
    out = cache_dir() / f"map-{hashlib.sha256(str(REPO).encode()).hexdigest()[:12]}"
    graph, stamp = out / "graphify-out" / "graph.json", out / "built-from"
    head = f"{git('rev-parse', 'HEAD')} {tool.parent.parent.name}"
    if not graph.exists() or not stamp.exists() or stamp.read_text() != head:
        print("code_map: building the map (1-2 minutes, no tokens)", file=sys.stderr)
        out.mkdir(parents=True, exist_ok=True)
        stamp.unlink(missing_ok=True)
        build = [
            str(tool),
            "extract",
            str(REPO),
            "--code-only",
            "--no-cluster",
            "--out",
            str(out),
        ]
        done = subprocess.run(
            build, env=tool_env(), capture_output=True, text=True, check=False
        )
        if done.returncode or not graph.exists():
            sys.exit(f"code_map: the build failed, use rg.\n{done.stderr[-800:]}")
        stamp.write_text(head)
    changed = git("status", "--porcelain").splitlines()
    if changed:
        names = ", ".join(line.split()[-1] for line in changed[:5])
        print(
            f"code_map: {len(changed)} uncommitted files, lines may have moved in: {names}",
            file=sys.stderr,
        )
    return graph


def main(argv: list[str]) -> int:
    if not argv or argv[0] not in COMMANDS or len(argv) != COMMANDS[argv[0]] + 1:
        print(__doc__.split("Usage:")[1].strip(), file=sys.stderr)
        return 2
    if any(a.startswith("-") for a in argv):
        print("code_map: takes names and files only", file=sys.stderr)
        return 2
    tool = installed_tool()
    graph = current_map(tool)
    return subprocess.run(
        [str(tool), *argv, "--graph", str(graph)], cwd=REPO, env=tool_env(), check=False
    ).returncode


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
