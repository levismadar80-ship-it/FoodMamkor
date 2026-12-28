"""MEH-4454 — docs/ROUTE_ACCESS.md: who may call each API path, made from the app.

The map is read from the MOUNTED app (`scripts/audit_public_endpoints.py`
`inventory`, MEH-1979: a file walk invents routes that are never served), with
each route's whole dependency tree, so a sign-in check added deep inside a
dependency counts.

Three checks:
  1. the doc equals what the app serves — a route added, removed or whose
     access changed shows up in the PR diff of the doc;
  3. every such open write also says what stops a robot (MEH-4467, Sapir
     23/12/2026: «איך היינו צריכים לתפוס את זה לפני»; OWASP API6:2023).
  2. every route that anyone may call AND that writes (anything but GET) has a
     written reason in docs/route-access-public.tsv. A new open write without
     one goes red; a row for a route that is no longer open goes red too.

Regenerate:  UPDATE_ROUTE_ACCESS=1 pytest tests/test_meh4454_route_access_map.py

Not checked here:
- whether a signed-in route also checks that the row belongs to the caller
  (IDOR, security.md) — that lives in each handler's body;
- a GET that writes (e.g. `GET /auth/verify-email` with its token) — GETs are
  treated as reads, so the doc's header lists the known ones by hand;
- dependencies passed to `include_router(..., dependencies=[...])` (none
  today); such a router would show as «anyone», which fails safe for writes.
Dependencies are matched by name; one `get_current_user` exists (auth.py).
"""

from __future__ import annotations

import importlib.util
import os
import re
from collections import Counter
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
DOC = REPO / "docs" / "ROUTE_ACCESS.md"
REASONS = REPO / "docs" / "route-access-public.tsv"
BEGIN = "<!-- BEGIN GENERATED: tests/test_meh4454_route_access_map.py -->"
END = "<!-- END GENERATED -->"

# Strongest first: a route behind require_admin also lists get_current_user.
LEVELS = [
    (("require_admin", "get_current_admin"), "admin"),
    (("require_verified_producer",), "verified business owner"),
    (("require_producer",), "business owner"),
    (("require_role",), "role check"),
    (("get_current_user",), "signed in"),
    (
        ("get_current_user_optional", "get_current_user_optional_strict"),
        "anyone (sign-in optional)",
    ),
]
PUBLIC = "anyone"


