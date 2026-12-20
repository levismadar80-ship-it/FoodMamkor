"""Every signed-in write route with an id in its path uses the caller.

security.md «IDOR ownership checks»: every mutation of a resource checks that
it belongs to the caller, or that the caller is an admin. Until this file each
route was tested on its own, and `tests/test_meh4454_route_access_map.py`
says in its docstring that it does not check ownership. A new route that took
an id from the path and never looked at who is calling passed every check.

This test reads the MOUNTED app (the same walk as the access map, MEH-1979:
a file walk invents routes), and for every route that

  - writes (POST / PUT / PATCH / DELETE),
  - needs a sign-in (get_current_user under any wrapper) and is not admin-only,
  - has a `{param}` in its full path,

asks for one of two signals:

  1. the handler compares the caller, or passes the caller to a call
     (`row.owner_id != user.id`, `_own_producer(db, user, ...)`), or
  2. the route has a dependency that takes both a path param and the caller
     (an ownership dependency, e.g. `Depends(_owned_location)`).

A route with neither fails, unless it is in EXEMPT with a reason.

What this does NOT prove: that the comparison is the right one. It is a floor
(the handler at least looks at who is calling), not a proof of a correct
check; each route's own tests still own that. Not covered: an id that comes in
the request body instead of the path, and routes open to anyone (those have
their own reason list, docs/route-access-public.tsv). Also out of scope:
routes signed in only optionally (get_current_user_optional / _lenient,
e.g. guest checkout), and the body of an ownership dependency, which is
trusted once found (require_order_access and friends have their own tests).
A role or flag read (`user.role == ...`) and passing the caller to a log,
format or notify call do not count as a signal.

Measured when written (20/12/2026): 78 such routes, 0 without a signal.
"""

from __future__ import annotations

import ast
import importlib.util
import inspect
import re
import textwrap
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]

WRITE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
USER_DEPS = {"get_current_user", "require_producer", "require_verified_producer"}
ADMIN_DEPS = {"require_admin", "get_current_admin"}

# "METHOD /full/path" -> why this route may skip the caller (20+ chars).
EXEMPT: dict[str, str] = {}

MIN_ROUTES = 70  # measured 78 on 20/12; fewer means the walk broke


def _audit():
    spec = importlib.util.spec_from_file_location(
        "audit_public_endpoints", REPO / "scripts" / "audit_public_endpoints.py"
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _names(dep, acc: set[str]) -> set[str]:
    for sub in dep.dependencies:
        if sub.call is not None:
            acc.add(getattr(sub.call, "__name__", ""))
        _names(sub, acc)
    return acc


def _caller_params(dependant) -> list[str]:
    """Handler parameters whose dependency tree reaches a sign-in dependency."""
    out = []
    for sub in dependant.dependencies:
        tree = _names(sub, {getattr(sub.call, "__name__", "")})
        if tree & USER_DEPS and sub.name:
            out.append(sub.name)
    return out


def _ownership_dep(dependant) -> str | None:
    """A dependency at any depth that takes a path param and the caller."""
    for sub in dependant.dependencies:
        if sub.path_params and (_names(sub, set()) & USER_DEPS):
            return getattr(sub.call, "__name__", "?")
        found = _ownership_dep(sub)
        if found:
            return found
    return None


# Calls that take the caller only to log, format or notify: passing the
# caller to one of these is not an ownership check (review, 20/12).
SIDE_CHANNEL = re.compile(
    r"^(str|repr|print|format|len|log\w*|logger|track\w*|capture\w*|emit\w*|"
    r"send\w*|notify\w*|audit\w*|info|debug|warning|error|exception)$"
)


def _is_flag(attr: str) -> bool:
    return attr == "role" or attr.startswith("is_") or attr.endswith("_verified")


def _call_name(func) -> str:
    if isinstance(func, ast.Attribute):
        return func.attr
    return getattr(func, "id", "")


def _is_side_channel(func) -> bool:
    return bool(SIDE_CHANNEL.match(_call_name(func)))


def _only_flag_reads(node, name: str) -> bool:
    """True when every use of `name` inside `node` is `name.<flag>`."""
    uses = [n for n in ast.walk(node) if isinstance(n, ast.Name) and n.id == name]
    flags = [
        n
        for n in ast.walk(node)
        if isinstance(n, ast.Attribute)
        and isinstance(n.value, ast.Name)
        and n.value.id == name
        and _is_flag(n.attr)
    ]
    return len(uses) == len(flags)


def _compares_or_passes(fn, params: list[str]) -> bool:
    try:
        src = textwrap.dedent(inspect.getsource(inspect.unwrap(fn)))
    except (OSError, TypeError):
        return False
    func = ast.parse(src).body[0]

    def mentions(node) -> bool:
        # A role or flag read (`user.role == "admin"`, `user.is_active`) says
        # nothing about whose row this is, so it does not count.
        for n in ast.walk(node):
            if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name):
                if n.value.id in params and _is_flag(n.attr):
                    continue
            if isinstance(n, ast.Name) and n.id in params:
                if not _only_flag_reads(node, n.id):
                    return True
        return False

    for stmt in func.body:
        for node in ast.walk(stmt):
            if isinstance(node, ast.Compare) and mentions(node):
                return True
            if isinstance(node, ast.Call) and not _is_side_channel(node.func):
                args = list(node.args) + [kw.value for kw in node.keywords]
                if any(mentions(a) for a in args):
                    return True
    return False


