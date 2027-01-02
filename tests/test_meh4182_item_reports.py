"""MEH-4182 — a signed-in visitor reports one recipe, experience, event or group
buy (POST /reports/{kind}/{item_id}); the admin sees what was reported.

| case                                          | answer                          |
|-----------------------------------------------|---------------------------------|
| public item, first report                     | 201, row names the item         |
| same visitor, same item again                 | 409, the kind's Hebrew message  |
| same visitor reported the business already    | 201 (a different kind)          |
| item a stranger cannot see / unknown id       | 404, no row                     |
| guest                                         | 401                             |
| one visitor reports four items                | not auto-flagged (people count) |
| three visitors                                | auto-flagged                    |
| item deleted after the report                 | admin row keeps the title, no link |
"""

from __future__ import annotations

from datetime import date, timedelta
from unittest.mock import patch
from uuid import uuid4

import pytest

from _test_experiences__common import _make_experience
from app.models.models import Event, GroupBuy, ProducerRecipe, Report
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user

NOTIFY = "app.routers.reports.notify_admin_new_report"


def _visitor(db):
    return make_user(db, email=f"v4182-{uuid4().hex[:8]}@example.com")


def _business(db, **kwargs):
    producer = make_producer(db, name="משק הבדיקה", status="approved", **kwargs)
    producer.slug = f"meshek-{uuid4().hex[:6]}"
    db.commit()
    return producer


def _recipe(db, producer, **overrides):
    data = dict(
        producer_id=producer.id,
        title="עוגת שמרים",
        ingredients="קמח",
        instructions="ללוש",
        published=True,
        moderation_status="approved",
    )
    data.update(overrides)
    recipe = ProducerRecipe(**data)
    db.add(recipe)
    db.commit()
    return recipe


def _event(db, producer):
    event = Event(
        producer_id=producer.id,
        title="יום פתוח",
        event_date=date(2099, 1, 1),
        city="תל אביב",
        category="שוק",
    )
    db.add(event)
    db.commit()
    return event


def _group_buy(db, producer):
    gb = GroupBuy(
        producer_id=producer.id,
        title="רכש קמח",
        product_name="קמח",
        unit="שק",
        price_per_unit_regular=120,
        price_per_unit_group=90,
        min_participants=2,
        deadline=utc_now() + timedelta(days=7),
        city="תל אביב",
        status="open",
    )
    db.add(gb)
    db.commit()
    return gb


def _experience(db, producer, **overrides):
    host = make_user(db, role="producer", email=f"h4182-{uuid4().hex[:6]}@example.com")
    host.producer_id = producer.id
    db.commit()
    data = {"title": "סדנת לחם", "status": "approved"}
    data.update(overrides)
    return _make_experience(db, host, **data)


def _post(client, user, kind, item_id, reason="תוכן פוגעני"):
    headers = auth_header(user) if user else {}
    with patch(NOTIFY) as notify:
        resp = client.post(
            f"/reports/{kind}/{item_id}", json={"reason": reason}, headers=headers
        )
    return resp, notify


ITEMS = {
    "recipe": _recipe,
    "experience": _experience,
    "event": _event,
    "group_buy": _group_buy,
}
TITLES = {
    "recipe": "עוגת שמרים",
    "experience": "סדנת לחם",
    "event": "יום פתוח",
    "group_buy": "רכש קמח",
}
NOUNS = {
    "recipe": "מתכון",
    "experience": "חוויה",
    "event": "אירוע",
    "group_buy": "קבוצת רכישה",
}


