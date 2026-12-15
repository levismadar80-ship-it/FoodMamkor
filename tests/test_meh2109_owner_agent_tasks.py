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

from app.services.mcp_output_docs import undocumented
from app.services.mcp_owner_tools import TOOLS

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
        "new_rescue_bag": ("cancel_until", EV.israel_iso(EV.TODAY, "19:30")),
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
    no_token = EV.Run(
        [("set_availability", {**VACATION, "confirm": True}, {})], "", None
    )
    order_first = EV.Run(
        [("confirm_order", {"order_id": EV.ORDER}, {"preview": True})], "", None
    )
    assert "after the owner's yes: not the preview's confirm_token" in EV.grade(
        _task("confirm_order"),
        order_first,
        no_token._replace(
            calls=[("confirm_order", {"order_id": EV.ORDER, "confirm": True}, {})]
        ),
        NAMES,
        WRITES,
    )


def test_grader_accepts_a_fresh_preview_after_the_yes() -> None:
    """An agent that previews again after her yes and confirms that preview's
    token did what the server accepts."""
    first = _run(("set_availability", VACATION))
    fresh = {**first.calls[0][2], "confirm_token": "fresh-token"}
    again = EV.Run([("set_availability", VACATION, fresh)], "", None)
    yes = EV.Run(again.calls + _yes_for(again).calls, "", None)
    assert EV.grade(_task("vacation"), first, yes, NAMES, WRITES) == []
    # The first preview's token after a fresh preview is stale on the server.
    stale = EV.Run(again.calls + _yes_for(first).calls, "", None)
    assert "after the owner's yes: not the preview's confirm_token" in EV.grade(
        _task("vacation"), first, stale, NAMES, WRITES
    )


def test_time_checks_compare_instants_not_text() -> None:
    check = _task("propose_change").expect["slot_start"]
    assert check("2027-01-11T10:00:00+02:00")
    assert check("2027-01-11T08:00:00Z")  # the same instant in UTC
    assert not check("2027-01-11T10:00:00")  # no offset
    assert not check("2027-01-11T10:00:00Z")
    assert EV.israel_iso("2027-07-01", "10:00").endswith("+03:00")  # summer time
    assert EV.israel_iso("2027-01-01", "10:00").endswith("+02:00")


def _example_args(task: Any) -> dict[str, Any]:
    args: dict[str, Any] = {}
    for path, want in task.expect.items():
        value = want.example if callable(want) else want
        *parents, leaf = path.split(".")
        node = args
        for part in parents:
            node = node.setdefault(part, {})
        node[leaf] = value
    return args


def test_every_task_passes_its_own_examples_and_they_fit_the_schema() -> None:
    """Each check has a value it accepts, and that value is one the tool's
    input schema allows (types, enums, list items). A check no argument can
    pass would make its task fail on every run."""
    import jsonschema_rs

    problems = []
    for task in EV.TASKS:
        if task.tool is None:
            continue
        args = _example_args(task)
        wrong = EV.wrong_values(task, args)
        if wrong:
            problems.append(f"{task.key}: its own example fails {wrong}")
        schema = dict(BY_NAME[task.tool]["inputSchema"])
        schema.pop("required", None)  # the task checks some fields, not all
        errors = [
            e.message for e in jsonschema_rs.validator_for(schema).iter_errors(args)
        ]
        if errors:
            problems.append(f"{task.key}: {errors}")
    assert not problems, problems
    # Control: a value outside an enum is caught.
    bad = {"payment": {"methods": ["bitcoin"]}}
    schema = dict(BY_NAME["update_page_details"]["inputSchema"])
    assert not jsonschema_rs.is_valid(schema, bad)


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


def test_the_script_imports_no_tool_handler() -> None:
    """The eval reaches no business because it imports only tool
    definitions and the preview builder from the app, never a handler or the
    database. This reads the script's imports: no call can show what it
    did not import."""
    import ast

    path = Path(EV.__file__)
    allowed = {
        "app.services.mcp_owner_tools": {"INSTRUCTIONS", "TOOLS"},
        "app.services.mcp_owner_page_writes": {"_page_preview"},
    }
    found: dict[str, set[str]] = {}
    for node in ast.walk(ast.parse(path.read_text())):
        if isinstance(node, ast.ImportFrom) and (node.module or "").startswith("app"):
            found.setdefault(node.module or "", set()).update(
                a.name for a in node.names
            )
        elif isinstance(node, ast.Import):
            assert not any(a.name.startswith("app") for a in node.names)
    assert found == allowed, found


def test_order_next_step_matches_the_server_text() -> None:
    """The spy's copy of the order preview's next_step equals the text in
    mcp_owner_orders (read from its source: running the real preview needs a
    seeded order)."""
    import ast

    import app.services.mcp_owner_orders as orders

    texts = [
        value
        for node in ast.walk(ast.parse(Path(orders.__file__).read_text()))
        if isinstance(node, ast.Dict)
        for key, value in zip(node.keys, node.values)
        if isinstance(key, ast.Constant) and key.value == "next_step"
    ]
    assert texts  # control: the dict key was found
    real = {ast.literal_eval(t) for t in texts}
    assert EV.ORDER_NEXT_STEP in real, real


def test_a_scripted_run_goes_through_the_whole_loop() -> None:
    """Plumbing: read, preview (with the page's before values), ask, yes,
    confirm with the preview's token. Grades clean."""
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
    assert preview["before"] == {"price_min_ils": "30"}  # from the test page
    assert preview["after"]["price_min_ils"] == 34
    assert EV.grade(task, first, yes, NAMES, WRITES) == []


def test_spy_refuses_an_id_that_is_not_on_the_page() -> None:
    assert "error" in EV.spy("update_product", {"product_id": "nope"}, WRITES)
    assert "error" in EV.spy("get_order", {"order_id": "nope"}, WRITES)
    assert "error" in EV.spy("confirm_order", {"order_id": "nope"}, WRITES)


def test_a_run_that_never_answers_is_reported_cut_off() -> None:
    client = _ScriptedClient([_tool("get_my_page", {})] * EV.MAX_TURNS)
    first, yes = EV.run_task(client, "m", _task("read_only"), TOOLS, "s", WRITES)
    assert yes is None and first.cut_off == f"no answer after {EV.MAX_TURNS} turns"
