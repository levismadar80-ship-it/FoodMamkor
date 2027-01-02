"""MEH-2109 (26/12/2026, Sapir: «למה לא אחרי כל פיצ'ר חדש הוא יודע להוסיף את
זה אוטומטית, למה זה לא נאכף ברמת הקוד»): a new action on the site is decided
for the AI agents too.

test_meh2109_owner_mcp_write_parity.py holds the FIELDS of two dashboard forms
to the owner's tools. An action with a route of its own (sizes, «sold out
today», joining a group buy) passed it without a word. Here every route the
mounted app serves needs a row in tests/agent_actions.tsv: the tool that does
it, or the reason there is none. And a field added to a form the agent already fills
reaches its tool, or is decided in tests/agent_action_fields.tsv. Each file's
header has the format.

The list of actions is not kept by hand: it is the app's own routes, read by
test_meh4454_route_access_map.py. Only the decisions are written here.

Not checked: that the named tool really does what the route does (the
reviewer reads that), fields nested inside a list of a form, admin routes, and reads anyone may make, whose fields
are held by test_meh2109_mcp_parity.py and test_meh2109_mcp_activity_parity.py.
"""

import re
from pathlib import Path

from app.services.mcp_customer_tools import CUSTOMER_SERVER
from app.services.mcp_owner_tools import OWNER_SERVER
from test_meh4454_route_access_map import access_rows, mounted_routes

FILE = Path(__file__).with_name("agent_actions.tsv")
FIELDS_FILE = FILE.with_name("agent_action_fields.tsv")
FROZEN_FILE = FILE.with_name("agent_actions_frozen.txt")
FROZEN_ON_26_12 = 163  # what was open that day; never raise it
# Arguments of every write tool, not fields of a form.
TOOL_ONLY_ARGS = {"confirm", "confirm_token", "clear"}
SIDES = {"owner", "customer", "-"}
# Held field by field in test_meh2109_owner_mcp_write_parity.py.
FIELDS_HELD_ELSEWHERE = {
    "PUT /producers/me",
    "POST /producers/me/products",
    "PUT /producers/me/products/{product_id}",
}

_DECISION = re.compile(r"(tool|partial|todo|no): (.+)")


def needs_a_row(row: dict) -> bool:
    if row["access"] == "admin":
        return False
    return row["method"] != "GET" or not row["access"].startswith("anyone")


def read_rows(text: str) -> tuple[dict[str, tuple[str, str]], list[str]]:
    """route -> (side, decision), and the lines that can't be read."""
    rows: dict[str, tuple[str, str]] = {}
    bad: list[str] = []
    for line in text.splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        cells = line.split("\t")
        if len(cells) != 3 or cells[1] not in SIDES or cells[0] in rows:
            bad.append(line)
            continue
        rows[cells[0]] = (cells[1], cells[2])
    return rows, bad


def decision_problem(side: str, decision: str, tools: dict[str, set[str]]) -> str:
    """Why this decision is not one, or ""."""
    match = _DECISION.fullmatch(decision)
    if not match:
        return "starts with none of tool: / partial: / todo: / no:"
    kind, rest = match.groups()
    if kind in ("todo", "no"):
        return "" if len(rest.strip()) >= 10 else "says nothing after the colon"
    names, _, note = rest.partition(" — ")
    if kind == "partial" and len(note.strip()) < 10:
        return "partial: say after \" — \" what is still missing"
    unknown = {n.strip() for n in names.split(",")} - tools.get(side, set())
    return f"no such {side} tool: {sorted(unknown)}" if unknown else ""


def _tools() -> dict[str, set[str]]:
    return {
        "owner": {t["name"] for t in OWNER_SERVER.tools},
        "customer": {t["name"] for t in CUSTOMER_SERVER.tools},
    }


def _rows() -> dict[str, tuple[str, str]]:
    rows, bad = read_rows(FILE.read_text(encoding="utf-8"))
    assert not bad, f"agent_actions.tsv: unreadable or repeated rows: {bad}"
    return rows


def test_every_action_on_the_site_is_decided_for_the_agents():
    served = {f"{r['method']} {r['path']}" for r in access_rows() if needs_a_row(r)}
    assert len(served) >= 250  # control: the app was read
    rows = _rows()
    missing = sorted(served - set(rows))
    assert not missing, (
        f"New on the site and not decided for the AI agents: {missing}. Build a "
        "tool for each (preview + confirm, services/mcp_owner_*.py or "
        "mcp_customer_orders.py) and add a \"tool:\" row to "
        "tests/agent_actions.tsv, or a \"no:\" row with the reason."
    )
    stale = sorted(set(rows) - served)
    assert not stale, (
        "agent_actions.tsv: not served, or needs no row (an admin route, a read "
        f"anyone may make): {stale}"
    )


def test_every_decision_names_a_real_tool_or_a_reason():
    tools = _tools()
    problems = {
        route: problem
        for route, (side, decision) in _rows().items()
        if (problem := decision_problem(side, decision, tools))
    }
    assert not problems, problems


def read_field_rows(text: str) -> dict[tuple[str, str], str]:
    rows: dict[tuple[str, str], str] = {}
    for line in text.splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        route, field, decision = line.split("\t")
        assert (route, field) not in rows, f"agent_action_fields.tsv: twice: {line}"
        rows[route, field] = decision
    return rows