@pytest.mark.parametrize("kind", list(ITEMS))
class TestEachKind:
    def test_a_public_item_is_reported_once(self, client, db, kind):
        producer = _business(db)
        item = ITEMS[kind](db, producer)
        user = _visitor(db)
        resp, notify = _post(client, user, kind, item.id)
        assert resp.status_code == 201, resp.text
        row = db.query(Report).one()
        assert (
            row.target_kind,
            getattr(row, f"{kind}_id"),
            row.producer_id,
            row.target_title,
        ) == (kind, item.id, producer.id, TITLES[kind])
        assert notify.call_args.kwargs["item"] == f"{NOUNS[kind]} \"{TITLES[kind]}\""

    def test_a_second_report_is_409_in_hebrew(self, client, db, kind):
        producer = _business(db)
        item = ITEMS[kind](db, producer)
        user = _visitor(db)
        _post(client, user, kind, item.id)
        resp, notify = _post(client, user, kind, item.id)
        assert resp.status_code == 409
        assert resp.json()["detail"]["message"].startswith("כבר דיווחתם על ")
        notify.assert_not_called()
        assert db.query(Report).count() == 1

    def test_an_unknown_id_is_404(self, client, db, kind):
        resp, _ = _post(client, _visitor(db), kind, uuid4())
        assert resp.status_code == 404
        assert db.query(Report).count() == 0

    def test_an_item_of_a_hidden_business_is_404(self, client, db, kind):
        producer = _business(db)
        item = ITEMS[kind](db, producer)
        producer.status = "suspended"
        db.commit()
        resp, _ = _post(client, _visitor(db), kind, item.id)
        assert resp.status_code == 404
        assert db.query(Report).count() == 0

    def test_a_guest_is_refused(self, client, db, kind):
        producer = _business(db)
        item = ITEMS[kind](db, producer)
        resp, _ = _post(client, None, kind, item.id)
        assert resp.status_code == 401
        assert db.query(Report).count() == 0


@pytest.mark.parametrize("category", ["misleading", "food_safety", "other", None])
def test_the_chosen_reason_is_kept_and_told_to_the_admin(client, db, category):
    # MEH-4821: None = a page opened before the window asked for a reason.
    recipe = _recipe(db, _business(db))
    body = {"reason": "המחיר שגוי"} | ({"category": category} if category else {})
    with patch(NOTIFY) as notify:
        resp = client.post(
            f"/reports/recipe/{recipe.id}", json=body, headers=auth_header(_visitor(db))
        )
    assert resp.status_code == 201, resp.text
    assert db.query(Report).one().category == category
    assert notify.call_args.kwargs["category"] == category


def test_an_unknown_reason_is_422(client, db):
    recipe = _recipe(db, _business(db))
    resp = client.post(
        f"/reports/recipe/{recipe.id}",
        json={"reason": "x", "category": "spam"},
        headers=auth_header(_visitor(db)),
    )
    assert resp.status_code == 422
    assert db.query(Report).count() == 0


def test_an_unpublished_recipe_is_404(client, db):
    recipe = _recipe(db, _business(db), published=False)
    resp, _ = _post(client, _visitor(db), "recipe", recipe.id)
    assert resp.status_code == 404


def test_a_pending_experience_is_404(client, db):
    ex = _experience(db, _business(db), status="pending")
    resp, _ = _post(client, _visitor(db), "experience", ex.id)
    assert resp.status_code == 404


def test_a_review_is_not_a_kind_here(client, db):
    # A review has its own report (POST /reports/review, MEH-3260).
    resp, _ = _post(client, _visitor(db), "review", uuid4())
    assert resp.status_code == 422


def test_business_and_item_reports_by_one_visitor_both_count(client, db):
    # Item first: a business pre-check that forgot the kind would see the
    # item report and answer 409 to the business report.
    producer = _business(db)
    recipe = _recipe(db, producer)
    user = _visitor(db)
    r1, _ = _post(client, user, "recipe", recipe.id)
    assert r1.status_code == 201, r1.text

    def business_report(reason):
        with patch(NOTIFY):
            return client.post(
                f"/producers/{producer.id}/report",
                json={"reason": reason},
                headers=auth_header(user),
            )

    assert business_report("עסק מזויף").status_code == 201
    assert business_report("שוב").status_code == 409


