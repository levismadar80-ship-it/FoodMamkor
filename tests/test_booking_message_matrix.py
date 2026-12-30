"""Everything that happens to a sign-up, a surprise bag, a group buy or the
delivery waiting list, played against one person in every status, and exactly
which emails each of them and the business got (Refs MEH-4467).

The order twin is test_order_message_matrix.py. booking_message_register.py
holds the answers: an empty row is a decision with its reason, not an
oversight. A changed answer fails here, whichever way it changed.
"""

# ruff: noqa: F811 — fixtures are injected by name.

from datetime import timedelta

import pytest
from fastapi import BackgroundTasks

from app.models.models import (
    DeliveryArea,
    Event,
    GroupBuyCommit,
    GroupBuyWaitlist,
    ProducerLocation,
    Registration,
    User,
)
from app.models.rescue import RescueOffer, RescueOrder
from app.services import (
    delivery_waitlist,
    group_buy_closing,
    group_buy_expiry,
    group_buy_pickup_reminder,
    registration_reminders,
    rescue_reminders,
)
from app.services.blocked_customer_orders import cancel_open
from app.services.user_deletion import delete_user_and_data
from app.utils.clock import israel_day_start, israel_today, utc_now
from tests._sequences_common import mails  # noqa: F401 — a fixture
from tests.booking_message_matrix_answers import HEARD, OVER, PEOPLE
from tests.booking_message_register import Gap
from tests.conftest import auth_header, make_user
from tests.test_meh3227_delist_cascade import _business, _event, _experience
from tests.test_meh3610_group_buy_bag_parity import _make_group_buy
from tests.test_rescue import _seed_offer, rescue_on  # noqa: F401

SIGNUP = ("registered", "waitlisted", "interested", "cancelled")
BAG = ("reserved", "handed", "no_show", "cancelled")
GROUP = ("joined", "joined too", "waiting", "left")


def _at(who):
    return f"{who.replace(' ', '-').replace('_', '-')}@seq.example.com"


def _account(db, who):
    return make_user(db, email=_at(who), email_verified=True)


class World:
    """One business, one thing it offers, one person in every status."""

    def __init__(self, client, db, area):
        self.client, self.db, self.area = client, db, area
        self.shop, self.owner = _business(db)
        self.shop.phone = "0521234567"
        self.owner_id, self.shop_id = self.owner.id, self.shop.id
        self.admin = make_user(db, role="admin", email="admin@seq.example.com")
        getattr(self, f"_seed_{area}")()
        db.commit()

    # ---------- the four worlds ----------

    def _seed_event(self):
        self.item = _event(self.db, self.shop, max_participants=1, price=80)
        self._sign_ups(event_id=self.item.id)

    def _seed_workshop(self):
        self.item = _experience(
            self.db, self.owner, max_participants=1, price_per_person=80
        )
        self._sign_ups(experience_id=self.item.id)

    def _sign_ups(self, **item):
        for status in SIGNUP:
            if status == "interested" and "event_id" in item:
                continue  # an event always has a date
            _account(self.db, status)
            self.db.add(
                Registration(
                    **item,
                    name="דנה כהן",
                    phone="0527654321",
                    email=_at(status),
                    cancel_token=f"tok-{status}",
                    status=status,
                )
            )

    def _seed_bag(self):
        place = ProducerLocation(
            producer_id=self.shop.id,
            kind="branch",
            is_primary=True,
            city="חיפה",
            address="הנביאים 10",
            lat=32.79,
            lng=34.98,
            location_precision="exact",
        )
        self.db.add(place)
        self.db.commit()
        self.item = _seed_offer(self.db, place, qty_left=1)
        for number, status in enumerate(BAG):
            self.db.add(
                RescueOrder(
                    offer_id=self.item.id,
                    user_id=_account(self.db, status).id,
                    qty=1,
                    pickup_code=f"123{number}",
                    status=status,
                )
            )

    def _seed_group(self, status="funded"):
        self.item = gb = _make_group_buy(
            self.db, self.shop, status=status, max_participants=2
        )
        gb.funded_notified_at = utc_now() if status == "funded" else None
        gb.pickup_starts_at = gb.deadline + timedelta(days=1)
        gb.pickup_ends_at = gb.pickup_starts_at + timedelta(hours=2)
        for who in GROUP:
            user = _account(self.db, who)
            row = {"group_buy_id": gb.id, "user_id": user.id, "quantity": 1}
            if who.startswith("joined"):
                self.db.add(GroupBuyCommit(**row))
            if who == "waiting":
                self.db.add(GroupBuyWaitlist(**row))

    def _seed_open_group(self):
        """One person short of its goal."""
        self._seed_group("open")
        self.item.min_participants = 3
        self.item.max_participants = None

    def _seed_big_group(self):
        """At its goal, also after one leaves."""
        self._seed_group()
        self.item.min_participants = 1

    def _seed_delivery(self):
        self.shop.offers_delivery = True
        self.item = self.shop
        for who in ("waiting", "waiting elsewhere"):
            city = "חיפה" if who == "waiting" else "אילת"
            delivery_waitlist.add_entry(
                self.db, self.shop, email=_at(who), city=city, user=None
            )

    # ---------- how things happen ----------

    def ask(self, method, path, user=None, body=None):
        kwargs = {"json": body} if body is not None else {}
        headers = auth_header(user or self.owner)
        r = self.client.request(method, path, headers=headers, **kwargs)
        assert r.status_code < 300, f"{method} {path}: {r.status_code} {r.text}"

    def edit(self, **body):
        path = "events" if isinstance(self.item, Event) else "experiences"
        self.ask("PUT", f"/{path}/{self.item.id}", body=body)

    def delete_item(self):
        path = "events" if isinstance(self.item, Event) else "experiences"
        self.ask("DELETE", f"/{path}/{self.item.id}")

    def signup(self, status):
        self.ask("POST", f"/registrations/tok-{status}/cancel")

    def settings(self, **body):
        self.ask("PATCH", f"/group-buys/{self.item.id}/settings", body=body)

    def group_status(self, status):
        self.ask("PATCH", f"/group-buys/{self.item.id}/status", body={"status": status})

    def person(self, who):
        return self.db.query(User).filter(User.email == _at(who)).one()

    def order(self, status):
        return (
            self.db.query(RescueOrder)
            .filter_by(offer_id=self.item.id, user_id=self.person(status).id)
            .one()
        )

    def background(self, act, *args, **kwargs):
        tasks = BackgroundTasks()
        act(*args, tasks, **kwargs)
        self.db.commit()
        for task in tasks.tasks:
            task.func(*task.args, **task.kwargs)


