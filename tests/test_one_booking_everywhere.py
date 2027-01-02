"""MEH-4821 (01/01/2027): a booking's price, day and free places, everywhere.

An event, a workshop, a surprise bag and a place in a group buy are published,
then booked through the site. Before and after, every place that states the
price, when it is and how many are left is asked the same question: the public
page and list, the AI app of a customer, the assistant on the business's page,
the owner's dashboard and her AI app, and the emails that go out. Tools asked:
search_events, search_experiences, search_rescue_bags, search_group_buys.
"""

# ruff: noqa: F811 — fixtures reused from other test files are injected by name.

import re
from datetime import date, datetime, time

import pytest

from app import pricing
from app.config import settings
from app.models.billing import BusinessBilling
from app.models.models import GroupBuyCommit, Producer
from app.services import chat_business_extras, mcp_activities
from app.utils.clock import ISRAEL_TZ, israel_iso, utc_now
from tests.conftest import auth_header
from tests.test_email_quota_wait import resend  # noqa: F401
from tests.test_email_still_true import _later, _site_event, out  # noqa: F401
from tests.test_meh2109_customer_order_tools import _buyer, _ok
from tests.test_meh2109_customer_order_tools import _call as buyer_call
from tests.test_meh2109_customer_order_tools import _connect as buyer_connect
from tests.test_meh3227_delist_cascade import _business, _experience
from tests.test_meh3610_group_buy_bag_parity import _make_group_buy, _producer_user
from tests.test_owner_mcp_oauth import _call as owner_call
from tests.test_owner_mcp_oauth import _connect as owner_connect
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401

SCOPES = "orders:read orders:write signups:write"
AT = time(18, 30)


@pytest.fixture
def site(client, db, monkeypatch, resend, out):
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    return Site(client, db, out)


class Site:
    def __init__(self, client, db, out):
        self.client, self.db, self.out = client, db, out
        self.buyer = _buyer(db)
        self.buyer.email_verified = True
        db.commit()
        self.hers = buyer_connect(client, self.buyer, SCOPES)

    def get(self, path, who=None):
        answer = self.client.get(path, headers=auth_header(who) if who else {})
        assert answer.status_code == 200, answer.text
        return answer.json()

    def owner_app(self, owner, tool, key):
        if not hasattr(self, "owners"):
            self.owners = owner_connect(self.client, owner)[1]["access_token"]
        return _ok(owner_call(self.client, self.owners, tool))[key][0]

    def her_app(self, tool, **args):
        return _ok(buyer_call(self.client, self.hers, tool, args))

    def searched(self, tool, **args):
        self.db.expire_all()
        return getattr(mcp_activities, tool)(self.db, args)["results"][0]

    def chat(self, producer_id, key):
        self.db.expire_all()
        return chat_business_extras.activities(self.db.get(Producer, producer_id))[key][
            0
        ]

    def mail(self, kind):
        texts = [text for name, text in self.out if name == kind]
        assert texts, f"no {kind} email, only {[name for name, _ in self.out]}"
        return texts[-1]


def money(value):
    """An amount as each place writes it: 120, 120.0, "120.00", "120 ₪", "חינם"."""
    if value is None or value == "חינם":
        return 0
    if isinstance(value, str) and "בפנייה" in value:
        return "ask"
    return float(str(value).replace("₪", "").replace(",", ""))


def price_of(row, key):
    return "ask" if row.get("price_on_request") else money(row.get(key))


def hour(value):
    return value[:5] if value else None


def israel(stamp):
    """An instant as the day and the hour a clock in Israel shows."""
    at = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    return at.astimezone(ISRAEL_TZ).strftime("%Y-%m-%d %H:%M")


def _all(places, want):
    return dict.fromkeys(places, want)


SIGN_UP = {
    "name": "דנה כהן",
    "phone": "0501234567",
    "email": "her@gmail.com",
    "party_size": 3,
    "consent": True,
}
PAID = {"a price": 120, "free": 0, "on request": "ask"}


def _stop(db, monkeypatch, producer_id):
    """The business did not approve the payment terms: no new paid sign-up."""
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    db.merge(BusinessBilling(producer_id=producer_id, state="page_only"))
    db.commit()


