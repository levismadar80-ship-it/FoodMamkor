"""MEH-4821 — the assistant names the prices of the price list in force.

Sapir 01/01/2027: someone who asks what it costs wants a number, not a link.
Fails when a number in the chat's text is not the price list's own, when the
bag fee shows while surprise bags are closed, or when the model is no longer
told to leave a business's own sum to the price page.
"""

from __future__ import annotations

import re
from dataclasses import replace

import pytest

from app.constants import UNPAID_SETTLE_DAYS
from app.pricing import SUBSCRIPTION_BLOCKERS, current_price_list
from app.services import chat_shared
from app.services.chat_site_knowledge import price_section

ODD = replace(
    current_price_list(),
    subscription_monthly_agorot=6150,
    subscription_yearly_agorot=123400,
    paid_booking_percent=7.5,
    subscriber_booking_percent=4.5,
    threshold_paid_bookings_agorot=81000,
    min_charge_agorot=2300,
    notice_days=67,
    dispute_days=17,
    price_change_notice_days=71,
    launch_joiner_months=13,
    trial_days=91,
    rescue_bag_fee_agorot=850,
    subscriber_bag_fee_agorot=350,
)
# «0»: «עכשיו: 0 ₪», the launch. Days to settle a bill are not on the list.
ODD_NUMBERS = {
    "61.50",
    "1,234",
    "7.5",
    "4.5",
    "810",
    "23",
    "67",
    "13",
    "91",
    "17",
    "71",
    "0",
    str(UNPAID_SETTLE_DAYS),
}


def _numbers(text: str) -> set[str]:
    return set(re.findall(r"\d[\d,.]*\d|\d", text))


def test_every_number_comes_from_the_price_list() -> None:
    # Equality, not «contains»: a typed number would be left over.
    assert (
        _numbers(price_section(ODD, bags_on=False, subscription_sold=False))
        == ODD_NUMBERS
    )
    assert _numbers(
        price_section(ODD, bags_on=True, subscription_sold=False)
    ) == ODD_NUMBERS | {"8.50", "3.50"}


@pytest.mark.parametrize(
    "said",
    [
        "נודיע 67 יום מראש, בכתב",
        "13 חודשי התשלום הראשונים: 4.5%",
        "בלי מנוי 7.5%, עם מנוי 4.5%",
        "61.50 ₪ לחודש, או 1,234 ₪ לשנה",
        "יש 17 יום מקבלת הסיכום",
        "אם המחירון משתנה: נודיע 71 יום מראש",
        "91 הימים הראשונים בלי עמלה",
        "העמלה רק על מה שמעבר ל-810 ₪ בחודש",
        "עמלה, רק מעבר ל-810 ₪ בחודש",
        "חיוב נמוך מ-23 ₪",
        "8.50 ₪ לסל הפתעה שנאסף",
        "בלי מנוי: 8.50 ₪ לסל הפתעה שנאסף",
        "על סל הפתעה: בלי מנוי 8.50 ₪, עם מנוי 3.50 ₪",
        "על סל הפתעה העמלה היא 3.50 ₪",
        "ב-4.5% הם רק למי שמצטרף עכשיו, בתקופת ההשקה",
        "מקבל 91 ימים בלי עמלה, ואז משלם את המחיר הרגיל",
        # Two rules a right number does not show (pricing.fees_above_threshold,
        # docs/PRICING.md «חיוב קטן»).
        "רק אם ההזמנות שנספרו לפני הסל באותו חודש כבר הגיעו ל-810 ₪",
        "סל שבעצמו מעביר את הסכום מעל 810 ₪ לא משלם עמלה",
        "בית עסק שעזב לפני שהסכום הגיע לשם לא משלם אותו",
    ],
)
def test_each_number_stands_in_its_own_sentence(said: str) -> None:
    # The set above cannot see two numbers that changed places.
    # The price page puts a no-break space before «₪».
    text = price_section(ODD, bags_on=True, subscription_sold=False)
    assert said in text.replace("\u00a0", " ")


@pytest.mark.parametrize("bags_on", [False, True])
def test_bags_are_named_only_while_they_are_open(bags_on: bool) -> None:
    assert (
        "סל הפתעה" in price_section(ODD, bags_on=bags_on, subscription_sold=False)
    ) is bags_on


@pytest.mark.parametrize("sold", [False, True])
def test_a_subscription_nobody_can_buy_yet_is_not_offered(sold: bool) -> None:
    text = price_section(ODD, bags_on=False, subscription_sold=sold)
    assert ("אי אפשר עדיין לקנות מנוי" in text) is not sold


def test_the_prompt_carries_todays_prices_and_no_rule_against_them() -> None:
    prompt = chat_shared._base_system_prompt()
    assert (
        price_section(
            current_price_list(),
            bags_on=False,
            subscription_sold=not SUBSCRIPTION_BLOCKERS,
        )
        in prompt
    )
    assert "אל תנקבי במחירים" not in prompt
    assert "אל תחשבי סכום לבית עסק מסוים" in prompt


@pytest.mark.parametrize("bags", [None, "סלי הפתעה"])
def test_the_prompt_names_bag_fees_only_while_bags_are_open(
    monkeypatch: pytest.MonkeyPatch, bags: str | None
) -> None:
    monkeypatch.setattr(chat_shared, "_rescue_knowledge", lambda: bags)
    assert ("לסל הפתעה שנאסף" in chat_shared._base_system_prompt()) is (bags is not None)
