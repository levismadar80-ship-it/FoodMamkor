"""MEH-4821 (Sapir 01/01/2027): a sum or a yes/no that both the server and the
site work out has one answer.

Each rule is held by a file of cases in tests/fixtures, which
frontend/__tests__/OneCalculationShared.test.js reads too. Below them: the AI
tools state the sum the customer pays, the delivery included.
"""

import json
from pathlib import Path
from types import SimpleNamespace
from uuid import UUID

import pytest

from app.data.cities import canonical_city
from app.models.product_orders import ProductOrder
from app.services import product_options
from app.services.chat_business_context import _delivers_to
from app.services.group_buy_pickup_text import is_delivery_only
from app.services.mcp_customer_orders import _offered_total
from app.services.mcp_owner_orders import _order_detail, _order_summary
from app.services.product_order_delivery import (
    DeliveryFacts,
    DeliveryRefused,
    _canonical_set,
    quote,
)
from app.services.product_order_paid import to_pay_agorot


def _cases(name: str) -> list:
    path = Path(__file__).parent / "fixtures" / name
    cases = json.loads(path.read_text(encoding="utf-8"))["cases"]
    return [pytest.param(case, id=case["name"]) for case in cases]


@pytest.mark.parametrize("case", _cases("order_to_pay_cases.json"))
def test_what_the_buyer_pays(case):
    assert to_pay_agorot(SimpleNamespace(**case)) == case["to_pay"]


@pytest.mark.parametrize("case", _cases("group_buy_delivery_only_cases.json"))
def test_a_group_with_no_pickup(case):
    notes = (case["pickup_note"], case["delivery_note"], case["fulfillment_note"])
    assert is_delivery_only(*notes) is case["delivery_only"]


@pytest.mark.parametrize("case", _cases("delivery_town_cases.json"))
def test_the_order_and_the_assistant_agree_on_a_town(case):
    city = canonical_city(case["city"])
    row = next((a for a in case["areas"] if canonical_city(a["city"]) == city), None)
    facts = DeliveryFacts(
        offers_delivery=case["offers_delivery"],
        nationwide=case["nationwide"],
        excluded_cities=_canonical_set(case["excluded"]),
        fee=case["delivery_fee"],
        free_above=None,
        has_area=row is not None,
        area_fee=row["delivery_fee"] if row else None,
    )
    try:
        fee = quote(facts, city, 10_000) // 100
    except DeliveryRefused:
        fee = None
    assert fee == case["fee"]
    business = SimpleNamespace(
        offers_delivery=case["offers_delivery"],
        delivery_nationwide=case["nationwide"],
        delivery_excluded_cities=case["excluded"],
        delivery_areas=[SimpleNamespace(**a) for a in case["areas"]],
    )
    assert _delivers_to(business, case["city"]) is case["served"]


@pytest.mark.parametrize("case", _cases("dish_option_cases.json"))
def test_a_choice_of_add_ons(case, monkeypatch):
    monkeypatch.setattr(product_options, "dish_groups", lambda _dish: case["groups"])
    ids = [UUID(i) for i in case["option_ids"]]
    try:
        extra = product_options.choose_options(None, case["size"], ids).extra_agorot
    except product_options.OptionRefused:
        extra = None
    assert extra == case["extra_agorot"]


def _delivered(**over):
    fields = {
        "id": UUID(int=1),
        "status": "confirmed",
        "estimated_total_agorot": 5600,
        "delivery_fee_agorot": 2500,
    }
    return ProductOrder(**{**fields, **over})


def test_the_owner_ai_tool_states_the_sum_with_the_delivery():
    """Its `total` was the products alone (5600) while the order page, the
    emails and the preview before sending all said 8100."""
    assert _order_summary(_delivered())["total_agorot"] == 8100


def test_a_proposed_change_is_stated_with_the_delivery_too():
    order = _delivered(status="change_proposed", proposed_total_agorot=4000)
    assert _order_detail(order)["proposal"]["total_agorot"] == 6500
    assert _offered_total(4000, 2500)["total_agorot"] == 6500


def test_a_change_of_time_only_has_no_new_sum():
    order = _delivered(status="change_proposed")
    assert _order_detail(order)["proposal"]["total_agorot"] is None
    assert _offered_total(None, 2500)["total_agorot"] is None
