"""MEH-3180: no subscription is sold while pricing.SUBSCRIPTION_BLOCKERS lists
what selling one still lacks (cancelling it, a year that is over).

Charging starts with the commission alone, so these lines do not hold the
switch: they hold the sale, in the choice, in the emails and in the route.
"""

from datetime import timedelta

import pytest

from app import pricing
from app.models.billing_accounts import BillingTrack
from app.services import billing_notice, billing_track
from test_meh3180_billing_notice import (  # noqa: F401 — the same business, clock and mailbox
    FIRST_DAY,
    LAST_DAY,
    account,
    admin,
    choose,
    clock,
    later_joiner,
    mail,
    notices_open,
    owner,
    send,
)


def test_the_subscription_lines_hold_the_sale_and_not_the_switch():
    assert pricing.SUBSCRIPTION_BLOCKERS
    assert not set(pricing.SUBSCRIPTION_BLOCKERS) & set(pricing.SWITCH_ON_BLOCKERS)


@pytest.mark.parametrize("track", ["monthly", "yearly"])
def test_a_subscription_is_refused_and_the_commission_is_taken(
    client,
    db,
    admin,
    owner,
    notices_open,
    later_joiner,
    track,  # noqa: F811
):
    send(client, admin, owner)
    view = account(client, owner)
    assert (view["offered"], view["reduced_rate"]) == (["commission"], False)
    refused = choose(client, owner, track)
    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "billing_track_not_offered"
    assert db.query(BillingTrack).count() == 0
    assert choose(client, owner, "commission").status_code == 200


def test_a_stopped_business_is_not_sold_one_either(
    client,
    db,
    admin,
    owner,
    notices_open,
    later_joiner,
    clock,  # noqa: F811
):
    send(client, admin, owner)
    clock(FIRST_DAY + timedelta(days=3))
    assert account(client, owner)["offered"] == ["commission"]
    assert choose(client, owner, "yearly").status_code == 409
    assert choose(client, owner, "commission").status_code == 200


def test_no_email_offers_one():
    prices = pricing.price_list_on(FIRST_DAY)
    bodies = [
        billing_notice.build_notice_email("א", LAST_DAY, prices, joiner=False)[1],
        billing_notice.build_joiner_end_email("א", LAST_DAY, prices, 12, prices)[1],
        billing_notice.build_reminder_email("א", LAST_DAY, None, prices, joiner=False)[
            1
        ],
    ]
    for body in bodies:
        assert "בלי מנוי: עמלה של" in body
        assert "מנוי חודשי" not in body and "מנוי שנתי" not in body


def test_both_kinds_are_offered_once_the_list_is_empty(monkeypatch):
    monkeypatch.setattr(pricing, "SUBSCRIPTION_BLOCKERS", ())
    assert billing_track.offered_tracks(reduced=False) == billing_track.OFFERED_TRACKS
    assert billing_track.offered_tracks(reduced=True) == ("commission",)


def test_texts_that_offer_a_subscription_hold_the_switch_while_none_is_sold():
    """The terms, the price page and the emails speak of choosing a
    subscription. The day charging starts, that has to be possible or gone."""
    line = "texts-offer-a-subscription-that-is-not-sold"
    assert (line in pricing.SWITCH_ON_BLOCKERS) is bool(pricing.SUBSCRIPTION_BLOCKERS)