def classify(path: str, route) -> str | None:
    """None when the route is not in scope; else 'ok' or 'missing'."""
    if not (set(route.methods) & WRITE_METHODS):
        return None
    tree = _names(route.dependant, set())
    if tree & ADMIN_DEPS or not (tree & USER_DEPS):
        return None
    if not re.search(r"\{[^}]+\}", path):
        return None
    if _ownership_dep(route.dependant):
        return "ok"
    if _compares_or_passes(route.endpoint, _caller_params(route.dependant)):
        return "ok"
    return "missing"


def mounted_routes(app) -> list[tuple[str, object]]:
    from fastapi.routing import APIRoute  # noqa: PLC0415

    out: list[tuple[str, object]] = []

    def collect(route, prefix: str = "") -> None:
        if type(route).__name__ == "_IncludedRouter":
            ctx = route.include_context
            for sub in route.original_router.routes:
                collect(sub, prefix + (getattr(ctx, "prefix", "") or ""))
            return
        if isinstance(route, APIRoute):
            out.append((prefix + route.path, route))

    for route in app.routes:
        collect(route)
    return out


def _key(path: str, route) -> str:
    return f"{sorted(set(route.methods) & WRITE_METHODS)[0]} {path}"


@pytest.fixture(scope="module")
def results() -> dict[str, str]:
    app = _audit()._load_app()
    out = {}
    for path, route in mounted_routes(app):
        verdict = classify(path, route)
        if verdict:
            out[_key(path, route)] = verdict
    return out


def test_classifier_discriminates():
    """Control first: the classifier tells the three shapes apart, using the
    app's real sign-in dependency, before its silence on the app means
    anything."""
    from fastapi import Depends, FastAPI  # noqa: PLC0415

    from app.auth import get_current_user  # noqa: PLC0415

    toy = FastAPI()

    @toy.patch("/things/{thing_id}")
    def ignores_caller(thing_id: int, user=Depends(get_current_user)):  # noqa: ARG001
        return {"id": thing_id}

    @toy.patch("/mine/{thing_id}")
    def checks_caller(thing_id: int, user=Depends(get_current_user)):
        if thing_id != user.id:
            raise ValueError
        return {}

    @toy.patch("/role/{thing_id}")
    def checks_role_only(thing_id: int, user=Depends(get_current_user)):
        if user.role == "banned":
            raise ValueError
        return {"id": thing_id}

    @toy.patch("/logged/{thing_id}")
    def logs_caller_only(thing_id: int, user=Depends(get_current_user)):
        print(str(user.id))
        return {"id": thing_id}

    def owned_thing(thing_id: int, user=Depends(get_current_user)):
        return (thing_id, user)

    @toy.delete("/owned/{thing_id}")
    def via_dependency(thing=Depends(owned_thing)):
        return {"t": thing}

    got = {path: classify(path, r) for path, r in mounted_routes(toy)}
    assert got == {
        "/things/{thing_id}": "missing",
        "/mine/{thing_id}": "ok",
        "/role/{thing_id}": "missing",
        "/logged/{thing_id}": "missing",
        "/owned/{thing_id}": "ok",
    }, got


def test_real_route_anchor(results):
    # MEH-2910: the recipe PATCH checks the recipe is the caller's own.
    assert results.get("PATCH /producers/me/recipes/{recipe_id}") == "ok", results


def test_walk_is_not_empty(results):
    assert len(results) >= MIN_ROUTES, (
        f"only {len(results)} signed-in write routes with a path id were found; "
        "the walk is broken (a silent empty walk would pass every route)"
    )


def test_every_write_route_uses_the_caller(results):
    missing = sorted(
        k for k, v in results.items() if v == "missing" and k not in EXEMPT
    )
    assert not missing, (
        "These signed-in write routes take an id from the path but never compare "
        "or pass the caller, so any signed-in user may change someone else's row "
        "(security.md, IDOR). Add the ownership check, or put the route in "
        "EXEMPT with a reason:\n  " + "\n  ".join(missing)
    )


def test_exempt_entries_are_live_and_explained(results):
    for route, reason in EXEMPT.items():
        assert len(reason.strip()) >= 20, f"EXEMPT: say why {route} skips the caller"
        assert results.get(route) == "missing", (
            f"EXEMPT lists {route}, which is gone or now uses the caller: remove it"
        )
