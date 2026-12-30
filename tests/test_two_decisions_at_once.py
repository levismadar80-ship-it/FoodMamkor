"""MEH-4467: two decisions on one row in the same moment. The second one waits
for the first, sees it, and is refused: it writes nothing and mails nobody.

An old list is in test_admin_decision_from_old_list.py; here both people saw the
row as it was, and the first has not committed when the second arrives. The `db`
session is the first admin, holding the row; the HTTP call is the second.
"""

from __future__ import annotations

import threading
from datetime import timedelta

import pytest
from app.models import Experience, Producer, ProducerRecipe, Report
import app.services.content_notifications as content_mail
import app.services.experience_notifications as host_mail
from app.models.holiday_campaigns import HolidayCampaign
from app.models.models import (
    KashrutBadgeRequest,
    OutreachLead,
    ProducerNameChangeRequest,
)
from app.utils.clock import israel_today, utc_now
from conftest import auth_header, make_producer, make_user
from test_business_suggestions import _mock_send_email, _thankable_lead
from test_experiences import _make_experience
from test_meh4210_holiday_campaigns import _campaign, _payload
from test_meh997_admin_recipes_badge import _make_recipe
from test_producer_claim import _wait_until_a_backend_queues_on_a_lock

CERT = "https://res.cloudinary.com/demo/image/upload/v1/cert.jpg"
SOON = (israel_today() + timedelta(days=90)).isoformat()
NOTE = {"feedback": "חסרות כמויות", "expected_status": "pending"}


def _badge(db, producer, owner, status="pending", code="rabanut"):
    return KashrutBadgeRequest(
        producer_id=producer.id, badge_code=code, cert_url=CERT, status=status
    )


def _name(db, producer, owner):
    return ProducerNameChangeRequest(
        producer_id=producer.id,
        current_name=producer.name,
        requested_name="מאפיית הכרמל",
    )


def _report(db, producer, owner):
    return Report(reporter_id=owner.id, producer_id=producer.id, reason="פרטים שגויים")


def _recipe(db, producer, owner):
    return _make_recipe(db, producer, moderation_status="pending", published=False)


def _workshop(db, producer, owner):
    return _make_experience(db, owner, status="pending")


# (what is decided, its status column, the first decision, the second one's call)
RACES = {
    "kashrut reject after approve": (
        _badge, "status", "approved",
        "post", "/admin/kashrut/{id}/reject", {"notes": "התעודה לא ברורה"},
    ),
    "kashrut approve after reject": (
        _badge, "status", "rejected",
        "post", "/admin/kashrut/{id}/approve", {"expires_on": SOON},
    ),
    "name approve after reject": (
        _name, "status", "rejected",
        "patch", "/admin/name-change-requests/{id}", {"status": "approved"},
    ),
    "name reject after approve": (
        _name, "status", "approved",
        "patch", "/admin/name-change-requests/{id}", {"status": "rejected"},
    ),
    "report dismiss after resolve": (
        _report, "status", "resolved",
        "post", "/admin/reports/{id}/dismiss", None,
    ),
    "recipe reject after approve": (
        _recipe, "moderation_status", "approved",
        "post", "/admin/recipes/{id}/reject", NOTE,
    ),
    "recipe changes after approve": (
        _recipe, "moderation_status", "approved",
        "post", "/admin/recipes/{id}/request-changes", NOTE,
    ),
    "workshop reject after approve": (
        _workshop, "status", "approved",
        "post", "/admin/experiences/{id}/reject", NOTE,
    ),
    "workshop changes after approve": (
        _workshop, "status", "approved",
        "post", "/admin/experiences/{id}/request-changes", NOTE,
    ),
}  # fmt: skip


def _second_call(client, method, url, body, headers):
    """The second admin's click, on its own connection while the first is held."""
    out = {}

    def run():
        out["r"] = client.request(method, url, json=body, headers=headers)

    worker = threading.Thread(target=run)
    worker.start()
    return worker, out


@pytest.mark.parametrize("race", RACES)
def test_the_second_decision_sees_the_first(client, db, monkeypatch, race):
    mails = []
    for module in (content_mail, host_mail):
        monkeypatch.setattr(module, "send_email", lambda *a, **k: mails.append(a))
    make, column, first, method, path, body = RACES[race]
    producer = make_producer(db, name="מאפיית הגליל")
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    headers = auth_header(make_user(db, role="admin"))
    row = make(db, producer, owner)
    db.add(row)
    db.commit()
    model, row_id, producer_id = type(row), row.id, producer.id

    held = db.query(model).filter(model.id == row_id).with_for_update().one()
    setattr(held, column, first)
    db.flush()
    worker, out = _second_call(client, method, path.format(id=row_id), body, headers)
    queued = _wait_until_a_backend_queues_on_a_lock()
    db.commit()
    worker.join(timeout=30)
    assert not worker.is_alive(), "the second decision never returned"
    assert queued, "construction void: the second decision never waited"

    assert out["r"].status_code == 409, out["r"].text
    db.expire_all()
    assert getattr(db.get(model, row_id), column) == first
    after = db.get(Producer, producer_id)
    assert (after.name, after.kashrut_badges or []) == ("מאפיית הגליל", [])
    assert mails == []


