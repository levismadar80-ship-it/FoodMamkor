"""MEH-4821: every email of a group buy says the numbers the screens show.

A group is joined, changed and left through the site, with people the business
counted off the site and one who left. After each step the email that goes out
is compared to the business's dashboard (how many joined, how many units) and to
the group's public page (goal, last day, price a unit).
"""

# ruff: noqa: F811 — fixtures are injected by name.

import re
from datetime import datetime, timedelta, timezone

import pytest

from app.services import group_buy_expiry
from app.utils.clock import ISRAEL_TZ, utc_now
from tests._sequences_common import mails  # noqa: F401 — a fixture
from tests._test_group_buys_api__common import _make_group_buy, _producer_user
from tests.conftest import auth_header, make_user
from tests.test_booking_message_matrix import _send_the_queue
from tests.test_every_booking_message import _said, letters  # noqa: F401 — a fixture

JOINS = {"הצטרפות אחת": 1, "שתי הצטרפויות": 2, "אין בה הצטרפויות": 0}
SHEKELS = r"([\d,]+(?:\.\d+)?) ?₪"


class Group:
    def __init__(self, client, db, out, *, goal, **columns):
        self.client, self.db, self.out = client, db, out
        producer, self.owner = _producer_user(db, email="groups@example.com")
        self.item = _make_group_buy(db, producer, min_participants=goal)
        for key, value in columns.items():
            setattr(self.item, key, value)
        db.commit()
        self.path = f"/group-buys/{self.item.id}"
        self.people = {}

    def ask(self, method, path, who, body=None):
        extra = {} if body is None else {"json": body}
        answer = self.client.request(method, path, headers=auth_header(who), **extra)
        assert answer.status_code < 300, answer.text
        _send_the_queue(self.db)
        return answer.json()

    def join(self, name, quantity=1, verified=True):
        email = f"{name}@buyers.example.com"
        who = make_user(self.db, email=email, email_verified=verified)
        self.people[name] = who
        self.ask("POST", f"{self.path}/commit", who, {"quantity": quantity})

    def change(self, name, quantity):
        who = self.people[name]
        self.ask("PATCH", f"{self.path}/commit", who, {"quantity": quantity})

    def leave(self, name):
        self.ask("DELETE", f"{self.path}/commit", self.people[name])

    def off_the_site(self, people, units):
        body = {"outside_participants": people, "outside_units": units}
        self.ask("PATCH", f"{self.path}/settings", self.owner, body)

    def dashboard(self):
        """(people, units) as the business's card adds them up."""
        self.db.expire_all()
        row = self.ask("GET", "/producers/me/group-buys", self.owner)[0]
        return (
            row["commits_count"] + row["outside_participants"],
            row["units_total"] + row["outside_units"],
        )

    def page(self, name=None):
        self.db.expire_all()
        headers = auth_header(self.people[name]) if name else {}
        answer = self.client.get(self.path, headers=headers)
        assert answer.status_code == 200, answer.text
        return answer.json()

    def mail(self, kind):
        """The one email of this kind since the last ask."""
        texts = [text for name, text in self.out if name == kind]
        assert texts, f"no {kind} email, only {[name for name, _ in self.out]}"
        self.out[:] = [row for row in self.out if row[0] != kind]
        return re.sub(r"https?://\S+", "", texts[-1].replace("\u200e", ""))


def _joins(text):
    for words, count in JOINS.items():
        if words in text:
            return count
    found = re.search(r"(\d+) הצטרפויות|מספר הצטרפויות(?: עכשיו)?: (\d+)", text)
    return int(found[1] or found[2])


def _number(pattern, text):
    return int(re.search(pattern, text)[1])


def _day(stamp):
    at = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    at = at if at.tzinfo else at.replace(tzinfo=timezone.utc)
    local = at.astimezone(ISRAEL_TZ)
    return local.day, local.month


def test_the_joiner_hears_the_count_the_goal_and_the_last_day(client, db, letters):
    # 22:30 UTC is already the next day in Israel.
    last = (utc_now() + timedelta(days=6)).replace(hour=22, minute=30)
    group = Group(client, db, letters, goal=9, deadline=last, max_units=50)
    group.off_the_site(2, 6)
    group.join("gone", 2)
    group.leave("gone")
    group.join("first", 4)
    group.join("second", 3)
    text = group.mail("group_buy_join_confirmed")
    page = group.page()
    joined = page["commits_count"] + page["outside_participants"]
    assert _number(r"הכמות שנבחרה: (\d+)", text) == 3
    said = (r"עד עכשיו הצטרפו (\d+)", r"מתוך (\d+) שצריך")
    assert [_number(p, text) for p in said] == [joined, page["min_participants"]]
    assert _said(text)[1] == {_day(page["deadline"])}


