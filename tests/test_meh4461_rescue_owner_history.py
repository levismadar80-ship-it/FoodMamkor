"""MEH-4461 — «סלים קודמים»: the business's bags of the last 30 days.

Each guard below was shown red against a broken build (PR body).
"""

# ruff: noqa: F811 — fixtures reused from test_rescue_pilot.py are injected by name.
import re
from datetime import timedelta

from conftest import auth_header, make_producer, make_user

from app.models.models import ProducerLocation, RescueOrder
from app.routers import rescue as rescue_module
from app.services import rescue_offer_writes
from app.utils.clock import israel_today, utc_now
from test_rescue_pilot import _seed_offer, rescue_on, shop  # noqa: F401

URL = "/producers/me/rescue/history"


def _past_offer(db, location, days_ago, **over):
    start = utc_now() - timedelta(days=days_ago, hours=3)
    over.setdefault("pickup_start", start)
    over.setdefault("pickup_end", start + timedelta(hours=2))
    over.setdefault("cancel_until", start - timedelta(hours=1))
    over["date"] = israel_today() - timedelta(days=days_ago)
    return _seed_offer(db, location, **over)


def _order(db, offer, buyer, code, status, qty=1):
    db.add(
        RescueOrder(
            offer_id=offer.id, user_id=buyer.id, qty=qty, pickup_code=code, status=status
        )
    )
    db.commit()


def _get(client, owner):
    return client.get(URL, headers=auth_header(owner))


class TestWindow:
    def test_yesterday_to_thirty_days_back_newest_first(
        self, client, db, shop, rescue_on
    ):
        loc = shop["location"]
        _seed_offer(db, loc)  # today: on the counter screen, not here
        _past_offer(db, loc, 1)
        _past_offer(db, loc, 30)
        _past_offer(db, loc, 31)
        _past_offer(db, loc, 5)
        rows = _get(client, shop["owner"]).json()
        today = israel_today()
        assert [r["date"] for r in rows] == [
            (today - timedelta(days=n)).isoformat() for n in (1, 5, 30)
        ]

    def test_frozen_clock_edges(self, client, db, shop, rescue_on, monkeypatch):
        """The window follows the router's Israel day, not the UTC clock."""
        loc = shop["location"]
        base = israel_today()
        _past_offer(db, loc, 0)
        for module in (rescue_module, rescue_offer_writes):
            monkeypatch.setattr(module, "israel_today", lambda: base + timedelta(days=1))
        rows = _get(client, shop["owner"]).json()
        assert [r["date"] for r in rows] == [base.isoformat()]


class TestCounts:
    def test_counts_come_from_the_reservations(self, client, db, shop, rescue_on):
        buyer = make_user(db, email="h1@example.com")
        db.commit()
        offer = _past_offer(db, shop["location"], 2, qty_total=6, qty_left=1)
        _order(db, offer, buyer, "1111", "handed", qty=2)
        _order(db, offer, buyer, "2222", "no_show")
        _order(db, offer, buyer, "3333", "reserved")
        _order(db, offer, buyer, "4444", "cancelled", qty=2)
        offer.qty_donated = 1
        db.commit()
        [row] = _get(client, shop["owner"]).json()
        assert (row["qty_total"], row["reserved"], row["handed"], row["no_show"], row["donated"]) == (
            6, 4, 2, 1, 1,
        )

    def test_a_cancelled_offer_is_listed_with_its_status(
        self, client, db, shop, rescue_on
    ):
        _past_offer(db, shop["location"], 3, qty_total=3, qty_left=3, status="cancelled")
        [row] = _get(client, shop["owner"]).json()
        assert (row["status"], row["reserved"]) == ("cancelled", 0)

    def test_no_buyer_identity(self, client, db, shop, rescue_on):
        buyer = make_user(db, email="h2@example.com")
        db.commit()
        offer = _past_offer(db, shop["location"], 1)
        _order(db, offer, buyer, "5555", "handed")
        [row] = _get(client, shop["owner"]).json()
        body = str(row)
        # The code as a word of its own: an id can hold "5555" by chance
        # (…b9f55557d43b, 23/12), and that is not the buyer's code.
        assert "pickup_code" not in row
        assert not re.search(r"(?<![\w-])5555(?![\w-])", body)
        assert "user_id" not in row and str(buyer.id) not in body


class TestOwnership:
    def test_another_business_bags_are_not_mine(self, client, db, shop, rescue_on):
        other = make_producer(db, name="מאפיית השכנה", city="חיפה")
        loc = ProducerLocation(
            producer_id=other.id, kind="branch", is_primary=True, city="חיפה",
            address="הרצל 1", lat=32.81, lng=34.99,
        )
        db.add(loc)
        db.commit()
        _past_offer(db, loc, 1)
        assert _get(client, shop["owner"]).json() == []

    def test_a_user_without_a_business_is_refused(self, client, db, rescue_on):
        buyer = make_user(db, email="h4@example.com")
        db.commit()
        assert _get(client, buyer).status_code == 403


class TestDirectCalls:
    """Literal-path calls, so the action map sees both cells of the route."""

    def test_owner_reads_an_empty_history(self, client, shop, rescue_on):
        r = client.get("/producers/me/rescue/history", headers=auth_header(shop["owner"]))
        assert r.status_code == 200
        assert r.json() == []

    def test_anonymous_is_refused(self, client, rescue_on):
        r = client.get("/producers/me/rescue/history")
        assert r.status_code == 401
