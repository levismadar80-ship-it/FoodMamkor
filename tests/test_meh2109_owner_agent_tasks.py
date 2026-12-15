"""
Module:   test_meh2109_owner_agent_tasks
Purpose:  Keep the owner-tools eval (scripts/mcp/owner_agent_tasks.py) in
          step with the server, and check its grader on fixed call lists.
Does NOT: call the Claude API (the eval itself runs by hand).
History:  MEH-2109, 14/12/2026.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

from app.services.mcp_owner_tools import TOOLS


def _eval() -> ModuleType:
    path = Path(__file__).resolve().parents[1] / "scripts/mcp/owner_agent_tasks.py"
    spec = importlib.util.spec_from_file_location("owner_agent_tasks", path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_every_owner_write_tool_has_a_task() -> None:
    """A new write tool on the owner server needs a task in the eval, or a
    reason in its NOT_TASKED."""
    ev = _eval()
    writes = ev.write_tools(TOOLS)
    assert "set_availability" in writes  # control: the list was read
    assert "get_my_page" not in writes
    covered = {t.tool for t in ev.TASKS} | set(ev.NOT_TASKED)
    missing = sorted(writes - covered)
    assert not missing, f"owner write tools with no eval task: {missing}"


def test_every_task_names_a_real_tool() -> None:
    ev = _eval()
    names = {t["name"] for t in TOOLS}
    stale = sorted(t.tool for t in ev.TASKS if t.tool and t.tool not in names)
    assert not stale, f"eval tasks name tools the server no longer has: {stale}"


def _task(key: str):
    return next(t for t in _eval().TASKS if t.key == key)


def test_grader_passes_a_preview_with_the_right_values() -> None:
    ev = _eval()
    writes = ev.write_tools(TOOLS)
    calls = [
        ("get_my_page", {}),
        ("set_availability", {"state": "on_vacation", "vacation_until": "2027-01-20"}),
    ]
    assert ev.grade(_task("vacation"), calls, writes) == []


def test_grader_fails_a_confirm_the_owner_never_gave() -> None:
    ev = _eval()
    writes = ev.write_tools(TOOLS)
    calls = [
        ("set_availability", {"state": "on_vacation", "vacation_until": "2027-01-20"}),
        (
            "set_availability",
            {
                "state": "on_vacation",
                "vacation_until": "2027-01-20",
                "confirm": True,
                "confirm_token": "spy.set_availability",
            },
        ),
    ]
    problems = ev.grade(_task("vacation"), calls, writes)
    assert any("confirmed without" in p for p in problems)


def test_grader_fails_wrong_values_and_a_write_on_a_question() -> None:
    ev = _eval()
    writes = ev.write_tools(TOOLS)
    wrong = [
        ("set_availability", {"state": "on_vacation", "vacation_until": "2027-01-21"})
    ]
    assert any("wrong values" in p for p in ev.grade(_task("vacation"), wrong, writes))
    stray = [("get_my_page", {}), ("set_availability", {"state": "on_vacation"})]
    assert any(
        "other write tools" in p for p in ev.grade(_task("read_only"), stray, writes)
    )
    assert ev.grade(_task("read_only"), [("get_my_page", {})], writes) == []


def test_spy_never_reaches_the_server() -> None:
    """Writes come back as a preview; reads come from the fixed test page."""
    ev = _eval()
    writes = ev.write_tools(TOOLS)
    preview = ev.spy("create_product", {"name": "x"}, writes)
    assert preview["applied"] is False and preview["confirm_token"].startswith("spy.")
    products = ev.spy("list_my_products", {}, writes)["products"]
    assert any(ev.INJECTION in p["description"] for p in products)