# --- an event and a workshop ----------------------------------------------------


def _an_event(db, paid, **over):
    price = {"price_on_request": True} if paid == "ask" else {"price": paid}
    item, owner = _site_event(db, **price, max_participants=10, **over)
    return item, owner


def _a_workshop(db, paid, **over):
    _, owner = _business(db)
    price = {"price_on_request": True} if paid == "ask" else {"price_per_person": paid}
    return _experience(db, owner, **price, max_participants=10, **over), owner


def _places(site, item, owner):
    """Every place that lists or offers it, in the words of that place."""
    event = type(item).__name__ == "Event"
    path, each = ("events", "price") if event else ("experiences", "price_per_person")
    hers = {"event_id" if event else "experience_id": str(item.id), "party_size": 3}
    tool = "sign_up_for_event" if event else "sign_up_for_experience"
    return {
        "the list": (site.get(f"/{path}")[0], each, "event_date", "event_time"),
        "the page": (site.get(f"/{path}/{item.id}"), each, "event_date", "event_time"),
        "the dashboard": (
            site.get(f"/{path}/mine", owner)[0],
            each,
            "event_date",
            "event_time",
        ),
        "an AI app": (
            site.searched(f"search_{path}"),
            "price_ils" if event else "price_per_person_ils",
            "date",
            "start_time",
        ),
        "her AI app": (
            site.her_app(tool, **hers),
            "price_per_person_ils",
            "date",
            "time",
        ),
        "the assistant": (
            site.chat(
                owner.producer_id, "events" if event else "workshops_and_experiences"
            ),
            each,
            "date",
            "time",
        ),
        "the owner's AI app": (
            site.owner_app(
                owner,
                "list_my_events" if event else "list_my_workshops",
                "events" if event else "workshops",
            ),
            each,
            "event_date",
            "event_time",
        ),
    }


def _left(row):
    return row["spots_left"] if "spots_left" in row else row["places_left"]


@pytest.mark.parametrize("make", [_an_event, _a_workshop], ids=["event", "workshop"])
@pytest.mark.parametrize("paid", PAID)
@pytest.mark.parametrize("at", [AT, None], ids=["an hour", "no hour"])
def test_a_sign_up_says_one_price_one_day_and_one_count(site, db, make, paid, at):
    item, owner = make(db, PAID[paid], event_time=at)
    day, clock = item.event_date.isoformat(), at and at.strftime("%H:%M")
    path = "events" if make is _an_event else "experiences"
    for left in (10, 7):
        places = _places(site, item, owner)
        said = {
            name: (price_of(row, price), row[date], hour(row.get(time_)), _left(row))
            for name, (row, price, date, time_) in places.items()
        }
        assert said == _all(places, (PAID[paid], day, clock, left))
        if left == 10:
            done = site.client.post(f"/{path}/{item.id}/registrations", json=SIGN_UP)
            assert done.status_code == 201, done.text
    _later(db)
    for kind in ("visitor_confirmation", "owner_new_registration"):
        text = site.mail(kind)
        assert item.event_date.strftime("%d.%m.%Y") in text, kind
        assert not at or "18:30" in text, kind
    assert ("120 ₪" in site.mail("visitor_confirmation")) is (paid == "a price")
    assert "נשארו 7 מקומות" in site.mail("owner_new_registration")


@pytest.mark.parametrize("make", [_an_event, _a_workshop], ids=["event", "workshop"])
def test_a_business_that_may_not_take_money_is_closed_everywhere(
    site, db, monkeypatch, make
):
    item, owner = make(db, 120)
    event = make is _an_event
    path = "events" if event else "experiences"
    _stop(db, monkeypatch, owner.producer_id)
    group = "events" if event else "workshops_and_experiences"
    places = {
        "the page": site.get(f"/{path}/{item.id}")["signup_closed"],
        "an AI app": site.searched(f"search_{path}")["sign_up"]["method"] == "closed",
        "the assistant": site.chat(owner.producer_id, group).get("sign_up") == "closed",
        "the form": site.client.post(
            f"/{path}/{item.id}/registrations", json=SIGN_UP
        ).status_code
        in (400, 409),
    }
    assert places == _all(places, True)


