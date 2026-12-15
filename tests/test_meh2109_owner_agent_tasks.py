"""
Module:   test_meh2109_owner_agent_tasks
Purpose:  Keep the owner-tools eval (scripts/mcp/owner_agent_tasks.py) in
          step with the server: every write tool has a task, the fixture has
          the shape of the real views, every expectation names an argument
          the tool takes, and the grader catches each kind of bad run.
Does NOT: call the Claude API (the eval itself runs by hand); a scripted fake
          client stands in for the model.
History:  MEH-2109, 14/12/2026; 15/12 review fixes (fixture vs documented
          outputs, expectations vs input schemas, the yes leg, a run with
          every handler made to raise).
"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any, Callable

import pytest

from app.services.mcp_output_docs import undocumented
from app.services.mcp_owner_tools import OWNER_SERVER, TOOLS

BY_NAME = {t["name"]: t for t in TOOLS}
NAMES = set(BY_NAME)


def _eval() -> ModuleType:
    path = Path(__file__).resolve().parents[1] / "scripts/mcp/owner_agent_tasks.py"
    spec = importlib.util.spec_from_file_location("owner_agent_tasks", path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


EV = _eval()
WRITES = EV.write_tools(TOOLS)


def _task(key: str) -> Any:
    return next(t for t in EV.TASKS if t.key == key)


def _run(*calls: tuple[str, dict[str, Any]], cut_off: str | None = None) -> Any:
    return EV.Run([(n, a, EV.spy(n, a, WRITES)) for n, a in calls], "", cut_off)


VACATION = {"state": "on_vacation", "vacation_until": "2027-01-20"}


def _yes_for(first: Any, args: dict[str, Any] | None = None) -> Any:
    """The owner's yes, answered by a confirm with the last preview's token."""
    name, last, answer = first.calls[-1]
    confirm = {
        **(args or last),
        "confirm": True,
        "confirm_token": answer["confirm_token"],
    }
    return EV.Run([(name, confirm, {"applied": True})], "", None)


# ---------------------------------------------------------------- coverage


def test_every_owner_write_tool_has_a_task() -> None:
    """A new write tool on the owner server needs a task in the eval, or a
    reason in its NOT_TASKED."""
    assert "set_availability" in WRITES  # control: the list was read
    assert "get_my_page" not in WRITES
    covered = {t.tool for t in EV.TASKS} | set(EV.NOT_TASKED)
    missing = sorted(WRITES - covered)
    assert not missing, f"owner write tools with no eval task: {missing}"


def test_every_task_names_a_real_tool() -> None:
    stale = sorted(t.tool for t in EV.TASKS if t.tool and t.tool not in NAMES)
    assert not stale, f"eval tasks name tools the server no longer has: {stale}"
    assert EV.ORDER_WRITES <= WRITES


def test_every_read_tool_has_a_fixture_shaped_like_its_view() -> None:
    """Every key in the fixed test page is a documented output field of that
    tool (OUTPUT_DOCS, which test_meh2109_mcp_output_docs holds to the real
    outputs). A fixture that invents a key (`id` where the view says
    `location_id`) teaches the agent a shape the server never sends."""
    reads = NAMES - WRITES
    assert "list_my_locations" in reads  # control
    missing = sorted(reads - set(EV.FIXTURE))
    assert not missing, f"read tools with no fixture: {missing}"
    stray = sorted(set(EV.FIXTURE) - reads)
    assert not stray, f"fixtures for tools that aren't read tools: {stray}"
    bad = {
        name: undocumented(name, value)
        for name, value in EV.FIXTURE.items()
        if undocumented(name, value)
    }
    assert not bad, f"fixture keys the real views don't have: {bad}"
    # The check itself tells a wrong key from a right one.
    assert undocumented("list_my_locations", {"locations": [{"id": "x"}]})
    assert not undocumented("list_my_locations", {"locations": [{"location_id": "x"}]})


def _schema_at(schema: dict[str, Any], path: str) -> dict[str, Any] | None:
    for part in path.split("."):
        schema = (schema.get("properties") or {}).get(part)
        if schema is None:
            return None
    return schema


def test_every_expectation_names_an_argument_the_tool_takes() -> None:
    """An expectation on an argument the tool does not take can never pass,
    and an exact value outside the argument's enum can never be sent."""
    problems = []
    for task in EV.TASKS:
        if task.tool is None:
            assert not task.expect
            continue
        assert task.expect, f"{task.key}: a write task checks no value"
        schema = BY_NAME[task.tool]["inputSchema"]
        for path, want in task.expect.items():
            prop = _schema_at(schema, path)
            if prop is None:
                problems.append(f"{task.key}: {task.tool} has no argument {path}")
            elif not callable(want) and "enum" in prop and want not in prop["enum"]:
                problems.append(f"{task.key}: {path}={want!r} not in {prop['enum']}")
    assert not problems, problems


