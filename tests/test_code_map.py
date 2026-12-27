"""
Module:   test_code_map
Purpose:  Runs the real scripts/code_map.py with a stand-in for Graphify: the map
          is built once per commit, no key or AI backend reaches the tool, and
          nothing installs itself outside a cloud session.
Touches:  a tmp CODE_MAP_CACHE only; no network.
Related:  scripts/code_map.py · scripts/code-map-requirements.txt
"""

from __future__ import annotations

import hashlib
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "scripts" / "code_map.py"
LOCK = REPO / "scripts" / "code-map-requirements.txt"
FAKE = """#!/bin/sh
echo "$1 backend=$GRAPHIFY_BACKEND log_off=$GRAPHIFY_QUERY_LOG_DISABLE key=$OPENAI_API_KEY" >> "$CODE_MAP_CACHE/calls"
if [ "$1" = extract ]; then
  while [ "$1" != --out ]; do shift; done
  mkdir -p "$2/graphify-out" && echo "{}" > "$2/graphify-out/graph.json"
fi
"""


def _run(cache: Path, *args: str, **env: str) -> subprocess.CompletedProcess:
    base = {k: v for k, v in os.environ.items() if k != "CLAUDE_CODE_REMOTE"}
    return subprocess.run(
        [sys.executable, str(SCRIPT), *args],
        env={**base, "CODE_MAP_CACHE": str(cache), **env},
        capture_output=True,
        text=True,
        check=False,
    )


@pytest.fixture
def cache(tmp_path: Path) -> Path:
    home = tmp_path / f"env-{hashlib.sha256(LOCK.read_bytes()).hexdigest()[:12]}"
    (home / "bin").mkdir(parents=True)
    (home / "bin" / "graphify").write_text(FAKE)
    (home / "bin" / "graphify").chmod(0o755)
    (home / "ready").touch()
    return tmp_path


def test_the_map_is_built_once_and_the_tool_gets_no_key(cache: Path):
    for _ in range(2):
        assert (
            _run(cache, "callers", "retire_slug", OPENAI_API_KEY="sk-x").returncode == 0
        )
    calls = (cache / "calls").read_text().splitlines()
    assert [c.split()[0] for c in calls] == ["extract", "callers", "callers"]
    assert all(c.endswith("backend=none log_off=1 key=") for c in calls)


def test_a_map_of_another_commit_is_built_again(cache: Path):
    _run(cache, "def", "x")
    stamp = next(cache.glob("map-*/built-from"))
    stamp.write_text("an older commit")
    _run(cache, "def", "x")
    assert (cache / "calls").read_text().count("extract") == 2


def test_nothing_installs_outside_a_cloud_session(tmp_path: Path):
    done = _run(tmp_path, "def", "x")
    assert done.returncode == 1
    assert "only in a cloud session" in done.stderr
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize(
    "args", [(), ("query", "x"), ("def",), ("def", "--graph=/etc/x")]
)
def test_other_commands_and_options_are_refused(cache: Path, args: tuple[str, ...]):
    assert _run(cache, *args).returncode == 2
    assert not (cache / "calls").exists()


def test_every_package_is_pinned_with_a_hash():
    blocks = re.split(r"\n(?=[a-z])", LOCK.read_text())[1:]
    assert any(b.startswith("graphifyy==") for b in blocks)
    assert all(
        re.match(r"[\w.-]+==[\w.]+", b) and "--hash=sha256:" in b for b in blocks
    )