def test_two_badges_approved_at_once_are_both_on(client, db):
    """Both badges live in one list on the business: the second approval must
    add to the list as the first left it, not to the one it read before."""
    producer = make_producer(db, name="מאפיית הגליל")
    headers = auth_header(make_user(db, role="admin"))
    rabbinate = _badge(db, producer, None)
    db.add(rabbinate)
    db.commit()
    url = f"/admin/kashrut/{rabbinate.id}/approve"
    assert client.post(url, json={"expires_on": SOON}, headers=headers).is_success
    extra = _badge(db, producer, None, code="mehadrin")
    db.add(extra)
    db.commit()
    extra_id, producer_id = extra.id, producer.id
    db.expire_all()

    held = db.query(Producer).filter(Producer.id == producer_id).with_for_update().one()
    held.kashrut_badges = [*held.kashrut_badges, "badatz"]
    db.flush()
    worker, out = _second_call(
        client, "post", f"/admin/kashrut/{extra_id}/approve", {"expires_on": SOON}, headers
    )  # fmt: skip
    queued = _wait_until_a_backend_queues_on_a_lock()
    db.commit()
    worker.join(timeout=30)
    assert queued, "construction void: the second approval never waited"
    assert out["r"].status_code == 200, out["r"].text
    db.expire_all()
    badges = db.get(Producer, producer_id).kashrut_badges
    assert set(badges) == {"rabanut", "badatz", "mehadrin"}


def test_two_revokes_of_sister_certificates_do_not_block_each_other(client, db):
    """A renewal leaves two approved rows, and a revoke of either takes both."""
    producer = make_producer(db, name="מאפיית הגליל")
    headers = auth_header(make_user(db, role="admin"))
    rows = [_badge(db, producer, None, status="approved") for _ in range(2)]
    producer.kashrut_badges = ["rabanut"]
    db.add_all(rows)
    db.commit()
    urls = [f"/admin/kashrut/{row.id}/revoke" for row in rows]
    note = {"notes": "התעודה בוטלה"}
    producer_id = producer.id
    db.expire_all()

    # Both are on their way in while something else holds the business.
    db.query(Producer).filter(Producer.id == producer_id).with_for_update().one()
    calls = [_second_call(client, "post", url, note, headers) for url in urls]
    queued = _wait_until_a_backend_queues_on_a_lock()
    db.commit()
    for worker, _ in calls:
        worker.join(timeout=30)
    assert queued, "construction void: no revoke ever waited"
    assert sorted(out["r"].status_code for _, out in calls) == [200, 409]


def test_two_thank_yous_at_once_send_one(client, db, monkeypatch):
    send = _mock_send_email(monkeypatch)
    lead = _thankable_lead(db)
    headers = auth_header(make_user(db, role="admin"))
    held = db.query(OutreachLead).filter(OutreachLead.id == lead.id).with_for_update()
    held.one().suggester_thanked_at = utc_now()
    db.flush()
    url = f"/admin/outreach/{lead.id}/thank-suggester"
    worker, out = _second_call(client, "post", url, None, headers)
    queued = _wait_until_a_backend_queues_on_a_lock()
    db.commit()
    worker.join(timeout=30)
    assert queued, "construction void: the second click never waited"
    assert out["r"].status_code == 409, out["r"].text
    send.assert_not_called()


def test_an_edit_does_not_change_a_campaign_approved_meanwhile(client, db):
    campaign = _campaign(db, status="draft")
    campaign_id, approved_text = campaign.id, campaign.body
    headers = auth_header(make_user(db, role="admin"))
    held = db.query(HolidayCampaign).filter(HolidayCampaign.id == campaign_id)
    held.with_for_update().one().status = "approved"
    db.flush()
    url = f"/admin/holiday-campaigns/{campaign_id}"
    worker, out = _second_call(
        client, "put", url, _payload(body="פירות טריים מבתי עסק קרובים."), headers
    )
    queued = _wait_until_a_backend_queues_on_a_lock()
    db.commit()
    worker.join(timeout=30)
    assert queued, "construction void: the edit never waited"
    assert out["r"].status_code == 409, out["r"].text
    db.expire_all()
    assert db.get(HolidayCampaign, campaign_id).body == approved_text


@pytest.mark.parametrize("verb", ["reject", "request-changes"])
@pytest.mark.parametrize("kind", ["recipes", "experiences"])
def test_a_refusal_is_for_the_text_the_admin_read(client, db, kind, verb):
    """The owner fixed the text after the list was read: the refusal, with its
    note about the old text, does not land on the new one (approve: MEH-4900)."""
    producer = make_producer(db)
    owner = make_user(db)
    row = (_recipe if kind == "recipes" else _workshop)(db, producer, owner)
    headers = auth_header(make_user(db, role="admin"))
    listed = client.get(f"/admin/{kind}", headers=headers).json()
    body = {**NOTE, "seen_updated_at": listed[0]["updated_at"]}
    url = f"/admin/{kind}/{row.id}/{verb}"

    row.title = "כותרת חדשה"
    db.commit()
    late = client.post(url, json=body, headers=headers)
    assert late.status_code == 409, late.text
    assert late.json()["detail"]["code"] == "admin_item_status_changed"
    model = ProducerRecipe if kind == "recipes" else Experience
    db.expire_all()
    fresh = db.get(model, row.id)
    assert (
        getattr(fresh, "moderation_status" if kind == "recipes" else "status")
        == "pending"
    )

    body["seen_updated_at"] = client.get(f"/admin/{kind}", headers=headers).json()[0][
        "updated_at"
    ]
    assert client.post(url, json=body, headers=headers).status_code == 200
