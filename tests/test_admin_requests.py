"""The admin screen «פניות»: what people wrote to us, and the mark «נענה».

refs MEH-4467. Before it a report and a request for a new link were an email
with no row, and a WhatsApp message to our number was on no screen at all.
"""

from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

import pytest

from app.models import ContactMessage, InboundMessage, ProducerReview
from app.routers import producer_claim, report_info
from app.services import request_inbox, review_reports
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user

URL = "/admin/requests"


@pytest.fixture
def admin(db):
    return auth_header(make_user(db, role="admin"))


def _list(client, admin, state="waiting"):
    answer = client.get(URL, params={"state": state}, headers=admin)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _mark(client, admin, item, answered=True):
    return client.post(
        f"{URL}/answered",
        json={"source": item["source"], "ids": item["ids"], "answered": answered},
        headers=admin,
    )


def _chat(db, body, phone="972501234567", minutes_ago=0, **more):
    row = InboundMessage(
        from_phone=phone,
        body=body,
        received_at=utc_now() - timedelta(minutes=minutes_ago),
        **more,
    )
    db.add(row)
    db.commit()
    return row


def test_only_an_admin_reads_and_marks(client, db):
    owner = auth_header(make_user(db, role="producer"))
    body = {"source": "contact", "ids": [str(uuid4())], "answered": True}
    assert client.get(URL).status_code == 401
    assert client.get(URL, headers=owner).status_code == 403
    assert client.post(f"{URL}/answered", json=body).status_code == 401
    assert client.post(f"{URL}/answered", json=body, headers=owner).status_code == 403


def test_a_contact_message_waits_until_it_is_marked_and_comes_back(client, db, admin):
    with patch("app.routers.marketing._send_contact_email"):
        client.post(
            "/contact",
            json={
                "name": "דנה",
                "email": "dana@example.com",
                "message": "איך מצטרפים?",
            },
        )
    [item] = _list(client, admin)
    assert (item["source"], item["name"], item["email"]) == (
        "contact",
        "דנה",
        "dana@example.com",
    )
    assert "איך מצטרפים?" in item["text"]
    assert _list(client, admin, "answered") == []

    assert _mark(client, admin, item).status_code == 204
    assert _list(client, admin) == []
    [done] = _list(client, admin, "answered")
    assert done["ids"] == item["ids"] and done["answered_at"]

    assert _mark(client, admin, item, answered=False).status_code == 204
    assert [i["ids"] for i in _list(client, admin)] == [item["ids"]]


def _order_problem(client, producer_id, topic="order"):
    """What her message becomes in the mail to us."""
    with patch("app.routers.marketing.send_email") as sent:
        answer = client.post(
            "/contact",
            json={
                "name": "דנה",
                "email": "dana@example.com",
                "message": "חסר מוצר, ובית העסק לא ענה",
                "topic": topic,
                "producer_id": producer_id,
            },
        )
    assert answer.status_code == 200, answer.text
    return sent.call_args.args[2] if sent.called else ""


def test_an_order_problem_names_the_business_and_counts_the_earlier_ones(
    client, db, admin, monkeypatch
):
    """MEH-4118: the buyer wrote to the business first, so what reaches us is a
    problem it left open, and the second one says so."""
    monkeypatch.setattr("app.config.settings.contact_email", "us@example.com")
    shop, other = make_producer(db, name="מאפיית רותי"), make_producer(db)
    first = _order_problem(client, str(shop.id))
    assert "בית העסק: מאפיית רותי\n" in first
    second = _order_problem(client, str(shop.id))
    assert "בית העסק: מאפיית רותי (2 פניות ב-90 הימים האחרונים)" in second
    _order_problem(client, str(other.id))

    items = _list(client, admin)
    assert sorted((i["producer_name"], i["order_problems"]) for i in items) == sorted(
        [("מאפיית רותי", 2), ("מאפיית רותי", 2), (other.name, 1)]
    )


def test_an_old_order_problem_is_not_counted(client, db, admin):
    shop = make_producer(db)
    _order_problem(client, str(shop.id))
    db.query(ContactMessage).update(
        {"created_at": utc_now() - timedelta(days=request_inbox.ORDER_PROBLEM_DAYS + 1)}
    )
    db.commit()
    _order_problem(client, str(shop.id))
    assert [i["order_problems"] for i in _list(client, admin)] == [1, 1]


@pytest.mark.parametrize("bad", ["not-an-id", str(uuid4())])
def test_a_broken_business_link_never_costs_her_the_message(client, db, admin, bad):
    _order_problem(client, bad)
    [item] = _list(client, admin)
    assert item["producer_id"] is None and item["order_problems"] == 0
    assert "חסר מוצר" in item["text"]