# ---------- what can happen, by area ----------


def _she_deletes(who):
    return lambda w: w.background(
        delete_user_and_data, w.db, w.person(who), context="test"
    )


def _we_block(who):
    return lambda w: w.background(cancel_open, w.db, w.person(who))


def _producer(action, body=None):
    return lambda w: w.ask(
        "POST", f"/admin/producers/{w.shop_id}/{action}", w.admin, body
    )


BUSINESS = {
    "the site takes the business off": _producer("toggle-status"),
    "the site rejects the business": _producer("reject", {}),
    "the site deletes the business": lambda w: w.ask(
        "DELETE", f"/admin/producers/{w.shop_id}", w.admin
    ),
    "the owner deletes her account": lambda w: w.background(
        delete_user_and_data, w.db, w.db.get(User, w.owner_id), context="test"
    ),
}


def _day(days):
    return (israel_today() + timedelta(days=days)).isoformat()


def _signup_eve(w):
    registration_reminders.send_registration_reminders(
        w.db, today=w.item.event_date - timedelta(days=1)
    )


def _signup_after(w):
    registration_reminders.send_registration_reminders(
        w.db, today=w.item.event_date + timedelta(days=1)
    )


SIGNUPS = {
    "the business cancels it": lambda w: w.edit(is_active=False),
    "the business deletes it": lambda w: w.delete_item(),
    "another date": lambda w: w.edit(event_date=_day(12)),
    "another hour": lambda w: w.edit(event_time="17:30"),
    "another town": lambda w: w.edit(city="עכו"),
    "another price": lambda w: w.edit(**{w.price: 95}),
    "another title": lambda w: w.edit(title="יום פתוח וסדנה"),
    "another text": lambda w: w.edit(description="סדנה מעשית, הפעם עם טעימות בסוף"),
    "more places": lambda w: w.edit(max_participants=2),
    "fewer places than people": lambda w: w.edit(
        max_participants=1, participants_count=1
    ),
    "sign-ups leave the site": lambda w: w.edit(registration_method="whatsapp"),
    "she cancels her place": lambda w: w.signup("registered"),
    "she leaves the waiting list": lambda w: w.signup("waitlisted"),
    "she deletes her account, holding a place": _she_deletes("registered"),
    "the site blocks her, holding a place": _we_block("registered"),
    "the evening before": _signup_eve,
    "the day after": _signup_after,
    **BUSINESS,
}


def _bag_times(w, **hours):
    offer = w.db.get(RescueOffer, w.item.id)
    for column, ahead in hours.items():
        setattr(offer, column, utc_now() + timedelta(hours=ahead))
    w.db.commit()