def field_problems(
    route: str, fields: set[str], args: set[str], rows: dict[tuple[str, str], str]
) -> list[str]:
    """The form's fields its tool doesn't take and nobody decided."""
    out = []
    for field in sorted(fields - args):
        decision = rows.get((route, field)) or rows.get(("*", field), "")
        kind, _, rest = decision.partition(": ")
        if not decision:
            out.append(f"{route}: {field} is not in the tool, and not decided")
        elif kind == "as" and rest not in args:
            out.append(f"{route}: {field} is \"as: {rest}\", not an argument")
        elif kind not in ("as", "todo", "no") or (kind != "as" and len(rest) < 10):
            out.append(f"{route}: {field}: unreadable decision \"{decision}\"")
    return out


def _forms() -> dict[str, tuple[set[str], set[str]]]:
    """route -> (its body's fields, its tools' arguments)."""
    args = {
        t["name"]: set(t["inputSchema"].get("properties", {})) - TOOL_ONLY_ARGS
        for t in [*OWNER_SERVER.tools, *CUSTOMER_SERVER.tools]
    }
    served = {f"{m} {p}": r for (m, p), r in mounted_routes().items()}
    forms = {}
    for route, (_side, decision) in _rows().items():
        kind, _, rest = decision.partition(": ")
        body = served[route].body_field
        if kind not in ("tool", "partial") or body is None:
            continue
        if route in FIELDS_HELD_ELSEWHERE:
            continue
        fields = set(getattr(body.field_info.annotation, "model_fields", {}))
        assert fields, f"{route}: can't read the fields of its body"
        names = [n.strip() for n in rest.partition(" — ")[0].split(",")]
        forms[route] = (fields, set().union(*(args[n] for n in names)))
    return forms


def test_every_route_held_elsewhere_is_still_held_there():
    """A FIELDS_HELD_ELSEWHERE route whose body is no longer a schema the
    parity test reads, or that is no longer a tool, is stale (MEH-4821)."""
    from app.schemas.catalog import ProductCreate, ProductUpdate
    from app.schemas.producer import ProducerUpdate

    held = {ProducerUpdate, ProductCreate, ProductUpdate}
    served = {f"{m} {p}": r for (m, p), r in mounted_routes().items()}
    rows = _rows()
    stale = [
        route
        for route in sorted(FIELDS_HELD_ELSEWHERE)
        if route not in served
        or served[route].body_field is None
        or served[route].body_field.field_info.annotation not in held
        or rows.get(route, ("", ""))[1].partition(": ")[0] not in ("tool", "partial")
    ]
    assert not stale, f"FIELDS_HELD_ELSEWHERE no longer held field by field, delete: {stale}"


def test_every_field_of_a_form_reaches_its_tool_or_is_decided():
    forms = _forms()
    assert len(forms) >= 15  # control: the bodies were read
    rows = read_field_rows(FIELDS_FILE.read_text(encoding="utf-8"))
    problems = [
        p
        for route, (fields, args) in forms.items()
        for p in field_problems(route, fields, args, rows)
    ]
    assert not problems, (
        f"{problems}. Add the field to the tool, or a row to "
        "tests/agent_action_fields.tsv."
    )
    stale = sorted(
        f"{route} {field}"
        for route, field in rows
        if route != "*"
        and (route not in forms or field not in forms[route][0] - forms[route][1])
    )
    assert not stale, f"agent_action_fields.tsv: no longer needed: {stale}"


def test_nothing_new_is_left_open():
    frozen = {
        line
        for line in FROZEN_FILE.read_text(encoding="utf-8").splitlines()
        if line and not line.startswith("#")
    }
    still_open = {
        route
        for route, (_side, decision) in _rows().items()
        if decision.startswith(("todo:", "partial:"))
    } | {
        f"{route} {field}"
        for (route, field), decision in read_field_rows(
            FIELDS_FILE.read_text(encoding="utf-8")
        ).items()
        if decision.startswith("todo:")
    }
    new = sorted(still_open - frozen)
    assert not new, (
        f"\"todo\" is only for what was open on 26/12/2026. Build a tool or write "
        f"\"no:\" with the reason: {new}"
    )
    done = sorted(frozen - still_open)
    assert not done, f"agent_actions_frozen.txt: decided, delete these lines: {done}"
    assert len(frozen) <= FROZEN_ON_26_12, "agent_actions_frozen.txt only shrinks"


def test_the_check_itself_catches_a_bad_row():
    tools = {"owner": {"confirm_order"}, "customer": set()}
    assert decision_problem("owner", "tool: confirm_order", tools) == ""
    assert decision_problem("owner", "no: her own signature is needed", tools) == ""
    assert "no such" in decision_problem("owner", "tool: made_up", tools)
    assert "no such" in decision_problem("customer", "tool: confirm_order", tools)
    assert "missing" in decision_problem("owner", "partial: confirm_order", tools)
    assert decision_problem("owner", "later", tools)
    assert decision_problem("owner", "no: x", tools)
    assert read_rows("POST /a\towner\ttodo: x\nPOST /a\towner\ttodo: x")[1]
    assert needs_a_row({"method": "POST", "access": "anyone"})
    assert needs_a_row({"method": "GET", "access": "signed in"})
    assert not needs_a_row({"method": "GET", "access": "anyone (sign-in optional)"})
    assert not needs_a_row({"method": "POST", "access": "admin"})
    field_rows = {("POST /a", "price_agorot"): "as: price_ils", ("*", "seen"): "no: x"}
    args = {"title", "price_ils"}
    assert not field_problems("POST /a", {"title", "price_agorot"}, args, field_rows)
    assert field_problems("POST /a", {"new_field"}, args, field_rows)
    assert field_problems("POST /a", {"price_agorot"}, {"title"}, field_rows)
    assert field_problems("POST /b", {"seen"}, args, field_rows)
