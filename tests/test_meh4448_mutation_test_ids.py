"""MEH-4448 — mutation runs must collect test ids that name their file.

mutmut runs pytest from ``backend/mutants/`` with ``--rootdir=.`` and later
re-runs each mutant's tests by the node ids it collected. When the test files
sat outside that rootdir (``../../tests/...``) the ids came back as
``::TestX::test_y``, every re-run exited 4, and mutmut recorded all 1,638
mutants as "suspicious": 0 killed, a void run, for weeks.

This test reproduces mutmut's collection: a scratch ``mutants/`` dir laid out
the way ``scripts/mutation/run.sh`` lays it out, pytest collecting the first
selected file with ``--rootdir=.``, and asserts the ids start with the file.
"""

from __future__ import annotations

import os
import subprocess
import sys
import tomllib
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]


def _child_env() -> dict[str, str]:
    # The child must not think it is this xdist worker: conftest drops the
    # worker's database at session end, which took every table from under
    # the parent run (CI, 08/12). It only collects, so it gets no database.
    env = {
        k: v
        for k, v in os.environ.items()
        if not k.startswith(("PYTEST_", "TEST_DATABASE_URL"))
    }
    env["PYTHONPATH"] = str(REPO)
    env["TEST_DATABASE_URL"] = "postgresql://invalid:invalid@127.0.0.1:1/none"
    return env


def _selection() -> list[str]:
    cfg = tomllib.loads(
        (REPO / "backend" / "pyproject.toml").read_text(encoding="utf-8")
    )
    return cfg["tool"]["mutmut"]["pytest_add_cli_args_test_selection"]


def test_every_selected_test_file_resolves_from_the_mutants_dir() -> None:
    # run.sh links backend/mutants/tests -> ../../tests; each path must exist there.
    for entry in _selection():
        assert not entry.startswith(".."), (
            f"{entry} sits outside pytest's rootdir (MEH-4448)"
        )
        rel = Path(entry)
        assert rel.parts[0] == "tests", entry
        assert (REPO / rel).is_file(), f"{entry} does not exist"


@pytest.mark.timeout(300)  # a child pytest imports the app: slow on a loaded runner
def test_collected_ids_from_the_mutants_dir_name_their_file(tmp_path: Path) -> None:
    mutants = tmp_path / "mutants"
    mutants.mkdir()
    os.symlink(REPO / "tests", mutants / "tests")
    os.symlink(REPO / "backend" / "app", mutants / "app")  # mutmut copies app/ here
    first = next(e for e in _selection() if "pricing" in e)
    out = subprocess.run(
        [
            sys.executable,
            "-m",
            "pytest",
            "--rootdir=.",
            "--collect-only",
            "-q",
            "-p",
            "no:cacheprovider",
            first,
        ],
        cwd=mutants,
        capture_output=True,
        text=True,
        timeout=300,
        env=_child_env(),
    )
    ids = [line for line in out.stdout.splitlines() if "::" in line]
    assert ids, out.stdout[-2000:] + out.stderr[-2000:]
    assert all(i.startswith(first + "::") for i in ids), ids[:3]


def test_every_survivor_test_file_is_selected() -> None:
    # A test written to kill a survivor is never run by mutmut unless it is in
    # the selection list, so the survivor stays alive while the test is green
    # (MEH-4448). Survivor tests are named test_*survivors*.py.
    selected = set(_selection())
    files = sorted(
        f"tests/{p.name}" for p in (REPO / "tests").glob("test_*survivors*.py")
    )
    assert files, "no survivor test files found: the glob is wrong"
    missing = [f for f in files if f not in selected]
    assert not missing, (
        f"add to [tool.mutmut] pytest_add_cli_args_test_selection: {missing}"
    )