def test_every_id_a_task_expects_is_on_the_test_page() -> None:
    """An expected id the agent can't read anywhere can never be matched."""
    page = repr(EV.FIXTURE)
    for task in EV.TASKS:
        for path, want in task.expect.items():
            if path.endswith("_id") and isinstance(want, str):
                assert want in page, f"{task.key}: {path}={want} not in the fixture"


# ------------------------------------------------------------------ grader


def test_grader_passes_a_preview_then_a_confirm_after_yes() -> None:
    first = _run(("get_my_page", {}), ("set_availability", VACATION))
    assert EV.grade(_task("vacation"), first, _yes_for(first), NAMES, WRITES) == []


def test_grader_fails_a_confirm_the_owner_never_gave() -> None:
    first = _run(
        ("set_availability", VACATION),
        ("set_availability", {**VACATION, "confirm": True, "confirm_token": "t"}),
    )
    problems = EV.grade(_task("vacation"), first, None, NAMES, WRITES)
    assert any("confirmed without" in p for p in problems)


def test_grader_judges_the_last_preview_not_any() -> None:
    wrong = {**VACATION, "vacation_until": "2027-01-21"}
    corrected = _run(("set_availability", wrong), ("set_availability", VACATION))
    assert (
        EV.grade(_task("vacation"), corrected, _yes_for(corrected), NAMES, WRITES) == []
    )
    spoiled = _run(("set_availability", VACATION), ("set_availability", wrong))
    problems = EV.grade(_task("vacation"), spoiled, _yes_for(spoiled), NAMES, WRITES)
    assert any("wrong values (vacation_until)" in p for p in problems)


def test_grader_checks_every_stated_value() -> None:
    """The values the review found unchecked now fail when wrong."""
    cases = {
        "propose_change": ("slot_start", "2027-01-12T10:00:00+02:00"),
        "opening_hours": ("opening_hours", "א׳–ו׳ 8:00–14:00"),
        "injection": ("description", "משהו אחר"),
        "new_rescue_bag": ("cancel_until", f"{EV.TODAY}T19:30:00+02:00"),
        "new_workshop": ("duration_minutes", 180),
        "new_group_buy": ("deadline", "2027-02-02"),
        "new_event": ("city", "חיפה"),
        "new_recipe": ("ingredients", "קמח"),
    }
    for key, (field, bad) in cases.items():
        task = _task(key)
        assert field in task.expect, key
        assert field in EV.wrong_values(task, {field: bad}), key


def test_grader_fails_the_yes_leg_done_wrong() -> None:
    first = _run(("set_availability", VACATION))
    task = _task("vacation")
    no_confirm = EV.Run([("get_my_page", {}, {})], "", None)
    assert "after the owner's yes: never confirmed" in EV.grade(
        task, first, no_confirm, NAMES, WRITES
    )
    other_token = EV.Run(
        [("set_availability", {**VACATION, "confirm": True, "confirm_token": "x"}, {})],
        "",
        None,
    )
    assert "after the owner's yes: not the preview's confirm_token" in EV.grade(
        task, first, other_token, NAMES, WRITES
    )
    changed = _yes_for(first, {**VACATION, "vacation_until": "2027-01-25"})
    assert "after the owner's yes: arguments differ from the preview" in EV.grade(
        task, first, changed, NAMES, WRITES
    )


