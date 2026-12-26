"""MEH-3506: an answer the business has not gone over for half a year is asked
about again: on the owner's profile (`stale_faq_ids`), by «כן, עדיין נכונה»,
and in the monthly email, whose confirm link stamps it too."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import update

from app.models.producer_faqs import ProducerFaq
from app.services import page_freshness as pf
from app.services.producer_faqs import FAQ_STALE_AFTER, stale_query
from conftest import auth_header, make_producer, make_user

OLD = FAQ_STALE_AFTER + timedelta(days=1)
FRESH = FAQ_STALE_AFTER - timedelta(days=1)


def _owner(db, *ages, status="approved"):
    """A business with one answer per age, oldest question first as written."""
    producer = make_producer(db, name=f"ישן {uuid4().hex[:6]}", status=status)
    user = make_user(db, role="producer", email=f"s-{uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    rows = []
    for n, age in enumerate(ages):
        row = ProducerFaq(
            producer_id=producer.id, question=f"שאלה {n}?", answer=f"תשובה {n}"
        )
        db.add(row)
        db.commit()
        _age(db, row, age)
        rows.append(row)
    db.commit()
    return producer, user, rows


def _age(db, row, age):
    when = datetime.now(timezone.utc) - age
    db.execute(update(ProducerFaq).where(ProducerFaq.id == row.id).values(updated_at=when))
    db.commit()
    db.refresh(row)


def _stale(client, user):
    r = client.get("/producers/me", headers=auth_header(user))
    assert r.status_code == 200, r.text
    return r.json()["stale_faq_ids"]


@pytest.mark.parametrize(
    "ages, expected", [((), []), ((FRESH,), []), ((OLD,), [0]), ((OLD, FRESH, OLD * 2), [2, 0])]
)
def test_the_profile_names_the_old_answers_oldest_first(client, db, ages, expected):
    _, user, rows = _owner(db, *ages)
    assert _stale(client, user) == [str(rows[n].id) for n in expected]


def test_the_public_page_does_not_say_it(client, db):
    producer, _, _ = _owner(db, OLD)
    r = client.get(f"/producers/{producer.slug or producer.id}")
    assert r.status_code == 200, r.text
    assert "stale_faq_ids" not in r.json()


def test_still_right_moves_the_date_and_keeps_the_text(client, db):
    _, user, (row, other) = _owner(db, OLD, OLD)
    r = client.post(f"/producers/me/faqs/{row.id}/confirm", headers=auth_header(user))
    assert r.status_code == 200, r.text
    assert _stale(client, user) == [str(other.id)]
    db.refresh(row)
    assert (row.question, row.answer) == ("שאלה 0?", "תשובה 0")


def test_saving_it_unchanged_is_also_a_yes(client, db):
    _, user, (row,) = _owner(db, OLD)
    r = client.put(
        f"/producers/me/faqs/{row.id}",
        json={"question": row.question, "answer": row.answer},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    assert _stale(client, user) == []


def test_confirm_access(client, db):
    _, user, (row,) = _owner(db, OLD)
    _, stranger, _ = _owner(db)
    consumer = make_user(db, role="consumer", email=f"c-{uuid4().hex[:8]}@example.com")
    url = f"/producers/me/faqs/{row.id}/confirm"
    assert client.post(url).status_code == 401
    assert client.post(url, headers=auth_header(consumer)).status_code == 403
    assert client.post(url, headers=auth_header(stranger)).status_code == 404
    assert _stale(client, user) == [str(row.id)]


def _mail(old_answer=None, name="מאפייה"):
    return pf.build_email(name, "https://c", "https://d", old_answer=old_answer)[1]


def test_the_email_without_an_old_answer_is_as_it_was():
    body = _mail()
    assert "{" not in body and "חצי שנה" not in body
    assert "עדיין נכונים?\n\nכן, הכול נכון:\nhttps://c\n" in body


def test_the_email_shows_the_answer_before_the_yes_link():
    body = _mail(("יש {answer}?", "כן, {confirm_url}"))
    assert "עדיין נכונה?\nהשאלה: יש {answer}?\nהתשובה שלכם: כן, {confirm_url}\n\nכן, הכול נכון:\nhttps://c\n" in body


def test_the_link_in_the_email_stamps_page_and_answer(client, db):
    producer, user, (older, newer) = _owner(db, OLD * 2, OLD)
    asked = pf._old_answer(db, producer.id, datetime.now(timezone.utc))
    assert asked == (older.id, "שאלה 0?", "תשובה 0")
    token = pf.create_confirm_token(producer.id, faq_id=asked[0])
    assert client.post("/page-freshness/confirm", json={"token": token}).status_code == 200
    assert _stale(client, user) == [str(newer.id)]
    db.refresh(producer)
    assert producer.last_confirmed_at is not None


def test_a_link_for_a_deleted_or_foreign_answer_still_confirms_the_page(client, db):
    producer, _, _ = _owner(db)
    _, _, (foreign,) = _owner(db, OLD)
    for faq_id in (uuid4(), foreign.id):
        token = pf.create_confirm_token(producer.id, faq_id=faq_id)
        assert client.post("/page-freshness/confirm", json={"token": token}).status_code == 200
    assert stale_query(db, foreign.producer_id).count() == 1


def test_send_puts_the_old_answer_in_the_mail(db, monkeypatch):
    producer, user, (row,) = _owner(db, OLD)
    producer.created_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=90)
    user.email_verified = True
    db.commit()
    bodies = []
    monkeypatch.setattr(pf, "send_email", lambda to, s, body, **k: bodies.append(body))
    monkeypatch.setattr(pf, "freshness_enabled", lambda: True)
    monkeypatch.setattr(pf, "NO_SEND_WEEKDAYS", ())
    monkeypatch.setattr(pf, "LAST_SEND_DAY", 31)
    monkeypatch.setattr(pf.prefs, "rest_day_today", lambda day=None: False)
    pf.send_freshness_emails(db)
    assert len(bodies) == 1 and "השאלה: שאלה 0?\nהתשובה שלכם: תשובה 0\n" in bodies[0]
    url = next(line for line in bodies[0].splitlines() if "token=" in line)
    assert pf.decode_confirm_token(url.split("token=")[1]) == (producer.id, row.id)
