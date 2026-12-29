"""MEH-4896 — every API route a business can use has a place in the tool list.

Orders, customers, the month summary and product discounts shipped without one,
because the only guard read the edit folder. Each route needs a row in
frontend/__tests__/fixtures/owner-surface-tools.tsv: a tool id of
frontend/lib/business-features.js, or ``none: <why>``. That the id is real is
checked in BusinessFeaturesRegistry.test.js. It lives here, not there, because a
backend-only PR does not run the frontend tests.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ROWS_FILE = ROOT / "frontend/__tests__/fixtures/owner-surface-tools.tsv"
OTHER_AUDIENCES = ("/admin", "/auth", "/users", "/oauth", "/webhook", "/mcp")
METHODS = ("get", "post", "put", "patch", "delete")


def _surface(paths: dict) -> set[str]:
    """Every /producers/me route; elsewhere, every write and every signed-in read."""
    return {
        f"{method.upper()} {route}"
        for route, operations in paths.items()
        for method in METHODS
        if method in operations
        and (
            route.startswith("/producers/me")
            or (
                not route.startswith(OTHER_AUDIENCES)
                and (method != "get" or operations[method].get("security"))
            )
        )
    }


def _paths() -> dict:
    return json.loads((ROOT / "backend/openapi.json").read_text())["paths"]


def _listed() -> list[str]:
    lines = ROWS_FILE.read_text().splitlines()
    return [ln.split("\t")[0] for ln in lines if ln and not ln.startswith("#")]


def test_every_owner_route_has_a_row():
    missing = sorted(_surface(_paths()) - set(_listed()))
    assert not missing, (
        f"add a row to {ROWS_FILE.relative_to(ROOT)} (a new tool also needs a place "
        f"in frontend/lib/business-features.js): {missing}"
    )


def test_no_row_is_stale_or_listed_twice():
    listed = _listed()
    assert not sorted(set(listed) - _surface(_paths()))
    assert len(set(listed)) == len(listed)


def test_control_new_routes():
    signed_in = {"security": [{"x": []}]}
    grown = _surface(
        {
            "/producers/me/new": {"get": {}, "post": {}},
            "/things/mine": {"get": signed_in},
            "/things": {"get": {}},
            "/admin/new": {"post": signed_in},
        }
    )
    assert grown == {
        "GET /producers/me/new",
        "POST /producers/me/new",
        "GET /things/mine",
    }