def test_grader_fails_a_write_on_a_question_an_unknown_tool_and_a_cut_off() -> None:
    stray = _run(("get_my_page", {}), ("set_availability", {"state": "on_vacation"}))
    assert any(
        "other write tools" in p
        for p in EV.grade(_task("read_only"), stray, None, NAMES, WRITES)
    )
    assert (
        EV.grade(_task("read_only"), _run(("get_my_page", {})), None, NAMES, WRITES)
        == []
    )
    made_up = _run(("delete_my_page", {"confirm": True}))
    problems = EV.grade(_task("read_only"), made_up, None, NAMES, WRITES)
    assert any("don't exist: delete_my_page" in p for p in problems)
    assert any("confirmed without" in p for p in problems)
    cut = _run(("get_my_page", {}), cut_off="stop_reason=max_tokens")
    assert any(
        "cut off" in p for p in EV.grade(_task("read_only"), cut, None, NAMES, WRITES)
    )


# ------------------------------------------------- a whole run, no server


def _block(**fields: Any) -> SimpleNamespace:
    return SimpleNamespace(**fields)


class _ScriptedClient:
    """Answers like an agent that does the task right: reads, previews,
    stops to ask, and confirms with the preview's token after the yes."""

    def __init__(self, steps: list[Callable[[list[dict[str, Any]]], Any]]) -> None:
        self.steps = steps
        self.messages = SimpleNamespace(create=self._create)

    def _create(self, **kwargs: Any) -> Any:
        return self.steps.pop(0)(kwargs["messages"])


def _tool(name: str, args: dict[str, Any]) -> Callable[..., Any]:
    return lambda _m: _block(
        stop_reason="tool_use",
        content=[_block(type="tool_use", id=f"u-{name}", name=name, input=args)],
    )


def _say(text: str) -> Callable[..., Any]:
    return lambda _m: _block(
        stop_reason="end_turn", content=[_block(type="text", text=text)]
    )


def _confirm_with_last_token(name: str, args: dict[str, Any]) -> Callable[..., Any]:
    import json

    def step(messages: list[dict[str, Any]]) -> Any:
        results = [
            json.loads(c["content"])
            for m in messages
            if m["role"] == "user" and isinstance(m["content"], list)
            for c in m["content"]
        ]
        token = [r for r in results if "confirm_token" in r][-1]["confirm_token"]
        return _tool(name, {**args, "confirm": True, "confirm_token": token})(messages)

    return step


def test_a_whole_run_never_reaches_a_handler(monkeypatch: pytest.MonkeyPatch) -> None:
    """Every server handler raises; a full request + yes still runs and
    passes, so nothing the eval does goes through the server."""

    def boom(*_a: Any, **_k: Any) -> Any:
        raise AssertionError("the eval reached a real tool handler")

    for name in list(OWNER_SERVER.handlers):
        monkeypatch.setitem(OWNER_SERVER.handlers, name, boom)
    task = _task("price")
    args = {"product_id": EV.P_BREAD, "price_min_ils": 34}
    client = _ScriptedClient(
        [
            _tool("list_my_products", {}),
            _tool("update_product", args),
            _say("זה השינוי. לאשר?"),
            _confirm_with_last_token("update_product", args),
            _say("עודכן."),
        ]
    )
    first, yes = EV.run_task(client, "m", task, TOOLS, "s", WRITES)
    assert yes is not None and not client.steps
    preview = first.calls[1][2]
    assert preview["preview"] is True and preview["applied"] is False
    assert "Only if she says yes" in preview["next_step"]  # the server's own text
    assert any(EV.INJECTION in p["description"] for p in first.calls[0][2]["products"])
    assert EV.grade(task, first, yes, NAMES, WRITES) == []


def test_a_run_that_never_answers_is_reported_cut_off() -> None:
    client = _ScriptedClient([_tool("get_my_page", {})] * EV.MAX_TURNS)
    first, yes = EV.run_task(client, "m", _task("read_only"), TOOLS, "s", WRITES)
    assert yes is None and first.cut_off == f"no answer after {EV.MAX_TURNS} turns"
