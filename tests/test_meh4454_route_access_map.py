"""MEH-4454 — docs/ROUTE_ACCESS.md: who may call each API path, made from the app.

The map is read from the MOUNTED app (`scripts/audit_public_endpoints.py`
`inventory`, MEH-1979: a file walk invents routes that are never served), with
each route's whole dependency tree, so a sign-in check added deep inside a
dependency counts.

Two checks:
  1. the doc equals what the app serves — a route added, removed or whose
     access changed shows up in the PR diff of the doc;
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


def access_rows() -> list[dict]:
    """One row per (method, path): the inventory's rows, plus the access
    level read from every dependency name of the route."""
    from fastapi.routing import APIRoute  # noqa: PLC0415

    audit = _audit()
    app = audit._load_app()
    deps: dict[tuple[str, str], set[str]] = {}

    def collect(route, prefix: str = "") -> None:
        if type(route).__name__ == "_IncludedRouter":
            ctx = route.include_context
            for sub in route.original_router.routes:
                collect(sub, prefix + (getattr(ctx, "prefix", "") or ""))
            return
        if isinstance(route, APIRoute):
            names = set(audit._auth_deps_of(route))
            for method in route.methods - {"HEAD", "OPTIONS"}:
                deps[(method, prefix + route.path)] = names

    for route in app.routes:
        collect(route)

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
        route, _, reason = line.partition("\t")
        assert len(reason.strip()) >= 20, (
            f"route-access-public.tsv: say why {route} is open"
        )
        assert route not in out, f"route-access-public.tsv: {route} twice"
        out[route] = reason.strip()
    return out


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
