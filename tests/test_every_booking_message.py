"""MEH-4821 (Sapir 01/01/2027): every email of a booking says the booking's facts.

test_booking_message_matrix plays everything that can happen to a sign-up, a
surprise bag and a group buy, and checks who hears. This one plays the same and
reads what they hear: every sum, day and hour in an email is the one the item
has now, or the one it had a moment ago. test_one_booking_everywhere compares
the pages, the assistant and the AI apps to each other.
"""

# ruff: noqa: F811 — fixtures are injected by name.

import re
from datetime import time
from decimal import Decimal

import pytest

import app.services.email as email_module
from app.utils.clock import ISRAEL_TZ
from app.utils.money import agorot_from_shekels
from tests._sequences_common import mails  # noqa: F401 — a fixture
from tests.test_booking_message_matrix import (
    AREAS,
    CELLS,
    World,
    _send_the_queue,
    rescue_on,  # noqa: F401 — a fixture
)

HOUR = r"\b\d{1,2}:\d{2}\b"
DAY = r"(?<![\d.:])(\d{1,2})\.(\d{1,2})(?:\.(?:20)?\d{2})?(?!\d|\.\d|:)"
SUM = r"([\d,]+(?:\.\d+)?) ?₪"
# What each has to say (registration_updated says only what changed): an email with no day at all agrees with every day.
SAYS_DAY = set(
    "registration_cancelled registration_dropped registration_moved waitlist_offer"
    " registration_reminder interest_date_opened signup_cancel_confirmed"
    " group_buy_goal_reached group_buy_pickup_changed group_buy_pickup_reminder".split()
)
SAYS_HOUR = set(
    "rescue_reminder rescue_reminder_eve group_buy_goal_reached"
    " group_buy_pickup_changed group_buy_pickup_reminder".split()
)
SAYS_SUM = set(
    "registration_reminder prepay_refund rescue_reminder rescue_reminder_eve"
    " group_buy_goal_reached group_buy_pickup_reminder".split()
)


@pytest.fixture
def letters(mails, monkeypatch):
    """Every email that leaves: (its kind, its subject and its text)."""
    out, deliver = [], email_module._deliver

    def read(  # noqa: PLR0913 — the arguments of _deliver
        to, subject, body, html=None, reply_to=None, headers=None, kind=None, **more
    ):
        out.append((kind, f"{subject}\n{body}"))
        return deliver(to, subject, body, html, reply_to, headers, kind, **more)

    monkeypatch.setattr(email_module, "_deliver", read)
    return out


def _agorot(shekels):
    return agorot_from_shekels(Decimal(str(shekels)))


def _said(text):
    text = re.sub(r"https?://\S+", "", text.replace("\u200e", ""))
    return (
        {_agorot(s.replace(",", "")) for s in re.findall(SUM, text)},
        {(int(d), int(m)) for d, m in re.findall(DAY, text)},
        {h.zfill(5) for h in re.findall(HOUR, text)},
    )


def _facts(item):
    """Every sum, day and hour the item has, by column."""
    sums, days, hours = set(), set(), set()
    for name, value in ((c.key, getattr(item, c.key)) for c in item.__table__.columns):
        if (
            name in ("created_at", "updated_at")
            or value is None
            or isinstance(value, bool)
        ):
            continue
        if "price" in name and isinstance(value, (int, Decimal)):
            sums.add(value if "agorot" in name else _agorot(value))
        elif hasattr(value, "astimezone"):
            at = value.astimezone(ISRAEL_TZ)
            days.add((at.day, at.month))
            hours.add(f"{at:%H:%M}")
        elif hasattr(value, "month"):
            days.add((value.day, value.month))
        elif isinstance(value, time):
            hours.add(f"{value:%H:%M}")
        elif isinstance(value, str) and re.fullmatch(HOUR, value):
            hours.add(value.zfill(5))
    return sums, days, hours


@pytest.mark.parametrize(
    ("area", "what"), [cell for cell in CELLS if cell[0] != "delivery"]
)
def test_an_email_says_what_the_booking_is(client, db, letters, rescue_on, area, what):
    world = World(client, db, area)
    world.price = "price" if area == "event" else "price_per_person"
    was = _facts(world.item)
    model, item_id = type(world.item), world.item.id
    letters.clear()
    AREAS[area][what](world)
    db.expire_all()
    left = db.get(model, item_id)
    now = _facts(left) if left else was
    _send_the_queue(db)
    for kind, text in letters:
        sums, days, hours = _said(text)
        wrong = [said - a - b for said, a, b in zip((sums, days, hours), was, now)]
        assert not any(wrong), (kind, text)
        said = (bool(sums), bool(days), bool(hours))
        must = (kind in SAYS_SUM, kind in SAYS_DAY, kind in SAYS_HOUR)
        assert all(s or not m for s, m in zip(said, must)), (kind, text)
