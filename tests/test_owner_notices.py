"""MEH-4467 — the owner hears what the team changed on her page.

Each test makes the change through the admin's own route and reads the email
the owner gets: that it was sent, only when customers could see the change,
and that it never says something is showing when it is not.
"""

import json
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

import pytest

from app.models.email_outbox import EmailOutbox
from app.models.models import KashrutBadgeRequest, Product
from app.models.producer_posts import ProducerPost
from app.services import order_destination_outbox as lane
from app.services import owner_notices
from app.utils.clock import israel_today, utc_now
from tests.conftest import (
    auth_header,
    make_producer,
    make_user,
)
from tests.test_meh3263_order_route import Shop, stored_order
from tests.test_meh3296_order_notifications import Wire
from tests.test_meh4424_order_destinations import add_destination, owe_now

SHOWING = "מופיע עכשיו"
# The shape of an upload of the site's own (services/image_ownership.py).
CERT = (
    "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/kashrut/u/abc/cert.jpg"
)


@pytest.fixture
def mails(monkeypatch):
    got = []

    def catch(to, subject, body, **kw):
        if not kw["test_cause"]:
            got.append({"to": to, "subject": subject, "body": body, **kw})

    monkeypatch.setattr(owner_notices, "send_email", catch)
    return got


@pytest.fixture
def admin(db):
    return auth_header(make_user(db, role="admin"))


def _owned(db, **over):
    producer = make_producer(db, name="משק הזית")
    for field, value in over.items():
        setattr(producer, field, value)
    owner = make_user(db, role="producer", email=f"o{uuid4().hex[:8]}@example.com")
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


def _request(db, producer, code, status="approved", days=200, **over):
    row = KashrutBadgeRequest(
        producer_id=producer.id,
        badge_code=code,
        cert_url=CERT,
        status=status,
        expires_on=israel_today() + timedelta(days=days)
        if status == "approved"
        else None,
        **over,
    )
    db.add(row)
    db.commit()
    return row


def _approve(client, admin, row):
    expires = (israel_today() + timedelta(days=200)).isoformat()
    r = client.post(
        f"/admin/kashrut/{row.id}/approve", json={"expires_on": expires}, headers=admin
    )
    assert r.status_code == 200, r.text


def _revoke(client, admin, row, notes="התעודה בוטלה"):
    r = client.post(
        f"/admin/kashrut/{row.id}/revoke", json={"notes": notes}, headers=admin
    )
    assert r.status_code == 200, r.text


def test_the_badge_names_are_the_ones_on_the_page():
    he = json.loads(
        (Path(__file__).parents[1] / "frontend/messages/he.json").read_text("utf-8")
    )
    page = {k: v["label"] for k, v in he["kashrut"]["badges"].items()}
    certs = {
        "organic-certified": "cert_organic",
        "olive-oil-lab": "cert_olive_oil_lab",
        "olive-oil-board": "cert_olive_oil_board",
    }
    for code, label in owner_notices.BADGE_LABELS.items():
        shown = he["badges"][certs[code]]["label"] if code in certs else page[code]
        assert label == shown


# --- video ---


def test_a_live_video_taken_down_is_told_and_a_waiting_link_is_not(
    client, db, admin, mails
):
    producer, owner = _owned(db)
    producer.video_pending_provider, producer.video_pending_id = "youtube", "abc"
    db.commit()
    client.delete(f"/admin/producers/{producer.id}/video", headers=admin)
    assert mails == []
    producer.video_provider, producer.video_id = "youtube", "dQw4w9WgXcQ"
    producer.video_verified_at = utc_now()
    db.commit()
    client.delete(f"/admin/producers/{producer.id}/video", headers=admin)
    client.delete(f"/admin/producers/{producer.id}/video", headers=admin)
    assert [m["to"] for m in mails] == [owner.email]
    assert "כבר לא מופיע בחנות שלכם" in mails[0]["body"]


@pytest.mark.parametrize("case", ["test business", "no owner"])
def test_nobody_is_mailed_for(client, db, admin, mails, case):
    producer, owner = _owned(db, is_test=case == "test business")
    if case == "no owner":
        owner.producer_id = None
    producer.verified_at = utc_now()
    db.commit()
    r = client.post(f"/admin/producers/{producer.id}/revoke-verified", headers=admin)
    assert r.status_code == 200
    assert mails == []


# --- certificates ---


def test_an_approved_certificate_says_showing_only_when_it_shows(
    client, db, admin, mails
):
    live, _ = _owned(db)
    waiting, _ = _owned(db, status="pending")
    for producer in (live, waiting):
        _approve(
            client, admin, _request(db, producer, "organic-certified", status="pending")
        )
    assert "\"אורגני בתעודה\" " + SHOWING in mails[0]["body"]
    assert SHOWING not in mails[1]["body"]


def test_the_boards_badge_is_not_said_to_show_beside_a_lab_test(
    client, db, admin, mails
):
    producer, _ = _owned(db)
    _request(db, producer, "olive-oil-lab")
    _approve(client, admin, _request(db, producer, "olive-oil-board", status="pending"))
    assert SHOWING not in mails[0]["body"]


