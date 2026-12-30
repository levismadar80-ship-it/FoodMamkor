"""MEH-4453: scripts/test_related.py picks the tests a change can affect.

Cases are anchored to real repo files: if a named test is renamed, the anchor
moves with it (update the name here), which is the point — the picker is
checked against the tree it runs on.
"""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location(
    "test_related", ROOT / "scripts" / "test_related.py"
)
assert _spec and _spec.loader
tr = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(tr)


def test_a_router_picks_the_test_that_imports_it() -> None:
    picked = tr.backend_tests(["backend/app/routers/admin_kashrut.py"])
    assert "tests/test_meh1673_kashrut_expiry_reminders.py" in picked


def test_one_step_up_the_graph_is_picked_and_only_with_depth() -> None:
    # test_meh3884 imports producer_identity, which imports producer_duplicates;
    # it does not import producer_duplicates itself.
    change = ["backend/app/services/producer_duplicates.py"]
    indirect = "tests/test_meh3884_business_identity.py"
    assert indirect not in tr.backend_tests(change, depth=0)
    assert indirect in tr.backend_tests(change, depth=1)


def test_the_whole_app_module_never_spreads_a_change() -> None:
    rev = tr.reverse_graph()
    reached = tr.affected_modules({"app.routers.admin_kashrut"}, rev, None)
    assert not reached & tr.HUBS
    # Control: the router list does import the router, so the exclusion is
    # doing work (without it, every API test would be «related»).
    assert "app.router_registry" in rev["app.routers.admin_kashrut"]


def test_a_changed_test_file_runs_itself() -> None:
    me = "tests/test_meh4453_test_related.py"
    assert tr.backend_tests([me]) == [me]


def test_docs_pick_nothing_and_frontend_goes_to_vitest() -> None:
    assert tr.backend_tests(["docs/TESTING.md"]) == []
    assert tr.frontend_files(
        [
            "frontend/lib/site-region.js",
            "frontend/next.config.js",
            "frontend/e2e/flows/x.spec.ts",
            "docs/TESTING.md",
        ]
    ) == ["lib/site-region.js", "next.config.js"]


def test_relative_imports_resolve_against_the_package(tmp_path: Path) -> None:
    # backend/app has no relative import today; this keeps one from being
    # missed the day it gets one.
    init = tmp_path / "__init__.py"
    init.write_text("from .phone import e164\nfrom ..market import MARKET\n")
    mod = tmp_path / "x.py"
    mod.write_text("from . import phone\n")
    assert {"app.utils.phone", "app.market"} <= tr.imports_of(init, "app.utils")
    assert "app.utils.phone" in tr.imports_of(mod, "app.utils.x")
    # «application» is not the app package.
    mod.write_text("import application\nfrom apps import x\n")
    assert tr.imports_of(mod, "app.utils.x") == set()


def _list(*args: str, cwd: Path = ROOT) -> str:
    res = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "test_related.py"), "--list", *args],
        cwd=cwd,
        capture_output=True,
        text=True,
    )
    assert res.returncode == 0, res.stderr
    return res.stdout


def test_shared_test_plumbing_runs_the_whole_backend_suite() -> None:
    out = _list("tests/conftest.py")
    assert "the whole backend suite" in out
    assert "  pytest  tests/\n" in out


def test_a_guard_change_runs_the_repo_guards() -> None:
    assert "repo guards" in _list("scripts/checks/run-all.sh")


def test_paths_are_read_from_where_the_command_runs() -> None:
    assert "vitest  lib/site-region.js" in _list(
        "lib/site-region.js", cwd=ROOT / "frontend"
    )


def test_a_file_with_no_mapping_is_named_not_silently_skipped() -> None:
    assert "no test mapping for backend/alembic/env.py" in _list(
        "backend/alembic/env.py"
    )


def test_what_can_read_the_environment_runs_the_env_map_test() -> None:
    # Two PRs were red over the lists of variables on 30/12/2026 after a green run here.
    for change in (
        "scripts/ci/staging_health.py",
        ".github/workflows/staging-health.yml",
        "backend/app/config.py",
        "frontend/playwright.config.ts",
    ):
        assert set(tr.ENV_TESTS) <= set(tr.backend_tests([change])), change
    for change in ("docs/TESTING.md", "frontend/components/ProducerCard.jsx"):
        assert tr.backend_tests([change]) == [], change
    assert all((ROOT / test).exists() for test in tr.ENV_TESTS)
