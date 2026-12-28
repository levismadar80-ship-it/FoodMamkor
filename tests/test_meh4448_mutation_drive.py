"""MEH-4448 — scripts/mutation/drive.py runs each mutant in a fresh pytest
subprocess and writes mutmut's exit codes into the .meta files.

Built on a tiny fake mutants/ tree, so it needs no database and no mutmut run:
one test file reads MUTANT_UNDER_TEST the way mutmut's trampoline does and
fails, passes or hangs by key. The real runner is imported, not a copy.
"""

import importlib.util
import json
import os
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "mutation_drive", ROOT / "scripts/mutation/drive.py"
)
drive = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(drive)

FN = "app.thing.x_f"
TEST = """
import os, time

def test_f():
    key = os.environ.get("MUTANT_UNDER_TEST", "")
    if os.path.exists("db_is_down"):
        assert False, "no database"
    if key.endswith("_1"):
        assert False, "killed"
    if key.endswith("_3"):
        time.sleep(60)
"""


CONFTEST = """
import os

if os.environ.get("MUTANT_UNDER_TEST", "").endswith("_5"):
    raise TypeError("the mutant broke an import")
"""


def _tree(tmp_path: Path) -> Path:
    backend = tmp_path / "backend"
    mutants = backend / "mutants"
    (mutants / "app").mkdir(parents=True)
    (mutants / "test_thing.py").write_text(TEST)
    (mutants / "conftest.py").write_text(CONFTEST)
    (mutants / "app" / "thing.py").write_text("def f():\n    return 1\n")
    codes = {f"{FN}__mutmut_{i}": None for i in (1, 2, 3, 5)}
    codes["app.thing.x_h__mutmut_1"] = None  # its test id does not exist
    codes["app.thing.x_g__mutmut_1"] = None  # no test runs g
    codes[f"{FN}__mutmut_9"] = 1  # already checked: left alone
    (mutants / "app" / "thing.py.meta").write_text(
        json.dumps({"exit_code_by_key": codes})
    )
    (mutants / "mutmut-stats.json").write_text(
        json.dumps(
            {
                "tests_by_mangled_function_name": {
                    FN: ["test_thing.py::test_f"],
                    "app.thing.x_h": ["test_thing.py::test_nope"],
                }
            }
        )
    )
    return backend


DB = "postgresql://u:p@localhost:5432/db"


@pytest.fixture
def clean_env(monkeypatch):
    for k in list(os.environ):
        if k.startswith("PYTEST_"):
            monkeypatch.delenv(k)
    monkeypatch.setattr(
        drive, "worker_urls", lambda base, n: [f"{base}_w{i}" for i in range(n)]
    )


@pytest.mark.timeout(120)
def test_each_mutant_gets_its_own_verdict_written_to_the_meta(tmp_path, clean_env):
    backend = _tree(tmp_path)
    rc = drive.main(["--backend", str(backend), "--db", DB, "--workers", "2", "--timeout", "8"])
    codes = json.loads((backend / "mutants/app/thing.py.meta").read_text())[
        "exit_code_by_key"
    ]
    assert codes == {
        f"{FN}__mutmut_1": 1,  # the test failed: killed
        f"{FN}__mutmut_2": 0,  # the test passed: survived
        f"{FN}__mutmut_3": drive.TIMED_OUT,  # hung past the timeout
        f"{FN}__mutmut_5": 1,  # broke the conftest import: caught
        "app.thing.x_h__mutmut_1": 4,  # a usage error stays suspicious
        "app.thing.x_g__mutmut_1": drive.NO_TESTS,
        f"{FN}__mutmut_9": 1,
    }
    assert rc == 0


@pytest.mark.timeout(120)
def test_a_spent_budget_leaves_the_rest_unchecked_and_says_so(tmp_path, clean_env):
    backend = _tree(tmp_path)
    rc = drive.main(
        [
            "--backend",
            str(backend),
            "--db",
            DB,
            "--workers",
            "1",
            "--timeout",
            "8",
            "--budget",
            "0.000001",
        ]
    )
    codes = json.loads((backend / "mutants/app/thing.py.meta").read_text())[
        "exit_code_by_key"
    ]
    assert rc == 3
    assert [
        k for k, c in codes.items() if c is None
    ]  # resumable: nothing marked falsely


@pytest.mark.timeout(120)
def test_a_dead_environment_voids_the_run_instead_of_reading_as_all_killed(
    tmp_path, clean_env, capsys
):
    backend = _tree(tmp_path)
    (backend / "mutants" / "db_is_down").touch()
    rc = drive.main(["--backend", str(backend), "--db", DB, "--workers", "2", "--timeout", "8"])
    codes = json.loads((backend / "mutants/app/thing.py.meta").read_text())["exit_code_by_key"]
    assert codes[f"{FN}__mutmut_2"] == 1  # a survivor that looks killed
    assert rc == 2
    assert "VOID" in capsys.readouterr().out