def test_a_certificate_the_admin_attaches_is_told(client, db, admin, mails):
    producer, _ = _owned(db)
    r = client.post(
        f"/admin/producers/{producer.id}/kashrut",
        json={
            "badge_code": "organic-certified",
            "cert_url": CERT,
            "expires_on": (israel_today() + timedelta(days=90)).isoformat(),
        },
        headers=admin,
    )
    assert r.status_code == 201, r.text
    assert [m["kind"] for m in mails] == ["certificate_approved"]


def test_a_refused_certificate_names_itself_and_carries_the_note(
    client, db, admin, mails
):
    producer, _ = _owned(db)
    row = _request(db, producer, "olive-oil-lab", status="pending")
    r = client.post(
        f"/admin/kashrut/{row.id}/reject", json={"notes": "לא קריא"}, headers=admin
    )
    assert r.status_code == 200, r.text
    assert "לתג \"בדיקת מעבדה לשמן\"" in mails[0]["body"]
    assert "הערות מהצוות: לא קריא" in mails[0]["body"]


def test_a_removed_certificate_is_told_once_and_not_when_it_had_lapsed(
    client, db, admin, mails
):
    producer, _ = _owned(db)
    _revoke(client, admin, _request(db, producer, "olive-oil-lab", days=-3))
    assert mails == []
    _revoke(client, admin, _request(db, producer, "organic-certified"))
    assert [m["kind"] for m in mails] == ["certificate_removed"]


# --- kashrut ---


def test_a_revoked_kashrut_badge_names_itself_while_another_stays(
    client, db, admin, mails
):
    producer, _ = _owned(db)
    base = _request(db, producer, "rabanut")
    strict = _request(db, producer, "mehadrin")
    producer.kashrut_badges = ["rabanut", "mehadrin"]
    producer.kashrut_verified_at = utc_now()
    producer.kashrut_expires_at = utc_now() + timedelta(days=200)
    db.commit()
    _revoke(client, admin, strict)
    _revoke(client, admin, base)
    assert "התג \"מהדרין\" של" in mails[0]["body"]
    assert "תג הכשרות של" in mails[1]["body"]
    assert "הערות מהצוות: התעודה בוטלה" in mails[1]["body"]


# --- «מי משגיח» ---


@pytest.mark.parametrize("rabbinate", [True, False])
def test_an_approved_supervisor_is_named_with_what_the_page_says_beside_it(
    client, db, admin, mails, rabbinate
):
    producer, owner = _owned(db)
    if rabbinate:
        producer.kashrut_badges = ["rabanut"]
        producer.kashrut_verified_at = utc_now()
        producer.kashrut_expires_at = utc_now() + timedelta(days=200)
    db.commit()
    _approve(client, admin, _request(db, producer, "sup-belz", status="pending"))
    assert [m["to"] for m in mails] == [owner.email]
    body = mails[0]["body"]
    assert 'התעודה של בד״ץ בעלז עבור "משק הזית" אושרה' in body
    assert "מופיע עכשיו מי משגיח" in body
    assert ("אין תעודת הכשר" in body) is not rabbinate
    assert f"{israel_today() + timedelta(days=200):%d.%m.%Y}" in body


def test_a_supervisor_approved_for_a_page_not_open_yet_promises_nothing(
    client, db, admin, mails
):
    producer, _ = _owned(db, status="pending")
    row = _request(
        db, producer, "sup-other", status="pending", supervisor_name="ועד הצפון"
    )
    _approve(client, admin, row)
    assert "התעודה של ועד הצפון" in mails[0]["body"]
    assert SHOWING not in mails[0]["body"] and "בחנות כתוב" not in mails[0]["body"]


def test_a_refused_supervisor_never_speaks_of_a_kashrut_badge(client, db, admin, mails):
    producer, _ = _owned(db)
    row = _request(db, producer, "sup-landa", status="pending")
    r = client.post(
        f"/admin/kashrut/{row.id}/reject", json={"notes": "לא קריא"}, headers=admin
    )
    assert r.status_code == 200, r.text
    assert "לא יכולנו לאשר את התעודה של הרב לנדא" in mails[0]["body"]
    assert "הערות מהצוות: לא קריא" in mails[0]["body"]
    assert "כשרות" not in mails[0]["subject"] + mails[0]["body"]


def test_a_removed_supervisor_is_told_unless_it_had_lapsed(client, db, admin, mails):
    producer, _ = _owned(db)
    _revoke(client, admin, _request(db, producer, "sup-belz", days=-3))
    assert mails == []
    _revoke(client, admin, _request(db, producer, "sup-landa"))
    assert [m["kind"] for m in mails] == ["supervisor_removed"]
    assert "ההשגחה של הרב לנדא כבר לא מופיעה" in mails[0]["body"]


# --- package stamp ---


def _stamped(db, producer, **over):
    product = Product(
        producer_id=producer.id,
        name="ריבת תאנים",
        packaging_supervisor="בד״ץ בית יוסף",
        packaging_stamp_url=CERT,
        packaging_stamp_status="pending",
        **over,
    )
    db.add(product)
    db.commit()
    return product


