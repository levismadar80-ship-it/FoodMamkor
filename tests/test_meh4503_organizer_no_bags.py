"""MEH-4503 — a market organizer cannot publish a surprise bag.

An organizer sells nothing (ADR-036). The server already refuses her a group
buy (MEH-2459, group_buys.py); the persona walkthrough of 09/12 found that a
bag had no such refusal, only a hidden dashboard tile. Behaviour, through the
real routes and the real scheduler:

* the hand-published bag and the routine are refused with a 403, and no bag
  is written;
* a routine stored before this change publishes nothing;
* an ordinary business is unchanged (the control: same fixture, kind flipped
  back, gets its 201 / 200).
"""

from datetime import datetime, timedelta

from conftest import auth_header

from app.models.models import RescueOffer
from app.routers import rescue as rescue_module
from app.services import rescue_offer_writes
from app.services.capabilities import ORGANIZER_NO_BAGS_DETAIL
from app.services.rescue_schedule import publish_due
from test_meh3703_rescue_schedule import THU, THU_MORNING, _pilot, _routine, _set
from test_rescue import _offer_payload, rescue_on, shop  # noqa: F401 (fixtures)


def _as_organizer(db, shop):
    shop["producer"].kind = "organizer"
    db.commit()


def _bag_count(db, shop):
    return (
        db.query(RescueOffer)
        .filter(RescueOffer.producer_location_id == shop["location"].id)
        .count()
    )


def _publish(client, shop):
    return client.post(
        "/rescue/offers",
        json=_offer_payload(shop["location"]),
        headers=auth_header(shop["owner"]),
    )


def _save_routine(client, shop):
    url = f"/producers/me/rescue/locations/{shop['location'].id}/schedule"
    return client.put(url, json=_routine().model_dump(), headers=auth_header(shop["owner"]))


class TestHandPublished:
    def test_an_organizer_is_refused_and_no_bag_is_written(self, client, db, shop, rescue_on):
        _as_organizer(db, shop)
        r = _publish(client, shop)
        assert r.status_code == 403, r.text
        assert r.json()["detail"] == ORGANIZER_NO_BAGS_DETAIL
        assert _bag_count(db, shop) == 0

    def test_a_business_that_sells_still_publishes(self, client, db, shop, rescue_on):
        r = _publish(client, shop)
        assert r.status_code == 201, r.text
        assert _bag_count(db, shop) == 1


class TestRoutine:
    def _morning(self, monkeypatch):
        today = rescue_module.israel_today()
        now = datetime(today.year, today.month, today.day, 7, 0)
        for module in (rescue_module, rescue_offer_writes):
            monkeypatch.setattr(module, "utc_now", lambda: now)

    def test_an_organizer_cannot_save_a_routine(self, client, db, shop, rescue_on, monkeypatch):
        self._morning(monkeypatch)
        _as_organizer(db, shop)
        r = _save_routine(client, shop)
        assert r.status_code == 403, r.text
        assert r.json()["detail"] == ORGANIZER_NO_BAGS_DETAIL
        db.refresh(shop["location"])
        assert shop["location"].rescue_schedule is None
        assert _bag_count(db, shop) == 0

    def test_a_business_that_sells_still_saves_one(self, client, db, shop, rescue_on, monkeypatch):
        self._morning(monkeypatch)
        r = _save_routine(client, shop)
        assert r.status_code == 200, r.text
        assert _bag_count(db, shop) == 2

    def test_a_routine_stored_earlier_publishes_nothing_for_an_organizer(self, db, shop):
        _set(db, shop["location"])
        _as_organizer(db, shop)
        assert publish_due(db, today=THU, now=THU_MORNING, in_pilot=_pilot) == 0
        assert _bag_count(db, shop) == 0

    def test_the_same_routine_publishes_for_a_business_that_sells(self, db, shop):
        _set(db, shop["location"])
        assert publish_due(db, today=THU, now=THU_MORNING, in_pilot=_pilot) == 2

    def test_an_organizer_cannot_unskip_a_day_and_her_routine_reads_not_publishing(
        self, client, db, shop, rescue_on, monkeypatch
    ):
        self._morning(monkeypatch)
        assert _save_routine(client, shop).status_code == 200
        base = f"/producers/me/rescue/locations/{shop['location'].id}/schedule"
        day = (rescue_module.israel_today() + timedelta(days=1)).isoformat()
        owner = auth_header(shop["owner"])
        # Skipping cancels; it stays open to her (it publishes nothing).
        assert client.put(f"{base}/skips/{day}", headers=owner).status_code == 200
        _as_organizer(db, shop)
        r = client.delete(f"{base}/skips/{day}", headers=owner)
        assert r.status_code == 403, r.text
        assert r.json()["detail"] == ORGANIZER_NO_BAGS_DETAIL
        rows = client.get("/producers/me/rescue/schedules", headers=owner).json()
        assert [row["publishing"] for row in rows] == [False]

    def test_a_business_that_sells_can_unskip_and_reads_publishing(
        self, client, db, shop, rescue_on, monkeypatch
    ):
        self._morning(monkeypatch)
        assert _save_routine(client, shop).status_code == 200
        base = f"/producers/me/rescue/locations/{shop['location'].id}/schedule"
        day = (rescue_module.israel_today() + timedelta(days=1)).isoformat()
        owner = auth_header(shop["owner"])
        assert client.put(f"{base}/skips/{day}", headers=owner).status_code == 200
        assert client.delete(f"{base}/skips/{day}", headers=owner).status_code == 200
        rows = client.get("/producers/me/rescue/schedules", headers=owner).json()
        assert [row["publishing"] for row in rows] == [True]