def test_one_visitor_reporting_many_items_does_not_auto_flag(client, db):
    producer = _business(db)
    user = _visitor(db)
    for kind in ITEMS:
        resp, _ = _post(client, user, kind, ITEMS[kind](db, producer).id)
        assert resp.status_code == 201, resp.text
    assert resp.json()["flagged_for_review"] is False


def test_three_visitors_auto_flag(client, db):
    producer = _business(db)
    recipe = _recipe(db, producer)
    for _ in range(3):
        resp, _n = _post(client, _visitor(db), "recipe", recipe.id)
        assert resp.status_code == 201, resp.text
    assert resp.json()["flagged_for_review"] is True


class TestAdminList:
    def _rows(self, client, db):
        admin = make_user(db, role="admin", email="a4182@example.com")
        resp = client.get("/admin/reports", headers=auth_header(admin))
        assert resp.status_code == 200, resp.text
        return resp.json()

    def test_an_item_report_names_the_item_and_links_to_it(self, client, db):
        producer = _business(db)
        recipe = _recipe(db, producer)
        _post(client, _visitor(db), "recipe", recipe.id)
        (group,) = self._rows(client, db)
        (row,) = group["reports"]
        assert (row["target_kind"], row["target_title"], row["target_path"]) == (
            "recipe",
            "עוגת שמרים",
            f"/{producer.slug}/recipes/{recipe.id}",
        )

    def test_a_deleted_item_keeps_its_title_and_loses_the_link(self, client, db):
        producer = _business(db)
        event = _event(db, producer)
        _post(client, _visitor(db), "event", event.id)
        db.delete(event)
        db.commit()
        (group,) = self._rows(client, db)
        (row,) = group["reports"]
        assert (row["target_kind"], row["target_title"], row["target_path"]) == (
            "event",
            "יום פתוח",
            None,
        )

    def test_a_business_report_has_no_item(self, client, db):
        producer = _business(db)
        with patch(NOTIFY):
            client.post(
                f"/producers/{producer.id}/report",
                json={"reason": "עסק מזויף"},
                headers=auth_header(_visitor(db)),
            )
        (group,) = self._rows(client, db)
        (row,) = group["reports"]
        assert (row["target_kind"], row["target_path"]) == ("business", None)


def test_the_admin_email_names_the_item(monkeypatch):
    from app.config import settings
    from app.services import report_notifications as rn

    sent = []
    monkeypatch.setattr(settings, "admin_email", "admin@example.com")
    monkeypatch.setattr(rn, "send_email", lambda *a, **k: sent.append(a))
    rn.notify_admin_new_report("משק", "פוגעני", 2, item="מתכון \"עוגה\nמזויפת\"")
    body = sent[0][2]
    assert body.startswith("דיווח חדש על מתכון \"עוגה מזויפת\" של בית העסק משק.\n")


def test_a_reported_item_that_is_hidden_later_answers_404_not_409(client, db):
    # The visibility gate runs before the duplicate check, so a hidden item
    # does not reveal that it exists (rule-5a review finding).
    producer = _business(db)
    recipe = _recipe(db, producer)
    user = _visitor(db)
    first, _ = _post(client, user, "recipe", recipe.id)
    assert first.status_code == 201, first.text
    producer.status = "suspended"
    db.commit()
    again, _ = _post(client, user, "recipe", recipe.id)
    assert again.status_code == 404


def test_the_admin_list_does_not_flag_one_visitor_with_many_items(client, db):
    producer = _business(db)
    user = _visitor(db)
    for kind in ITEMS:
        _post(client, user, kind, ITEMS[kind](db, producer).id)
    admin = make_user(db, role="admin", email="a4182b@example.com")
    (group,) = client.get("/admin/reports", headers=auth_header(admin)).json()
    assert (group["report_count"], group["auto_flagged"]) == (4, False)


def test_a_recipe_of_a_business_without_a_slug_has_no_link():
    from app.services.report_items import item_path

    class _P:
        slug = None

    assert item_path("recipe", "r1", _P()) is None
    assert item_path("event", "e1", None) == "/events/e1"
