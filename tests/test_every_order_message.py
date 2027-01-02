"""MEH-4821 (Sapir 01/01/2027): every message of an order says the order's facts.

test_one_order_everywhere follows the sum through the emails that leave while an
order lives. This one asks every kind of message there is, each as an email and
as a WhatsApp, and compares every sum, day and hour in it to the order. The
kinds are read from the code (`outbox.KINDS`), so a new one is asked too.
"""

import re
from datetime import timedelta

import pytest

from app import pricing
from app.models.product_orders import ProductOrder, ProductOrderNotification
from app.services import product_order_outbox as outbox
from app.services.product_order_actions import cancel_until
from app.services.product_order_actions import cutoff_hours
from app.utils.clock import ISRAEL_TZ, utc_now
from tests._test_meh3263_order_route__common import flag_on, sent  # noqa: F401
from tests.test_one_order_everywhere import _on, everywhere  # noqa: F401

# What had happened when a message of this kind leaves; the rest: confirmed.
AFTER = {
    "new_order": "pending",
    "business_reminder": "pending",
    "received": "pending",
    "buyer_cancelled": "cancelled",
    "closed": "declined",
    "closed_email": "declined",
    "review_request": "handed",
}
HOUR = r"\b\d{1,2}:\d{2}\b"
SUM = r"([\d,]+(?:\.\d+)?) ₪"


@pytest.fixture
def said(monkeypatch):
    """Every text that leaves: an email's subject and body, a template's fields."""
    out = []

    def whatsapp(_to, template, _test, others=(), on_sent=None):  # noqa: ARG001
        for one in (template, *others):
            fields = {k: str(v) for k, v in vars(one).items()}
            if total := fields.pop("total", None):
                fields["sum"] = f"{total} ₪"
            if "starts" in fields:
                fields["window"] = f"{fields['starts']}–{fields.get('ends')}"
            out.append("\n".join(fields.values()))
        return lambda: "sent"

    def mail(_to, subject, body, *_args, **_kwargs):
        out.append(f"{subject}\n{body}")
        return lambda: "sent"

    monkeypatch.setattr(outbox, "_wa", whatsapp)
    monkeypatch.setattr(outbox, "_mail", mail)
    return out


def _facts(text):
    text = text.replace("\u200e", "")
    text = re.sub(r"\S*https?://\S+|he/order/\S+", "", text)
    sums = {round(float(s.replace(",", "")) * 100) for s in re.findall(SUM, text)}
    windows = set(re.findall(rf"({HOUR})–({HOUR})", text))
    days = set(re.findall(r"(?<![\d.])(\d{1,2}\.\d{1,2})(?![\d.])", text))
    return sums, windows, set(re.findall(HOUR, text)), days


@pytest.mark.parametrize("how", [{}, {"delivery": 30}], ids=["pickup", "delivery"])
def test_every_message_says_the_order_as_it_is(
    everywhere,  # noqa: F811
    said,
    how,
    monkeypatch,
):
    monkeypatch.setattr(pricing, "BUYER_REPORTS_OPEN", True)
    at = everywhere({"qty": 3, **how})
    order_id = at.order().json()["id"]
    at.owner_does(order_id, "confirm")
    order, shop = at.db.get(ProductOrder, order_id), at.shop.producer
    shop.phone = "0501234567"
    at.buyer.email_verified = True
    # A day and hours nothing else in the order has.
    # guard-ok: five days ahead at hours set below, so the time of day is no part of it
    day = (utc_now().astimezone(ISRAEL_TZ) + timedelta(days=5)).replace(second=0)
    order.slot_start = day.replace(hour=11, minute=35, microsecond=0)
    order.slot_end = day.replace(hour=13, minute=5, microsecond=0)
    order.late_from_start = order.slot_start - timedelta(minutes=90)
    at.db.commit()

    goods = order.estimated_total_agorot
    fee = order.delivery_fee_agorot
    last = cancel_until(order, cutoff_hours(at.db, order), utc_now())
    moments = [
        m.astimezone(ISRAEL_TZ)
        for m in (order.slot_start, order.slot_end, last, order.expires_at)
    ]
    hours = {f"{m:%H:%M}" for m in moments}
    days = {f"{m.day}.{m.month}" for m in moments}
    seen = {"sum": set(), "window": set(), "day": set()}
    for kind in outbox.KINDS:
        # Only the email on a delay names the hour it replaces as well.
        was = {("10:05", "11:35")} if kind == "late_email" else set()
        order.status = AFTER.get(kind, "confirmed")
        for channel in ("whatsapp", "email"):
            row = ProductOrderNotification(kind=kind, channel=channel)
            said.clear()
            made = outbox._compose(at.db, row, order, shop, utc_now())
            assert isinstance(made, outbox._Message), (kind, channel, made)
            assert said, (kind, channel)
            for text in said:
                sums, windows, at_hours, on_days = _facts(text)
                assert sums <= {goods, fee, goods + fee}, (kind, channel, text)
                assert windows <= {("11:35", "13:05")} | was, (kind, channel, text)
                assert at_hours <= hours | {h for w in was for h in w}, (
                    kind,
                    channel,
                    text,
                )
                assert on_days <= days, (kind, channel, text)
                for name, found in (
                    ("sum", goods + fee in sums),
                    ("window", windows),
                    ("day", on_days),
                ):
                    if found:
                        seen[name].add(kind)
    # The ones that have to say it: an empty message agrees with everything.
    told = {"new_order", "received", "confirmed", "ready_email"}
    assert told | {"items_removed"} <= seen["sum"]
    assert told | {"day_before", "day_of", "ready", "late_email"} <= seen["window"]
    assert told | {"items_removed", "expired", "closed_email"} <= seen["day"]
