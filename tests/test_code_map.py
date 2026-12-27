"""
Module:   test_code_map
Purpose:  Runs the real scripts/code_map.py with a stand-in for Graphify: the map
          is built once per commit from a clean copy, no secret or AI backend
          reaches the tool, a failed build is not kept, and nothing installs itself outside a cloud session.
Touches:  a tmp HOME only; no network.
Related:  scripts/code_map.py · scripts/code-map-requirements.txt
"""

from __future__ import annotations

import hashlib
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "scripts" / "code_map.py"
LOCK = REPO / "scripts" / "code-map-requirements.txt"
FAKE = """#!/bin/sh
echo "$* backend=$GRAPHIFY_BACKEND log_off=$GRAPHIFY_QUERY_LOG_DISABLE secret=$GH_TOKEN$OPENAI_API_KEY" >> "$HOME/.cache/mehamakor-code-map/calls"
[ "$1" = extract ] || exit 0
[ -f "$HOME/.cache/mehamakor-code-map/break-the-build" ] && exit 1
[ -f "$2/scripts/shared_constants.py" ] && echo "copy" >> "$HOME/.cache/mehamakor-code-map/calls"
while [ "$1" != --out ]; do shift; done
mkdir -p "$2/graphify-out" && echo "{}" > "$2/graphify-out/graph.json"
"""


def _run(cache: Path, *args: str, **env: str) -> subprocess.CompletedProcess:
    base = {k: v for k, v in os.environ.items() if k != "CLAUDE_CODE_REMOTE"}
    return subprocess.run(
        [sys.executable, str(SCRIPT), *args],
        env={**base, "HOME": str(cache.parents[1]), **env},
        capture_output=True,
        text=True,
        check=False,
    )


@pytest.fixture
def empty_cache(tmp_path: Path) -> Path:
    return tmp_path / ".cache" / "mehamakor-code-map"


@pytest.fixture
def cache(empty_cache: Path) -> Path:
    home = empty_cache / f"env-{hashlib.sha256(LOCK.read_bytes()).hexdigest()[:12]}"
    (home / "bin").mkdir(parents=True)
    (home / "bin" / "graphify").write_text(FAKE)
    (home / "bin" / "graphify").chmod(0o755)
    (home / "ready").touch()
    return empty_cache


def _calls(cache: Path) -> list[str]:
    return (cache / "calls").read_text().splitlines()


def test_the_map_is_built_once_and_the_tool_gets_no_secret(cache: Path):
    for _ in range(2):
        assert (
            _run(
                cache, "callers", "retire_slug", OPENAI_API_KEY="sk-x", GH_TOKEN="gh-x"
            ).returncode
            == 0
        )
    calls = _calls(cache)
    assert [c.split()[0] for c in calls] == ["extract", "copy", "callers", "callers"]
    assert "--code-only" in calls[0]
    assert all(
        c.endswith("backend=none log_off=1 secret=") for c in calls if c != "copy"
    )


def test_the_map_is_made_from_a_copy_and_answers_about_the_checkout(cache: Path):
    """Built from the working tree, a map kept functions of an edit that was undone."""
    _run(cache, "def", "x")
    built_from = Path(_calls(cache)[0].split()[1])
    assert cache in built_from.parents
    assert not built_from.exists()
    assert next(cache.glob("map-*/graphify-out/.graphify_root")).read_text() == str(
        REPO
    )


def test_a_failed_build_says_so_and_is_tried_again(cache: Path):
    (cache / "break-the-build").touch()
    done = _run(cache, "def", "x")
    assert done.returncode == 1
    assert "use rg" in done.stderr
    assert not list(cache.glob("map-*/built-from"))
    (cache / "break-the-build").unlink()
    assert _run(cache, "def", "x").returncode == 0


def test_two_first_questions_at_once_build_one_map(cache: Path):
    with ThreadPoolExecutor(2) as pool:
        done = list(pool.map(lambda name: _run(cache, "def", name), ["x", "y"]))
    assert [d.returncode for d in done] == [0, 0]
    assert sum(c.startswith("extract") for c in _calls(cache)) == 1


def test_a_map_of_another_commit_is_built_again(cache: Path):
    _run(cache, "def", "x")
    stamp = next(cache.glob("map-*/built-from"))
    stamp.write_text("an older commit")
    _run(cache, "def", "x")
    assert sum(c.startswith("extract") for c in _calls(cache)) == 2


def test_nothing_installs_outside_a_cloud_session(empty_cache: Path):
    done = _run(empty_cache, "def", "x")
    assert done.returncode == 1
    assert "only in a cloud session" in done.stderr
    assert not empty_cache.exists()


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