@pytest.mark.parametrize("draft", [False, True])
def test_an_approved_stamp_quotes_the_line_only_when_customers_see_it(
    client, db, admin, mails, draft
):
    producer, _ = _owned(db)
    product = _stamped(db, producer, is_draft=draft)
    r = client.post(
        f"/admin/product-stamps/{product.id}/approve",
        json={
            "supervisor": "בד״ץ בית יוסף",
            "stamp_url": product.packaging_stamp_url,
            "product_name": "ריבת תאנים",
        },
        headers=admin,
    )
    assert r.status_code == 200, r.text
    line = "\"על האריזה: בהשגחת בד״ץ בית יוסף\" מופיעה עכשיו במוצר"
    assert (line in mails[0]["body"]) is not draft


def test_a_refused_stamp_is_told(client, db, admin, mails):
    producer, _ = _owned(db)
    product = _stamped(db, producer)
    client.post(f"/admin/product-stamps/{product.id}/reject", headers=admin)
    assert "לא יכולנו לאשר את החותמת" in mails[0]["body"]


# --- an update ---


def test_a_deleted_update_is_quoted_and_an_expired_one_is_silent(
    client, db, admin, mails
):
    producer, _ = _owned(db)
    for body, days in (("חלות לשבת " * 10, 3), ("ישן", -1)):
        post = ProducerPost(
            producer_id=producer.id,
            body=body,
            expires_at=utc_now() + timedelta(days=days),
        )
        db.add(post)
        db.commit()
        url = f"/admin/producers/{producer.id}/posts/{post.id}"
        assert client.delete(url, headers=admin).status_code == 200
        assert client.delete(url, headers=admin).status_code == 404
    assert len(mails) == 1
    assert "\"חלות לשבת" in mails[0]["body"] and "…\"" in mails[0]["body"]
    assert f"{israel_today():%d.%m.%Y}" in mails[0]["body"]


# --- «מאומת» ---


def _grant(client, admin, producer):
    r = client.post(
        f"/admin/producers/{producer.id}/grant-verified",
        json={"doc_type": "license"},
        headers=admin,
    )
    assert r.status_code == 200, r.text


def test_the_verified_badge_given_corrected_and_removed(client, db, admin, mails):
    producer, _ = _owned(db)
    _grant(client, admin, producer)
    _grant(client, admin, producer)  # a correction is no news
    for _ in range(2):
        client.post(f"/admin/producers/{producer.id}/revoke-verified", headers=admin)
    assert [m["kind"] for m in mails] == ["verified_given", "verified_removed"]
    assert SHOWING in mails[0]["body"]


def test_a_lapsed_licence_never_reads_as_showing(client, db, admin, mails):
    producer, _ = _owned(db, license_expires_at=israel_today() - timedelta(days=1))
    _grant(client, admin, producer)
    assert SHOWING not in mails[0]["body"]
    client.post(f"/admin/producers/{producer.id}/revoke-verified", headers=admin)
    assert len(mails) == 1  # the page had already dropped it


# --- order copies ---


def _owed(db):
    db.expire_all()
    return db.query(EmailOutbox).filter_by(kind="order_copies_stopped").all()


def test_the_third_failed_copy_is_told_once(db, monkeypatch):
    Wire(monkeypatch, wa_outcome="failed", http_status=400)
    shop = Shop(db)
    dest = add_destination(db, shop, "whatsapp", "972529876543")
    for sends in range(1, 5):
        owe_now(db, stored_order(db, shop), dest)
        lane.dispatch_copies_due(db)
        assert len(_owed(db)) == (1 if sends >= 3 else 0)
    [row] = _owed(db)
    assert row.to_email == shop.owner.email
    assert "אל \"0529876543\"" in row.body


def test_a_blocked_whatsapp_copy_is_told_as_final(db, monkeypatch):
    Wire(monkeypatch, wa_outcome="opted_out")
    shop = Shop(db)
    dest = add_destination(db, shop, "whatsapp", "972529876543")
    owe_now(db, stored_order(db, shop), dest)
    lane.dispatch_copies_due(db)
    [row] = _owed(db)
    assert "מהכתובת \"0529876543\" ביקשו להפסיק" in row.body


def test_an_unsubscribe_is_told_once_and_says_it_is_final(db):
    shop = Shop(db)
    dest = add_destination(db, shop, label="סניף חיפה")
    token = lane.unsubscribe_token(dest.id)
    assert lane.opt_out_by_token(db, token)
    assert lane.opt_out_by_token(db, token)
    [row] = _owed(db)
    assert "מהכתובת של \"סניף חיפה\" ביקשו להפסיק" in row.body
    assert "אי אפשר להוסיף שוב" in row.body


def test_a_removed_address_that_unsubscribes_is_no_news(db):
    shop = Shop(db)
    dest = add_destination(db, shop, removed_at=utc_now())
    assert lane.opt_out_by_token(db, lane.unsubscribe_token(dest.id))
    assert _owed(db) == []