def test_only_a_message_about_an_order_keeps_the_business(client, db, admin):
    _order_problem(client, str(make_producer(db).id), topic="general")
    [item] = _list(client, admin)
    assert item["producer_id"] is None


def test_a_message_from_before_the_screen_is_not_listed(client, db, admin):
    db.add(ContactMessage(name="א", email="a@example.com", message="ישן"))
    db.commit()
    assert _list(client, admin) == _list(client, admin, "answered") == []


def test_wrong_details_keep_a_row_without_the_reply_address(client, db, admin):
    producer = make_producer(db, name="חוות הבדיקה")
    with patch("app.routers.report_info.send_email") as mail:
        client.post(
            "/reports/producer-info",
            json={
                "producer_slug": str(producer.id),
                "message": "הטלפון שגוי",
                "reporter_email": "me@example.com",
            },
        )
    assert "me@example.com" in mail.call_args.args[2]
    [item] = _list(client, admin)
    assert (item["source"], item["producer_name"], item["text"]) == (
        "wrong_info",
        "חוות הבדיקה",
        "הטלפון שגוי",
    )
    # /privacy: «הוא מגיע אלינו רק בהודעת מייל».
    row = db.query(ContactMessage).one()
    assert "me@example.com" not in f"{row.name}{row.email}{row.message}"


def test_a_reported_review_says_which_review_and_not_its_text(client, db, admin):
    review_reports.reset_for_tests()
    producer = make_producer(db)
    review = ProducerReview(
        producer_id=producer.id, user_id=make_user(db).id, stars=2, body="טקסט הביקורת"
    )
    db.add(review)
    db.commit()
    body = {
        "producer_slug": str(producer.id),
        "review_id": str(review.id),
        "reason": "other",
        "details": "זה לא אצלנו",
        "reporter_email": "me@example.com",
    }
    with patch("app.routers.report_info.send_email"):
        for _ in range(2):  # the second one is the same report again
            assert client.post("/reports/review", json=body).status_code == 204
    [item] = _list(client, admin)
    assert item["source"] == "review_report"
    assert "סיבה אחרת" in item["text"] and "2★" in item["text"]
    assert "זה לא אצלנו" in item["text"]
    assert "טקסט הביקורת" not in item["text"]
    assert "me@example.com" not in item["text"]


def test_a_request_for_a_new_link_names_the_business(client, db, admin, monkeypatch):
    producer = make_producer(db, name="מאפייה", status="draft")
    monkeypatch.setattr(producer_claim, "link_producer_id", lambda *a, **k: producer.id)
    monkeypatch.setattr(
        producer_claim, "notify_admin_claim_link_requested", lambda *a, **k: None
    )
    producer_claim._new_link_last_notice.clear()
    r = client.post("/producer-claim/new-link-request", json={"token": "x" * 20})
    assert r.json() == {"ok": True}
    [item] = _list(client, admin)
    assert (item["source"], item["producer_name"]) == ("new_link", "מאפייה")


def test_a_report_still_goes_out_when_its_row_cannot_be_stored(client, db):
    producer = make_producer(db)
    with (
        patch.object(request_inbox, "ContactMessage", side_effect=RuntimeError("db")),
        patch.object(report_info, "send_email") as mail,
    ):
        r = client.post(
            "/reports/producer-info",
            json={"producer_slug": str(producer.id), "message": "הטלפון שגוי"},
        )
    assert r.status_code == 204
    mail.assert_called_once()


def test_the_email_leaves_before_the_row_is_stored(client, db, monkeypatch):
    """A failed commit expires the business; an email built after it would
    never leave. So the row is the last thing each route does."""
    order = []
    monkeypatch.setattr(
        request_inbox, "keep_request", lambda *a, **k: order.append("row")
    )
    monkeypatch.setattr(report_info, "send_email", lambda *a, **k: order.append("mail"))
    producer = make_producer(db)
    review = ProducerReview(
        producer_id=producer.id, user_id=make_user(db).id, stars=1, body="רע"
    )
    db.add(review)
    db.commit()
    slug = str(producer.id)
    client.post(
        "/reports/producer-info", json={"producer_slug": slug, "message": "x" * 9}
    )
    client.post(
        "/reports/review",
        json={"producer_slug": slug, "review_id": str(review.id), "reason": "fake"},
    )
    assert order == ["mail", "row", "mail", "row"]


def test_a_deleted_business_leaves_its_request(client, db, admin):
    producer = make_producer(db)
    request_inbox.keep_request(db, "wrong_info", message="x", producer_id=producer.id)
    db.delete(producer)
    db.commit()
    [item] = _list(client, admin)
    assert item["producer_id"] is None and item["producer_name"] == ""