def test_a_regular_workshop_has_no_day_of_its_own(site, db):
    """Its event_date is the first time it ran; the schedule line says when."""
    item, owner = _a_workshop(db, 120, days=-30, event_time=AT)
    item.is_recurring, item.recurring_schedule = True, "בכל יום שלישי ב-18:30"
    db.commit()
    places = {
        "an AI app": site.searched("search_experiences")["date"],
        "the assistant": site.chat(owner.producer_id, "workshops_and_experiences")[
            "date"
        ],
        "her AI app": site.her_app(
            "sign_up_for_experience", experience_id=str(item.id), party_size=3
        ).get("date"),
    }
    assert places == _all(places, None)
    site.client.post(f"/experiences/{item.id}/registrations", json=SIGN_UP)
    _later(db)
    for kind in ("visitor_confirmation", "owner_new_registration"):
        assert "בכל יום שלישי" in site.mail(kind), kind


# --- a surprise bag ---------------------------------------------------------------


def test_a_bag_says_one_price_one_window_and_one_count(site, db, rescue_on, shop):
    offer = _seed_offer(db, shop["location"])
    window = (israel_iso(offer.pickup_start), israel_iso(offer.pickup_end))
    window = tuple(map(israel, window))
    for left in (4, 2):
        listed = site.get("/rescue/offers")[0]
        page = site.get(f"/rescue/offers/{offer.id}")
        found = site.searched("search_rescue_bags")
        mine = site.get("/producers/me/rescue/offers", shop["owner"])[0]
        app = site.owner_app(shop["owner"], "list_my_rescue_bags", "rescue_bags")
        counts = {
            "the list": listed["qty_left"],
            "the page": page["qty_left"],
            "an AI app": found["bags_left"],
            "the dashboard": mine["qty_left"],
            "the owner's AI app": app["qty_left"],
        }
        assert counts == _all(counts, left)
        windows = {
            "an AI app": (found["pickup"]["start"], found["pickup"]["end"]),
            **{
                name: (row["pickup_start"], row["pickup_end"])
                for name, row in (
                    ("the list", listed),
                    ("the page", page),
                    ("the dashboard", mine),
                    ("the owner's AI app", app),
                )
            },
        }
        assert {k: tuple(map(israel, v)) for k, v in windows.items()} == _all(
            windows, window
        )
        prices = {
            "the list": listed["price_agorot"] / 100,
            "the page": page["price_agorot"] / 100,
            "an AI app": found["price"]["amount"],
        }
        assert prices == _all(prices, 15)
        if left == 4:
            hers = site.her_app("reserve_rescue_bag", offer_id=str(offer.id), qty=2)
            assert (hers["price_per_bag_ils"], hers["total_ils"]) == (15, 30)
            assert (israel(hers["pickup_start"]), israel(hers["pickup_end"])) == window
            done = site.client.post(
                "/rescue/orders",
                json={"offer_id": str(offer.id), "qty": 2},
                headers=auth_header(site.buyer),
            )
            assert done.status_code == 201, done.text
    _later(db)
    for kind in ("rescue_reserved", "rescue_business"):
        text = site.mail(kind)
        assert "30 ₪" in text, kind
        assert window[0][-5:] in text and window[1][-5:] in text, kind
    assert "כמות: 2" in site.mail("rescue_reserved")


# --- a group buy --------------------------------------------------------------------


def _group(db, **over):
    producer, owner = _producer_user(db, email="group@example.com")
    group = _make_group_buy(db, producer, status="open", min_participants=5)
    for key, value in {"max_units": 10, **over}.items():
        setattr(group, key, value)
    db.commit()
    return group, producer, owner


TIERS = [{"min_units": 2, "price": 80}]