def test_the_business_hears_the_units_its_dashboard_shows(client, db, letters):
    group = Group(client, db, letters, goal=4, max_units=40)
    group.off_the_site(1, 3)
    group.join("a", 2)
    group.join("b", 1)
    group.join("c", 1)  # three here and one off the site: the goal
    assert _joins(group.mail("group_buy_funded")) == group.dashboard()[0]

    def said(kind, units=r"סך הכמות שהוזמנה: (\d+)"):
        text = group.mail(kind)
        return _joins(text), _number(units, text)

    group.join("d", 3)
    assert said("group_buy_joined") == group.dashboard()
    group.change("a", 4)
    assert said("group_buy_units_changed", r"(\d+) יחידות בסך") == group.dashboard()
    group.leave("b")
    assert said("group_buy_units_changed", r"(\d+) יחידות בסך") == group.dashboard()

    group.leave("c")  # under the goal
    text = group.mail("group_buy_below_goal_business")
    assert _joins(text) == group.dashboard()[0]
    assert _number(r"והיעד הוא (\d+)", text) == group.page()["min_participants"]
    # The members' email names no number: only the title and who sells.
    members = group.mail("group_buy_below_goal").replace(group.item.title, "")
    assert not re.search(r"\d", members.replace(group.item.producer.name, ""))

    group.join("e", 2)
    text = group.mail("group_buy_back_at_goal_business")
    assert _joins(text) == group.dashboard()[0]


@pytest.mark.parametrize(("here", "outside"), [(1, 0), (2, 0), (2, 1), (0, 0)])
def test_a_group_that_missed_its_goal_says_how_many_it_had(
    client, db, letters, here, outside
):
    group = Group(client, db, letters, goal=7)
    group.off_the_site(outside, 0)
    group.join("gone")
    group.leave("gone")
    for number in range(here):
        group.join(f"member{number}")
    had = group.dashboard()[0]
    group.item.deadline = utc_now() - timedelta(minutes=1)
    db.commit()
    group_buy_expiry.expire_unfunded_group_buys(db)
    _send_the_queue(db)
    text = group.mail("group_buy_closed_business")
    if had:
        assert (_joins(text), _number(r"מתוך (\d+) הנדרשות", text)) == (had, 7)
    else:
        assert "לא היו הצטרפויות" in text and not re.search(r"\d+ הצטרפ", text)


@pytest.mark.parametrize("big", [6, 2], ids=["a big buyer", "nobody buys big"])
def test_the_final_price_is_the_one_the_page_shows(client, db, letters, big):
    group = Group(
        client,
        db,
        letters,
        goal=3,
        max_units=60,
        price_tiers=[{"min_units": 4, "price": 80}, {"min_units": 14, "price": 60}],
        bulk_min_units=6,
        bulk_price_per_unit=70,
    )
    # Off the site and the one who left would reach 60 if either were priced.
    group.off_the_site(1, 5)
    group.join("gone", 6)
    group.join("small", 1)
    group.join("big", big)
    group.leave("gone")
    group.join("third", 2)
    now = group.page()["current_unit_price"]
    group.item.deadline = utc_now() - timedelta(minutes=1)
    db.commit()
    letters.clear()
    assert group_buy_expiry.freeze_tier_prices(db) == 1
    _send_the_queue(db)
    page = group.page()
    price = float(page["current_unit_price"])
    assert price == float(page["final_price_per_unit"]) == float(now)
    bulk, from_units = float(page["bulk_price_per_unit"]), page["bulk_min_units"]
    regular = float(page["price_per_unit_group"])
    owed = []
    for name in ("small", "big", "third"):
        quantity = group.page(name)["user_commit"]["quantity"]
        own = min(price, bulk) if quantity >= from_units else price
        owed.append([own, regular] if own < regular else [own])
    said = [
        [float(s) for s in re.findall(SHEKELS, re.sub(r"https?://\S+", "", text))]
        for kind, text in letters
        if kind == "group_buy_final_price"
    ]
    assert sorted(said) == sorted(owed)

    text = group.mail("group_buy_final_price_business")
    assert _number(r"הוזמנו (\d+) יחידות", text) == group.dashboard()[1]
    told = [float(s) for s in re.findall(SHEKELS, text)]
    assert told == ([price, bulk] if big >= from_units else [price])
    if big >= from_units:
        assert _number(r"שהזמינו (\d+) יחידות ומעלה", text) == from_units