def test_several_whatsapp_messages_are_one_person_waiting(client, db, admin):
    _chat(db, "שלום", minutes_ago=9)
    _chat(db, "מי זה?", phone="972507654321", minutes_ago=7)
    _chat(db, "יש מישהו?", minutes_ago=5)
    first, second = _list(client, admin)
    assert (first["phone"], first["text"]) == ("972501234567", "שלום\nיש מישהו?")
    assert second["phone"] == "972507654321"

    # Written after the list was opened: it was not read, so it still waits.
    _chat(db, "ועוד משהו")
    assert _mark(client, admin, first).status_code == 204
    texts = {i["phone"]: i["text"] for i in _list(client, admin)}
    assert texts == {"972501234567": "ועוד משהו", "972507654321": "מי זה?"}
    [done] = _list(client, admin, "answered")
    assert done["text"] == "שלום\nיש מישהו?"


@pytest.mark.parametrize("body", [" הסר ", "הסר\n", "STOP", "[button]", "[reaction]"])
def test_what_nobody_has_to_answer_is_not_listed(client, db, admin, body):
    _chat(db, body)
    assert _list(client, admin) == _list(client, admin, "answered") == []


@pytest.mark.parametrize("body", ["[image]", "[audio]", "אל תסירו אותי בבקשה"])
def test_a_photo_a_recording_and_a_sentence_are(client, db, admin, body):
    # The automatic after-hours reply is not an answer.
    _chat(db, body, bot_replied=True, bot_template_sent="after_hours_response_he_v2")
    assert [i["text"] for i in _list(client, admin)] == [body]


def test_a_whatsapp_message_from_before_the_screen_is_not_listed(client, db, admin):
    row = _chat(db, "ישן")
    row.received_at = request_inbox.WHATSAPP_SINCE - timedelta(minutes=1)
    db.commit()
    assert _list(client, admin) == []


def test_a_confirmed_order_destination_does_not_wait(client, db, admin, monkeypatch):
    from app.routers import whatsapp_webhook

    monkeypatch.setattr(
        whatsapp_webhook.order_destination_verify, "match_inbound", lambda *a: True
    )
    # Through the webhook's own loop: the row must be stored before it is marked.
    whatsapp_webhook._process_messages(
        db,
        [
            {
                "type": "text",
                "id": "wamid.1",
                "from": "972501234567",
                "text": {"body": "קוד אישור לקבלת הזמנות ממהמקור: 123456"},
            }
        ],
        {"persisted": 0, "duplicates": 0, "failed": 0},
    )
    assert db.query(InboundMessage).one().human_replied is True
    assert _list(client, admin) == _list(client, admin, "answered") == []


def test_a_question_beside_a_code_waits_and_can_be_taken_back(
    client, db, admin, monkeypatch
):
    from app.routers import whatsapp_webhook

    monkeypatch.setattr(
        whatsapp_webhook.order_destination_verify, "match_inbound", lambda *a: True
    )
    text = "קוד אישור לקבלת הזמנות ממהמקור: 123456 למה זה לא עובד?"
    whatsapp_webhook._process_messages(
        db,
        [
            {
                "type": "text",
                "id": "wamid.2",
                "from": "972501234567",
                "text": {"body": text},
            }
        ],
        {"persisted": 0, "duplicates": 0, "failed": 0},
    )
    [item] = _list(client, admin)
    assert item["text"] == text
    _mark(client, admin, item)
    assert [i["text"] for i in _list(client, admin, "answered")] == [text]


def test_taking_back_one_answer_leaves_the_earlier_one(client, db, admin):
    for body in ("ראשונה", "שנייה"):
        _chat(db, body)
        [item] = _list(client, admin)
        _mark(client, admin, item)
    newest, oldest = _list(client, admin, "answered")
    assert (newest["text"], oldest["text"]) == ("שנייה", "ראשונה")
    _mark(client, admin, newest, answered=False)
    assert [i["text"] for i in _list(client, admin)] == ["שנייה"]
    assert [i["text"] for i in _list(client, admin, "answered")] == ["ראשונה"]


def test_more_messages_than_one_press_can_mark(client, db, admin, monkeypatch):
    monkeypatch.setattr(request_inbox, "IDS_MAX", 2)
    for n in range(3):
        _chat(db, f"m{n}", minutes_ago=9 - n)
    [item] = _list(client, admin)
    assert item["text"] == "m0\nm1"
    _mark(client, admin, item)
    assert [i["text"] for i in _list(client, admin)] == ["m2"]


def test_marking_what_is_gone_or_from_another_form_is_404(client, db, admin):
    request_inbox.keep_request(db, "wrong_info", message="x")
    [item] = _list(client, admin)
    assert _mark(client, admin, {**item, "source": "contact"}).status_code == 404
    assert _mark(client, admin, {**item, "ids": [str(uuid4())]}).status_code == 404
    assert len(_list(client, admin)) == 1