@pytest.mark.parametrize("tiers", [None, TIERS], ids=["one price", "a price by units"])
def test_a_group_says_the_price_of_now_and_what_is_left(site, db, tiers):
    group, producer, owner = _group(db, price_tiers=tiers)
    for left, price in ((10, 90), (8, 80 if tiers else 90)):
        listed = site.get("/group-buys")[0]
        page = site.get(f"/group-buys/{group.id}")
        mine = site.get("/producers/me/group-buys", owner)[0]
        found = site.searched("search_group_buys")
        app = site.owner_app(owner, "list_my_group_buys", "group_buys")
        chat = site.chat(producer.id, "open_group_buys")
        prices = {
            "the list": listed["current_unit_price"],
            "the page": page["current_unit_price"],
            "the dashboard": mine["current_unit_price"],
            "an AI app": found["price_per_unit"]["group"],
            "the owner's AI app": app.get("price_per_unit_now"),
            "the assistant": chat["group_price"],
        }
        prices = {k: v and money(v) for k, v in prices.items()}
        assert prices == _all(prices, price)
        counts = {
            "the list": listed["units_left"],
            "the page": page["units_left"],
            "the dashboard": mine["units_left"],
            "an AI app": found["units_left"],
            "the owner's AI app": app["units_left"],
        }
        assert counts == _all(counts, left)
        if left == 10:
            done = site.client.post(
                f"/group-buys/{group.id}/commit",
                json={"quantity": 2},
                headers=auth_header(site.buyer),
            )
            assert done.status_code in (200, 201), done.text


@pytest.mark.parametrize("why", ["the business closed it", "no units", "stopped"])
def test_a_group_that_takes_nobody_is_closed_everywhere(site, db, monkeypatch, why):
    """One that reached its goal still takes people, so its tab says who may."""
    group, producer, _ = _group(db)
    group.status = "funded"
    if why == "the business closed it":
        group.joins_closed_at = utc_now()
    elif why == "no units":
        group.max_units = 2
        db.add(GroupBuyCommit(group_buy_id=group.id, user_id=site.buyer.id, quantity=2))
    db.commit()
    if why == "stopped":
        _stop(db, monkeypatch, producer.id)

    def closed(row):
        return row["joins_closed"] or row["units_left"] == 0

    places = {
        "the list": closed(site.get("/group-buys?status=funded")[0]),
        "the page": closed(site.get(f"/group-buys/{group.id}")),
        "an AI app": closed(site.searched("search_group_buys", status="funded")),
    }
    assert places == _all(places, True)
    group.status = "open"
    db.commit()
    chat = chat_business_extras.activities(db.get(Producer, producer.id)) or {}
    assert not chat.get("open_group_buys")


def test_the_waiting_list_and_a_second_try_say_the_page_day(site, db):
    """A full event: she joins the waiting list, and somebody tries both
    addresses again from another phone. Each email says what is kept."""
    item, owner = _site_event(db, price=120, max_participants=3, event_time=AT)
    path = f"/events/{item.id}/registrations"
    second = {**SIGN_UP, "email": "second@gmail.com", "waitlist": True}
    for body in (SIGN_UP, {**second, "party_size": 2}):
        assert site.client.post(path, json=body).status_code == 201
    _later(db)
    waiting = site.mail("waitlist_confirmation")
    for body in (
        {**SIGN_UP, "party_size": 1, "waitlist": True, "phone": "0539998877"},
        {**second, "party_size": 1, "phone": "0539998877"},
    ):
        site.out.clear()
        assert site.client.post(path, json=body).status_code == 201
        _later(db)
        page = site.get(f"/events/{item.id}")
        kept = {r["email"]: r["party_size"] for r in site.get(path, owner)}
        text = site.mail("registration_repeat")
        assert f"כמה אנשים: {kept[body['email']]}\n" in text
        assert _when(text, page)
    assert f"כמה אנשים: {kept['second@gmail.com']}\n" in waiting
    assert _when(waiting, site.get(f"/events/{item.id}"))


def _when(text, page):
    """The email names the page's day and hour, no other, and no sum but its."""
    text = re.sub(r"https?://\S+", "", text)
    day = date.fromisoformat(page["event_date"]).strftime("%d.%m.%Y")
    sums = {money(s) for s in re.findall(r"[\d,]+ ?₪", text)}
    assert re.findall(r"\d\d\.\d\d\.\d{4}", text) == [day] * text.count(day), text
    assert set(re.findall(r"\d{1,2}:\d\d", text)) == {hour(page["event_time"])}
    return day in text and sums <= {money(page["price"])}