def _paid_ahead(w):
    """The business asks to be paid ahead, through its own link."""
    w.shop.payment_info = {
        "methods": ["bit"],
        "timing": "advance",
        "note": None,
        "link": "https://www.bitpay.co.il/app/me/ABCDEF",
    }
    w.db.commit()


def _bag_paid(w):
    path = f"/rescue/orders/{w.order('reserved').id}/paid"
    w.ask("POST", path, body={"paid": True})


def _bag_cancelled(w):
    path = f"/rescue/orders/{w.order('reserved').id}/cancel"
    w.ask("POST", path, w.person("reserved"))


def _bag_unmarked(w):
    _bag_times(w, cancel_until=-30, pickup_start=-28, pickup_end=-26)


def _bag_no_show(w):
    _bag_times(w, cancel_until=-3, pickup_start=-2, pickup_end=-1)
    w.ask("POST", f"/rescue/orders/{w.order('reserved').id}/no-show")


def _new_allergens(w):
    w.ask(
        "PUT",
        "/producers/me/rescue/typical-items",
        body={"items": ["לחם"], "allergens": ["gluten"]},
    )


def _bag_tomorrow(w, first_hour):
    """Tomorrow's bag, reserved today: whatever the hour is now, it is ahead."""
    tomorrow = israel_today() + timedelta(days=1)
    offer = w.db.get(RescueOffer, w.item.id)
    offer.date = tomorrow
    offer.pickup_start = israel_day_start(tomorrow) + timedelta(hours=first_hour)
    offer.cancel_until = offer.pickup_start - timedelta(hours=1)
    offer.pickup_end = offer.pickup_start + timedelta(hours=1)
    w.db.commit()
    return tomorrow


def _bag_morning(w):
    day = _bag_tomorrow(w, first_hour=12)
    eight = israel_day_start(day) + timedelta(hours=8)
    rescue_reminders.queue_morning_reminders(w.db, today=day, now=eight)


def _bag_evening(w):
    today = _bag_tomorrow(w, first_hour=6) - timedelta(days=1)
    rescue_reminders.queue_evening_reminders(w.db, today=today, now=utc_now())


BAGS = {
    "the business cancels the offer": lambda w: w.ask(
        "POST", f"/rescue/offers/{w.item.id}/cancel"
    ),
    "another list of allergens": _new_allergens,
    "she cancels": _bag_cancelled,
    "she cancels a bag she paid for ahead": lambda w: (
        _paid_ahead(w),
        _bag_cancelled(w),
    ),
    "the business hands it over": lambda w: w.ask(
        "POST", f"/rescue/orders/{w.order('reserved').id}/handed"
    ),
    "the business marks it paid": lambda w: (_paid_ahead(w), _bag_paid(w)),
    "the business marks that she did not come": _bag_no_show,
    "the morning of the pickup": _bag_morning,
    "the evening before a pickup at six in the morning": _bag_evening,
    "the pickup ended and nobody marked anything": _bag_unmarked,
    "she deletes her account": _she_deletes("reserved"),
    "the site blocks her": _we_block("reserved"),
    **BUSINESS,
}


def _group_eve(w):
    at = w.item.pickup_starts_at - timedelta(hours=20)
    group_buy_pickup_reminder.send_pickup_reminders(w.db, now=at)


def _group_deadline(w):
    w.item.deadline = utc_now() - timedelta(minutes=1)
    w.db.commit()
    group_buy_expiry.expire_unfunded_group_buys(w.db)
    group_buy_expiry.freeze_tier_prices(w.db)
    group_buy_closing.close_lists_past_deadline(w.db)


def _group_no_show(w):
    w.item.deadline = utc_now() - timedelta(days=2)
    w.item.pickup_starts_at = utc_now() - timedelta(hours=5)
    w.item.pickup_ends_at = utc_now() - timedelta(hours=2)
    w.db.commit()
    commit = w.db.query(GroupBuyCommit).filter_by(user_id=w.person("joined").id).one()
    w.ask("POST", f"/group-buys/{w.item.id}/commits/{commit.id}/no-show")


def _group_handed(w):
    w.item.pickup_starts_at = utc_now() - timedelta(hours=5)
    w.item.pickup_ends_at = utc_now() - timedelta(hours=2)
    w.db.commit()
    commit = w.db.query(GroupBuyCommit).filter_by(user_id=w.person("joined").id).one()
    w.ask("POST", f"/group-buys/{w.item.id}/commits/{commit.id}/handed", body={})


def _new_pickup(w):
    start = w.item.pickup_starts_at + timedelta(days=1)
    w.settings(
        pickup_starts_at=start.isoformat(),
        pickup_ends_at=(start + timedelta(hours=2)).isoformat(),
    )


