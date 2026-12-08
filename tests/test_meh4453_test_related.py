"""MEH-4453: scripts/test_related.py picks the tests a change can affect.

Cases are anchored to real repo files: if a named test is renamed, the anchor
moves with it (update the name here), which is the point — the picker is
checked against the tree it runs on.
"""

from __future__ import annotations

import importlib.util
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
            "frontend/e2e/flows/x.spec.ts",
            "docs/TESTING.md",
        ]
    ) == ["lib/site-region.js"]