def _audit():
    spec = importlib.util.spec_from_file_location(
        "audit_public_endpoints", REPO / "scripts" / "audit_public_endpoints.py"
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def level_of(dep_names: set[str]) -> str:
    for names, label in LEVELS:
        if dep_names & set(names):
            return label
    return PUBLIC


def mounted_routes() -> dict[tuple[str, str], object]:
    """(method, path) -> the APIRoute the app really serves."""
    from fastapi.routing import APIRoute  # noqa: PLC0415

    out: dict[tuple[str, str], object] = {}

    def collect(route, prefix: str = "") -> None:
        if type(route).__name__ == "_IncludedRouter":
            ctx = route.include_context
            for sub in route.original_router.routes:
                collect(sub, prefix + (getattr(ctx, "prefix", "") or ""))
        elif isinstance(route, APIRoute):
            for method in route.methods - {"HEAD", "OPTIONS"}:
                out[(method, prefix + route.path)] = route

    for route in _audit()._load_app().routes:
        collect(route)
    return out


def access_rows() -> list[dict]:
    """One row per (method, path): the inventory's rows, plus the access
    level read from every dependency name of the route."""
    audit = _audit()
    deps = {
        key: set(audit._auth_deps_of(route)) for key, route in mounted_routes().items()
    }

    rows = []
    for row in audit.inventory():
        key = (row["method"], row["path"])
        assert key in deps, f"inventory row the walk did not see: {key}"
        rows.append(
            {
                "method": row["method"],
                "path": row["path"],
                "access": level_of(deps[key]),
                "limits": "; ".join(row["limits"]) or "—",
            }
        )
    rows.sort(key=lambda r: (r["path"], r["method"]))
    return rows


def open_writes(rows: list[dict]) -> set[str]:
    return {
        f"{r['method']} {r['path']}"
        for r in rows
        if r["access"] in (PUBLIC, "anyone (sign-in optional)") and r["method"] != "GET"
    }


def read_reasons() -> dict[str, str]:
    out: dict[str, str] = {}
    for line in REASONS.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        route, _, rest = line.partition("\t")
        reason = rest.partition("\t")[0]
        assert len(reason.strip()) >= 20, (
            f"route-access-public.tsv: say why {route} is open"
        )
        assert route not in out, f"route-access-public.tsv: {route} twice"
        out[route] = reason.strip()
    return out


# Open writes that still wait for the robot check. Only goes down.
SOON_CEILING = 0


def read_bot_answers() -> dict[str, str]:
    """The third column: route -> "checked" | "soon: <why>" | "no: <why>"."""
    out: dict[str, str] = {}
    for line in REASONS.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#"):
            cells = line.split("\t")
            out[cells[0]] = cells[2].strip() if len(cells) > 2 else ""
    return out


def bot_answer_problems(answers: dict[str, str], checked: set[str]) -> list[str]:
    """`checked` = the open writes whose handler really calls require_human."""
    problems = []
    for route, answer in sorted(answers.items()):
        kind, _, why = answer.partition(":")
        if kind == "bots checked":
            if route not in checked:
                problems.append(f"{route}: says checked, no require_human call")
        elif route in checked:
            problems.append(f'{route}: calls require_human, write "bots checked"')
        elif kind not in ("bots soon", "bots no") or len(why.strip()) < 10:
            problems.append(f"{route}: no answer to what stops a robot")
    return problems


def routes_calling_require_human() -> set[str]:
    """Read from the source of the mounted handler: only a request with a
    secret set could show it at run time, and each route needs its own valid
    body (tests/test_meh4467_human_check.py does that for the checked ones)."""
    import ast  # noqa: PLC0415
    import inspect  # noqa: PLC0415
    import textwrap  # noqa: PLC0415

    out = set()
    for key, route in mounted_routes().items():
        handler = inspect.unwrap(route.endpoint)
        tree = ast.parse(textwrap.dedent(inspect.getsource(handler)))
        if any(
            isinstance(n, ast.Call)
            # called here, or handed to a thread: asyncio.to_thread(require_human, …)
            and any(
                isinstance(part, ast.Name) and part.id == "require_human"
                for part in [n.func, *n.args]
            )
            for n in ast.walk(tree)
        ):
            out.add(f"{key[0]} {key[1]}")
    return out


_STATED_LIMIT = re.compile(r"\b(\d+)/(minute|hour|day)\b")
_REAL_LIMIT = re.compile(r"\b(\d+) per 1 (minute|hour|day)\b")


def stated_limit_problems(reasons: dict[str, str], rows: list[dict]) -> list[str]:
    """A reason that quotes a limit quotes the one the route has (MEH-4467:
    the menu-import row said 4 an hour, the code allows 8)."""
    real = {
        f"{r['method']} {r['path']}": set(_REAL_LIMIT.findall(r["limits"]))
        for r in rows
    }
    return [
        f"{route}: the reason says {n}/{unit}, the route does not"
        for route, reason in sorted(reasons.items())
        for n, unit in _STATED_LIMIT.findall(reason)
        if (n, unit) not in real.get(route, set())
    ]


def render(rows: list[dict]) -> str:
    counts = Counter(r["access"] for r in rows)
    order = [label for _, label in LEVELS] + [PUBLIC]
    lines = [
        BEGIN,
        "",
        f"{len(rows)} routes. "
        + " · ".join(f"{label}: {counts[label]}" for label in order if counts[label]),
        "",
        "| method | path | who may call | rate limit |",
        "|---|---|---|---|",
    ]
    lines += [
        f"| {r['method']} | `{r['path']}` | {r['access']} | {r['limits']} |"
        for r in rows
    ]
    lines += ["", END]
    return "\n".join(lines) + "\n"


@pytest.fixture(scope="module")
def rows() -> list[dict]:
    return access_rows()


def test_the_map_matches_the_app(rows: list[dict]) -> None:
    text = DOC.read_text(encoding="utf-8")
    head, _, rest = text.partition(BEGIN)
    _, _, tail = rest.partition(END + "\n")
    want = head + render(rows) + tail
    if os.environ.get("UPDATE_ROUTE_ACCESS") == "1":
        DOC.write_text(want, encoding="utf-8")
        return
    assert text == want, (
        "docs/ROUTE_ACCESS.md is out of date with the mounted app. Regenerate:\n"
        "  UPDATE_ROUTE_ACCESS=1 pytest tests/test_meh4454_route_access_map.py"
    )


def test_every_open_write_has_a_reason(rows: list[dict]) -> None:
    reasons = read_reasons()
    missing = sorted(open_writes(rows) - set(reasons))
    stale = sorted(set(reasons) - open_writes(rows))
    assert not missing, (
        "A route anyone may call writes, and docs/route-access-public.tsv gives "
        "no reason. Either put it behind a sign-in dependency, or add a row "
        f"saying why it is open: {missing}"
    )
    assert not stale, (
        f"route-access-public.tsv names routes that are not open writes: {stale}"
    )


def test_every_open_write_says_what_stops_a_robot() -> None:
    answers = read_bot_answers()
    checked = routes_calling_require_human()
    # Control: a walk that found nothing would pass everything else.
    assert "POST /contact" in checked
    problems = bot_answer_problems(answers, checked)
    assert not problems, (
        "docs/route-access-public.tsv, third column. Can a robot fill this "
        "route, send messages through it or spend a budget? Then call "
        'require_human (app/services/human_check.py) and write "bots checked". '
        f'Otherwise "bots no: <why>": {problems}'
    )
    soon = [r for r, a in answers.items() if a.startswith("bots soon")]
    assert len(soon) <= SOON_CEILING, (
        f"{len(soon)} routes wait for the robot check, the ceiling is "
        f"{SOON_CEILING} and only goes down: protect the new one now"
    )


def test_the_robot_answers_are_really_read() -> None:
    good = {"POST /a": "bots checked", "POST /b": "bots no: reads only, no cost"}
    assert bot_answer_problems(good, {"POST /a"}) == []
    assert len(bot_answer_problems({"POST /a": ""}, set())) == 1
    assert len(bot_answer_problems({"POST /a": "bots no:"}, set())) == 1
    assert len(bot_answer_problems({"POST /a": "bots checked"}, set())) == 1
    assert len(bot_answer_problems({"POST /b": good["POST /b"]}, {"POST /b"})) == 1


def test_a_reason_quotes_the_limit_the_route_really_has(rows: list[dict]) -> None:
    reasons = read_reasons()
    # Control: the reasons do quote limits, and a wrong one is caught.
    assert sum(bool(_STATED_LIMIT.search(r)) for r in reasons.values()) >= 10
    contact = [r for r in rows if r["path"] == "/contact" and r["method"] == "POST"]
    assert stated_limit_problems({"POST /contact": "form; 999/hour per IP"}, contact)
    assert stated_limit_problems(reasons, rows) == []


def test_the_levels_are_read_from_the_whole_dependency_tree(rows: list[dict]) -> None:
    by_key = {(r["method"], r["path"]): r["access"] for r in rows}
    # Anchors from this repo: an admin route, an owner route, a public read.
    assert by_key[("GET", "/admin/audit-log")] == "admin"
    assert by_key[("GET", "/auth/me")] == "signed in"
    assert by_key[("GET", "/categories")] == PUBLIC
    assert any(a == "business owner" for a in by_key.values())


def test_level_of_takes_the_strongest_dependency() -> None:
    assert level_of({"get_current_user", "require_admin"}) == "admin"
    assert level_of({"get_current_user", "require_producer"}) == "business owner"
    assert level_of({"get_db"}) == PUBLIC