GROUPS = {
    "she leaves": lambda w: w.ask(
        "DELETE", f"/group-buys/{w.item.id}/commit", w.person("joined")
    ),
    "she changes how many": lambda w: w.ask(
        "PATCH", f"/group-buys/{w.item.id}/commit", w.person("joined"), {"quantity": 2}
    ),
    "she leaves the waiting list": lambda w: w.ask(
        "DELETE", f"/group-buys/{w.item.id}/waitlist", w.person("waiting")
    ),
    "more places": lambda w: w.settings(max_participants=5),
    "another pickup time": _new_pickup,
    "another list of allergens": lambda w: w.settings(allergens=["gluten"]),
    "the business cancels it": lambda w: w.group_status("cancelled"),
    "the business closes it as done": lambda w: w.group_status("fulfilled"),
    "the deadline passes": _group_deadline,
    "the evening before the pickup": _group_eve,
    "the business hands one over": _group_handed,
    "the business marks that she did not come": _group_no_show,
    "she deletes her account": _she_deletes("joined"),
    "the site blocks her": _we_block("joined"),
    **BUSINESS,
}

OPEN_GROUPS = {
    "somebody joins and it reaches its goal": lambda w: w.ask(
        "POST", f"/group-buys/{w.item.id}/commit", w.person("left"), {"quantity": 1}
    ),
    "she leaves": GROUPS["she leaves"],
    "the business cancels it": GROUPS["the business cancels it"],
    "the deadline passes": _group_deadline,
    **BUSINESS,
}


BIG_GROUPS = {what: GROUPS[what] for what in ("she leaves", "she changes how many")}


def _town(w):
    w.db.add(DeliveryArea(producer_id=w.shop_id, city="חיפה"))
    w.db.commit()
    delivery_waitlist.notify_cities(w.db, w.shop_id, ["חיפה"])


DELIVERIES = {"the business delivers to her town": _town, **BUSINESS}

# Only a workshop waits for our approval, and only it may have no date yet.
WORKSHOPS = SIGNUPS | {
    "she stops the updates": lambda w: w.signup("interested"),
    "the site rejects the workshop": lambda w: w.ask(
        "POST",
        f"/admin/experiences/{w.item.id}/reject",
        w.admin,
        {"feedback": "חסרים פרטים"},
    ),
}

AREAS = {
    "event": SIGNUPS,
    "workshop": WORKSHOPS,
    "bag": BAGS,
    "group": GROUPS,
    "big_group": BIG_GROUPS,
    "open_group": OPEN_GROUPS,
    "delivery": DELIVERIES,
}
CELLS = [(area, what) for area, events in AREAS.items() for what in events]


@pytest.fixture()
def play(client, db, mails, rescue_on):
    def go(area, what):
        world = World(client, db, area)
        world.price = "price" if area == "event" else "price_per_person"
        names = {_at(w): w for w in (*SIGNUP, *BAG, *GROUP, "waiting elsewhere")}
        names |= {world.owner.email: "business", world.admin.email: "the site"}
        mails.clear()
        AREAS[area][what](world)
        _send_the_queue(db)
        heard = {}
        for to, kind in mails:
            heard.setdefault(names[to], []).append(kind)
        return {who: sorted(kinds) for who, kinds in heard.items()}

    return go


def _send_the_queue(db):
    from app.services import email_outbox

    db.expire_all()
    email_outbox.dispatch_due(db, now=utc_now() + timedelta(minutes=1))


@pytest.mark.parametrize(("area", "what"), CELLS)
def test_exactly_who_hears(play, area, what):
    assert play(area, what) == HEARD[area][what].heard


def test_every_event_has_a_row_and_every_person_an_answer():
    assert {(a, w) for a, rows in HEARD.items() for w in rows} == set(CELLS)
    for area, what in CELLS:
        row = HEARD[area][what]
        said = {row.by, *row.heard, *row.quiet, *OVER}
        silent = [who for who in PEOPLE[area] if who not in said]
        assert not silent, f"{area}: {what}: nobody says why {silent} hear nothing"
        both = set(row.heard) & set(row.quiet)
        assert not both, f"{area}: {what}: {both} hear, so there is no silence"


def test_say_why():
    """`pytest -s -k say_why` prints the line to report."""
    cells = [
        (f"{area}: {what}: {who}", HEARD[area][what].quiet.get(who))
        for area, what in CELLS
        for who in PEOPLE[area]
    ]
    gaps = [(where, a.why) for where, a in cells if isinstance(a, Gap)]
    assert all(a.why.strip() for _, a in cells if a)
    print(f"\n{len(cells) - len(gaps)} of {len(cells)} answered; missing:")
    for where, why in gaps:
        print(f"  {where}: {why}")
