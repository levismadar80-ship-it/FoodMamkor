#!/usr/bin/env python3
"""
Module:   scripts/code_map.py
Purpose:  Ask a map of the code who calls a function, where it is defined, or
          which tests run it, in fewer tokens than a text search. Graphify
          builds the map from the committed code (HEAD), with no AI and no key.
Touches:  ~/.cache/mehamakor-code-map (its own Python environment and one map
          per checkout, about 400 MB). The first question downloads the pinned
          packages of scripts/code-map-requirements.txt from PyPI.
Does NOT: write in the repo (a list made from the code and kept in git was a
          conflict in 543 commits, MEH-4440). Find a file by topic: that is
          scripts/code_index.py; the map's own search was no better at it.
          Install anything outside a cloud session. See uncommitted edits: it
          names the files that have them, and `callers` still searches those.
Related:  docs/CODE_INDEX.md · tests/test_code_map.py
History:  PR #8089, 27/12/2026 (Sapir: «ובוא נוסיף את grafify»).

Usage:
  python3 scripts/code_map.py callers retire_slug     # file:line + function; a text search adds what the map missed
  python3 scripts/code_map.py def|callees|tests NAME
  python3 scripts/code_map.py importers|outline FILE
  python3 scripts/code_map.py chain FROM TO
The first question in a new container, and the first after HEAD moved, builds
the map (1-2 minutes, no tokens): give that command a 5-minute timeout.
"""

from __future__ import annotations

import fcntl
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
# The tool gets these and nothing else, so no token of the session reaches it.
PASSED_ENV = ("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "CODE_MAP_CACHE")
NAMED_FILES = 5


def cache_dir() -> Path:
    return Path(
        os.environ.get("CODE_MAP_CACHE")
        or Path.home() / ".cache" / "mehamakor-code-map"
    )


def tool_env() -> dict[str, str]:
    env = {k: os.environ[k] for k in PASSED_ENV if k in os.environ}
    return {**env, "GRAPHIFY_BACKEND": "none", "GRAPHIFY_QUERY_LOG_DISABLE": "1"}


def git(*args: str) -> str:
    done = subprocess.run(
        ["git", "-C", str(REPO), *args], capture_output=True, text=True, check=True
    )
    return done.stdout.rstrip("\n")


def install(home: Path) -> None:
    print(
        "code_map: installing the pinned Graphify (once per container)", file=sys.stderr
    )
    shutil.rmtree(home, ignore_errors=True)
    pip = [
        str(home / "bin" / "python"),
        "-m",
        "pip",
        "install",
        "--quiet",
        "--disable-pip-version-check",
    ]
    try:
        venv.create(home, with_pip=True)
        subprocess.run(
            [*pip, "--require-hashes", "--only-binary", ":all:", "-r", str(LOCK)],
            check=True,
        )
    except (subprocess.CalledProcessError, OSError) as error:
        sys.exit(f"code_map: the install failed, use rg. ({error})")
    (home / "ready").touch()


def build(tool: Path, out: Path) -> None:
    """Map a clean copy of HEAD, so an edit that is later undone never gets in."""
    print("code_map: building the map (1-2 minutes, no tokens)", file=sys.stderr)
    source = out / "source"
    shutil.rmtree(source, ignore_errors=True)
    source.mkdir(parents=True)
    archive = out / "head.tar"
    git("archive", "--output", str(archive), "HEAD")
    shutil.unpack_archive(archive, source, filter="data")
    command = [
        str(tool),
        "extract",
        str(source),
        "--code-only",
        "--no-cluster",
        "--out",
        str(out),
    ]
    done = subprocess.run(
        command, env=tool_env(), capture_output=True, text=True, check=False
    )
    shutil.rmtree(source)
    archive.unlink()
    if done.returncode:
        sys.exit(f"code_map: the build failed, use rg.\n{done.stderr[-800:]}")
    # Graphify reads source lines, and searches for what it missed, in the folder
    # this file names: the live checkout, not the copy.
    (out / "graphify-out" / ".graphify_root").write_text(str(REPO))


def ready_tool_and_map() -> tuple[Path, Path]:
    version = hashlib.sha256(LOCK.read_bytes()).hexdigest()[:12]
    home = cache_dir() / f"env-{version}"
    out = cache_dir() / f"map-{hashlib.sha256(str(REPO).encode()).hexdigest()[:12]}"
    tool, stamp = home / "bin" / "graphify", out / "built-from"
    if not (home / "ready").exists() and os.environ.get("CLAUDE_CODE_REMOTE") != "true":
        sys.exit(
            "code_map: installs itself only in a cloud session. Here, use rg or scripts/code_index.py."
        )
    out.mkdir(parents=True, exist_ok=True)
    # Two sessions asking at once: the second waits, then finds it all ready.
    with (cache_dir() / "lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if not (home / "ready").exists():
            install(home)
        head = f"{git('rev-parse', 'HEAD')} {version}"
        if not stamp.exists() or stamp.read_text() != head:
            stamp.unlink(missing_ok=True)
            build(tool, out)
            stamp.write_text(head)
    return tool, out / "graphify-out" / "graph.json"


def warn_about_edits() -> None:
    edited = [line[3:] for line in git("status", "--porcelain").splitlines()]
    if edited:
        more = (
            f" and {len(edited) - NAMED_FILES} more"
            if len(edited) > NAMED_FILES
            else ""
        )
        print(
            f"code_map: the map is of HEAD. Uncommitted edits are not in it, use rg for: "
            f"{', '.join(edited[:NAMED_FILES])}{more}",
            file=sys.stderr,
        )


def main(argv: list[str]) -> int:
    known = bool(argv) and len(argv) == COMMANDS.get(argv[0], -1) + 1
    if not known or any(a.startswith("-") for a in argv):
        print(__doc__.split("Usage:")[1].strip(), file=sys.stderr)
        return 2
    tool, graph = ready_tool_and_map()
    warn_about_edits()
    return subprocess.run(
        [str(tool), *argv, "--graph", str(graph)], cwd=REPO, env=tool_env(), check=False
    ).returncode


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
