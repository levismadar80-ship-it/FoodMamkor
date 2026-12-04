"""MEH-3691 (04/12) — one rule for every way of buying, held over the WHOLE app.

Surprise bags shipped without the «no buying from your own business» check
because the check lived in each flow and the tests named only the flows that
existed on 22/11. This walks every write route a customer can call that names
a business (in its path or its body) and fails on one that is not listed in
services/own_business.BUYER_ROUTES, with either REFUSES or a reason.

Shown red (PR body): drop ("POST", "/rescue/orders") from BUYER_ROUTES →
test_every_route_that_names_a_business_is_listed names it.
"""

import importlib.util
import inspect
import os
import re
import sys
from pathlib import Path

from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT / "backend"))
os.environ.setdefault("ENV", "test")

# REUSES: tests/test_meh3022_resource_caps.py:38 — load the route collector.
_SPEC = importlib.util.spec_from_file_location(
    "action_map", ROOT / "scripts" / "release" / "action_map.py"
)
am = importlib.util.module_from_spec(_SPEC)
sys.modules.setdefault("action_map", am)
_SPEC.loader.exec_module(am)

from app.services.own_business import BUYER_ROUTES, REFUSES  # noqa: E402

_WRITE = {"POST", "PUT", "PATCH"}
_TARGETS = {"producer_id", "product_id", "group_buy_id", "event_id", "experience_id", "offer_id"}

# Each REFUSES route and the test that shows an owner refused on it.
_PROOF = {
    ("POST", "/product-orders"): "test_meh3691_no_self_buying.py::test_an_owner_cannot_order_from_her_own_business",
    ("POST", "/group-buys/{group_buy_id}/commit"): "test_meh3691_no_self_buying.py::test_an_owner_cannot_join_her_own_group_buy",
    ("POST", "/group-buys/{group_buy_id}/waitlist"): "test_meh3691_no_self_buying.py::test_an_owner_cannot_wait_for_a_place_in_her_own_group",
    ("POST", "/rescue/orders"): "test_meh3691_no_self_bag.py::test_an_owner_cannot_reserve_her_own_bag",
}


def _body_fields(fn) -> set[str]:
    fields: set[str] = set()
    for param in inspect.signature(fn).parameters.values():
        ann = param.annotation
        if isinstance(ann, type) and issubclass(ann, BaseModel):
            fields |= set(ann.model_fields)
    return fields


def routes_naming_a_business() -> set[tuple[str, str]]:
    found: set[tuple[str, str]] = set()
    for r in am.collect_routes(am.load_app()):
        if r.actor in ("admin", "business"):
            continue
        targets = set(re.findall(r"{(\w+)}", r.path)) | _body_fields(r.endpoint)
        if not targets & _TARGETS:
            continue
        for method in set(r.methods) & _WRITE:
            found.add((method, r.path))
    return found


def test_control_the_walk_finds_the_known_buying_routes():
    """If the collector or the filter broke, every other assertion is void."""
    found = routes_naming_a_business()
    assert ("POST", "/product-orders") in found  # producer_id in the body
    assert ("POST", "/rescue/orders") in found  # offer_id in the body
    assert ("POST", "/group-buys/{group_buy_id}/commit") in found  # in the path
    assert ("POST", "/auth/login") not in found


def test_every_route_that_names_a_business_is_listed():
    missing = sorted(routes_naming_a_business() - set(BUYER_ROUTES))
    assert not missing, (
        "A route a customer can call names a business but is not in "
        "services/own_business.BUYER_ROUTES. If it buys, refuse the owner "
        f"with refuse_own_business and add a test; else give the reason: {missing}"
    )


def test_no_listed_route_is_gone():
    stale = sorted(set(BUYER_ROUTES) - routes_naming_a_business())
    assert not stale, f"BUYER_ROUTES lists routes that no longer exist: {stale}"


def test_every_refusing_route_has_a_test_that_shows_it():
    refusing = {k for k, v in BUYER_ROUTES.items() if v == REFUSES}
    assert refusing == set(_PROOF), "a REFUSES route has no proof test named here"
    for ref in _PROOF.values():
        path, name = ref.split("::")
        source = (ROOT / "tests" / path).read_text(encoding="utf-8")
        assert f"def {name}(" in source, f"{ref} does not exist"
