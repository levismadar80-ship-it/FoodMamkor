# ruff: noqa: F811 — a fixture is imported and then named as an argument
"""MEH-4467: the changes that used to happen in silence tell the person they
are about, once, and only when something changed (services/change_notices.py,
services/staff_invite_expiry.py)."""

import threading
import uuid
from contextlib import nullcontext
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import sessionmaker

from app.models import Producer
from app.models.email_outbox import EmailOutbox
from app.models.models import CategoryRequest, ProducerReview
from app.models.producer_staff import ProducerStaff
from app.routers import admin
from app.services import change_notices, staff_invite_expiry
from app.utils.clock import ISRAEL_TZ
from tests._test_meh3263_order_route__common import Shop, flag_on  # noqa: F401
from tests.conftest import auth_header, make_producer, make_user
from tests.test_producer_staff import ACCEPT, INVITES, LEAVE, _invite, _staff, _token
from tests.test_producer_staff import mails  # noqa: F401 — the invite's fixture


@pytest.fixture
def sent(db):
    """Call it for (to, kind, subject, body) of every notice owed since the last
    call. They are read from the queue, where the change's own commit left them:
    nothing that runs after the answer is needed for one to exist."""

    def read():
        db.expire_all()
        rows = db.query(EmailOutbox).filter(EmailOutbox.kind.in_(change_notices.KINDS))
        owed = [(r.to_email, r.kind, r.subject, r.body) for r in rows]
        rows.delete()
        db.commit()
        return owed

    return read


def _admin(db):
    return auth_header(
        make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:8]}@example.com")
    )


def _owned(db, **fields):
    producer = make_producer(db, name="מאפיית השדה", **fields)
    owner = make_user(db, email=f"o{uuid.uuid4().hex[:8]}@example.com", role="producer")
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


def _told(sent):
    return [(to, kind) for to, kind, *_ in sent()]


class _NoDb:
    """A session for a notice's words alone."""

    begin_nested = staticmethod(nullcontext)

    def __init__(self, producer, person):
        self.rows = {Producer: producer}
        self.person = person

    def flush(self):
        pass

    def get(self, model, _id):
        return self.rows.get(model, self.person)


# --- what each email says -------------------------------------------------------


def _said(monkeypatch, notice, *args, products=("לחם",), **kwargs):
    """The one email a notice builds, with no database."""
    producer = SimpleNamespace(
        id=1,
        name="מאפייה\nטובה",
        slug="tova",
        status="approved",
        is_test=False,
        kind="producer",
        products=products,
    )
    person = SimpleNamespace(email="p@example.com", is_test=False, is_blocked=False)
    out = []
    monkeypatch.setattr(
        change_notices,
        "enqueue_email",
        lambda _db, kind, to, subject, body, **_k: out.append((to, subject, body)),
    )
    monkeypatch.setattr(change_notices, "verified_owner", lambda _db, _id: person)
    monkeypatch.setattr(change_notices, "_hidden_still_waits", lambda *_: False)
    if args and args[0] == "producer":
        args = (producer, *args[1:])
    notice(_NoDb(producer, person), *args, **kwargs)
    assert len(out) == 1
    return out[0]


def test_each_notice_names_the_business_and_a_place_to_go(monkeypatch):
    _, subject, text = _said(monkeypatch, change_notices.page_back, "producer")
    assert subject == "החנות של מאפייה טובה שוב באתר מהמקור"
    assert "/p/tova\n" in text
    texts = [text]
    for before, after, word in (
        ("pending", "approved", "אושר"),
        ("pending", "rejected", "לא אישרנו"),
        ("approved", "rejected", "הורדנו"),
    ):
        text = _said(
            monkeypatch, change_notices.testimonial_decided, "producer", before, after
        )[2]
        assert word in text
        texts.append(text)
    for removed, word in ((True, "הסיר אתכם"), (False, "/producer/dashboard/orders")):
        text = _said(
            monkeypatch, change_notices.staff_access_changed, 1, 2, removed=removed
        )[2]
        assert word in text
        texts.append(text)
    for joined in (True, False):
        text = _said(
            monkeypatch, change_notices.staff_changed, 1, "s@example.com", joined=joined
        )[2]
        assert "\u2066s@example.com\u2069" in text and "/tools#staff" in text
        texts.append(text)
    assert not any("!" in text for text in texts)


def test_a_paused_page_is_not_linked(monkeypatch):
    producer = SimpleNamespace(
        id=1, name="מאפייה", slug="tova", is_test=False, status="inactive"
    )
    text = _said(
        monkeypatch, change_notices.testimonial_decided, producer, "pending", "approved"
    )[2]
    assert "/p/tova" not in text and "לקוחות רואים" not in text


def _replied(db):
    producer, owner = _owned(db)
    author = make_user(db, email="author@example.com")
    review = ProducerReview(
        producer_id=producer.id,
        user_id=author.id,
        stars=4,
        body="לחם מצוין",
        reply="תודה",
    )
    db.add(review)
    db.commit()
    return owner, f"/admin/reviews/{review.id}/clear-reply", review


def test_a_notice_that_fails_does_not_undo_the_change(client, db, sent, monkeypatch):
    _, url, review = _replied(db)

    def broken(session, *_a, **_k):
        session.execute(text("SELECT 1 / 0"))

    monkeypatch.setattr(change_notices, "enqueue_email", broken)
    assert client.put(url, headers=_admin(db)).status_code == 200
    assert sent() == []
    assert review.reply is None


def test_a_change_that_was_not_saved_tells_nobody(db, sent):
    producer, _ = _owned(db)
    change_notices.page_back(db, producer)
    db.rollback()
    assert sent() == []


def _hold(db, key):
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": key}
    )


def _both_at_once(db, first, second):
    """`first` runs in `db`, which holds the lock `second` waits for in a
    session of its own. Returns both answers."""
    answers = []

    def late():
        with sessionmaker(bind=db.get_bind(), autoflush=False)() as other:
            answers.append(second(other))

    run = threading.Thread(target=late)
    run.start()
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'"
        " AND datname = current_database()"
    )
    with db.get_bind().connect() as watch:
        while run.is_alive() and not watch.execute(waiting).scalar():
            watch.rollback()
    assert run.is_alive(), "the second one did not wait"
    answers.append(first(db))
    run.join(timeout=20)
    return answers


def test_two_presses_at_once_bring_the_page_back_once(db, sent, monkeypatch):
    monkeypatch.setattr(admin, "_assert_approvable", lambda *_a: None)
    producer, owner = _owned(db, status="inactive")
    producer_id, by = producer.id, SimpleNamespace(id=owner.id)

    def press(session):
        try:
            admin.toggle_producer_status(
                producer_id,
                BackgroundTasks(),
                expected_status="inactive",
                user=by,
                db=session,
            )
        except HTTPException as refused:
            return refused.status_code
        return 200

    _hold(db, f"toggle:{producer_id}")
    assert sorted(_both_at_once(db, press, press)) == [200, 409]
    assert len(sent()) == 1


# --- through the routes ---------------------------------------------------------


def test_a_screenshot_decision_is_told_once(client, db, sent):
    producer, owner = _owned(db)
    image = str(uuid.uuid4())
    producer.testimonial_images = [
        {
            "id": image,
            "url": "https://x/1.png",
            "status": "pending",
            "created_at": "2026-12-01",
        }
    ]
    db.commit()
    url, admin = f"/admin/producers/{producer.id}/testimonials/{image}", _admin(db)
    for _ in range(2):  # the second press changes nothing
        assert (
            client.put(url, json={"status": "approved"}, headers=admin).status_code
            == 200
        )
    assert _told(sent) == [(owner.email, "testimonial_decided")]


@pytest.mark.parametrize("answer", ["approved", "rejected", "merged"])
def test_a_category_answer_reaches_the_business_that_asked(client, db, sent, answer):
    producer, owner = _owned(db)
    asked = CategoryRequest(
        producer_id=producer.id, requested_name="תבלינים", status="pending"
    )
    guest = CategoryRequest(requested_name="תבלינים", status="pending")
    db.add_all([asked, guest])
    db.commit()
    admin = _admin(db)
    for row in (asked, asked, guest):
        r = client.patch(
            f"/admin/category-requests/{row.id}",
            json={"status": answer, "admin_notes": "הערה פנימית"},
            headers=admin,
        )
        assert r.status_code == 200, r.text
    [(to, kind, _, body)] = sent()
    assert (to, kind) == (owner.email, "category_request_answered")
    assert "תבלינים" in body and "הערה פנימית" not in body


def test_the_author_hears_when_a_review_is_hidden_and_when_it_is_back(client, db, sent):
    producer, _ = _owned(db)
    author = make_user(db, email="author@example.com")
    review = ProducerReview(
        producer_id=producer.id,
        user_id=author.id,
        stars=4,
        body="לחם מצוין, קניתי פעמיים",
    )
    db.add(review)
    db.commit()
    admin = _admin(db)

    def press(door):
        r = client.put(f"/admin/reviews/{review.id}/{door}", headers=admin)
        assert r.status_code == 200, r.text
        return [(subject, body) for _to, _kind, subject, body in sent()]

    [(subject, _)] = press("hide")
    assert subject == "הביקורת שלכם על מאפיית השדה לא מוצגת באתר"
    assert press("hide") == []
    review.edited_after_hidden_at = datetime.now(timezone.utc)
    db.commit()
    [(_, body)] = press("hide")
    assert "אחרי העריכה שלכם" in body
    [(subject, _)] = press("unhide")
    assert subject == "הביקורת שלכם על מאפיית השדה שוב באתר"
    assert press("unhide") == []
    press("hide")
    producer.status = "inactive"
    db.commit()
    assert press("unhide") == []  # the page itself is off the site


@pytest.mark.parametrize("hidden", [False, True])
def test_the_author_hears_when_the_admin_deletes_a_review(client, db, sent, hidden):
    producer, _ = _owned(db)
    author = make_user(db, email="author@example.com")
    by_admin, by_author = (
        ProducerReview(
            producer_id=business.id,
            user_id=author.id,
            stars=4,
            body="לחם מצוין",
            is_hidden=hidden and business is producer,
        )
        for business in (producer, _owned(db)[0])
    )
    db.add_all([by_admin, by_author])
    db.commit()
    for row, who in ((by_admin, _admin(db)), (by_author, auth_header(author))):
        assert client.delete(f"/reviews/{row.id}", headers=who).status_code == 200
    # A hidden one was told when it was hidden; her own delete is not news.
    assert _told(sent) == ([] if hidden else [(author.email, "review_visibility")])


def test_the_business_hears_that_its_reply_was_removed(client, db, sent):
    owner, url, _ = _replied(db)
    admin = _admin(db)
    for _ in range(2):
        r = client.put(url, headers=admin)
        assert r.status_code == 200, r.text
    assert _told(sent) == [(owner.email, "reply_removed")]


def test_the_team_hears_who_joined_what_changed_and_who_left(
    client, db, flag_on, mails, sent
):
    shop = Shop(db)
    person = _staff(client, db, shop, mails)
    owner = shop.owner.email
    assert _told(sent) == [(owner, "staff_news")]
    row = db.query(ProducerStaff).filter_by(user_id=person.id).one()

    sent()
    for scope in ("deliveries", "deliveries"):
        r = client.patch(
            f"{INVITES}/{row.id}", json={"orders_scope": scope}, headers=shop.headers
        )
        assert r.status_code == 200, r.text
    assert _told(sent) == [(person.email, "staff_access")]

    sent()
    assert client.delete(LEAVE, headers=auth_header(person)).status_code == 204
    assert _told(sent) == [(owner, "staff_news")]

    sent()
    again = _staff(client, db, shop, mails, email="other@example.com")
    row = db.query(ProducerStaff).filter_by(user_id=again.id).one()
    sent()
    assert client.delete(f"{INVITES}/{row.id}", headers=shop.headers).status_code == 204
    assert _told(sent) == [(again.email, "staff_access")]


def test_a_withdrawn_or_rescoped_invite_tells_nobody(client, db, flag_on, mails, sent):
    shop = Shop(db)
    _invite(client, shop, "new@example.com")
    row = db.query(ProducerStaff).one()
    url = f"{INVITES}/{row.id}"
    assert (
        client.patch(
            url, json={"orders_scope": "deliveries"}, headers=shop.headers
        ).status_code
        == 200
    )
    assert client.delete(url, headers=shop.headers).status_code == 204
    assert sent() == []


def test_a_test_business_tells_nobody(client, db, flag_on, mails, sent):
    shop = Shop(db)
    shop.producer.is_test = True
    db.commit()
    person = make_user(db, email="s@example.com")
    _invite(client, shop, person.email)
    r = client.post(ACCEPT, json={"token": _token(mails)}, headers=auth_header(person))
    assert r.status_code == 200, r.text
    assert sent() == []


# --- the invite nobody answered ---------------------------------------------------

MONDAY = date(2026, 12, 14)


def _at(day, hour):
    return datetime(day.year, day.month, day.day, hour, 30, tzinfo=ISRAEL_TZ)


def _lapses(db, producer, owner, email, when, status="pending"):
    db.add(
        ProducerStaff(
            producer_id=producer.id,
            invited_email=email,
            token_hash=uuid.uuid4().hex * 2 if status == "pending" else None,
            status=status,
            invited_by=owner.id,
            created_at=when - timedelta(days=7),
            expires_at=when,
        )
    )
    db.commit()


def test_the_owner_hears_once_about_invites_that_lapsed(db):
    producer, owner = _owned(db)
    sunday = MONDAY - timedelta(days=1)
    _lapses(db, producer, owner, "a@example.com", _at(sunday, 11))
    _lapses(db, producer, owner, "b@example.com", _at(sunday, 20))
    _lapses(db, producer, owner, "today@example.com", _at(MONDAY, 8))
    run = staff_invite_expiry.send_expired_invites
    assert run(db, now=_at(MONDAY, 10)) == 0  # not the hour
    assert run(db, now=_at(MONDAY, 9)) == 1
    assert run(db, now=_at(MONDAY, 9)) == 0  # a second replica
    row = db.query(EmailOutbox).filter_by(kind=staff_invite_expiry.KIND).one()
    assert row.to_email == owner.email
    assert "a@example.com" in row.body and "b@example.com" in row.body
    assert "today@example.com" not in row.body


def test_two_servers_at_the_same_minute_write_one_email(db):
    """A real second session: the first run holds the day's lock until it
    commits, and the second then reads that the day is done."""
    producer, owner = _owned(db)
    _lapses(db, producer, owner, "a@example.com", _at(MONDAY - timedelta(days=1), 11))

    def run(session):
        return staff_invite_expiry.send_expired_invites(session, now=_at(MONDAY, 9))

    _hold(db, staff_invite_expiry.KIND)
    assert sorted(_both_at_once(db, run, run)) == [0, 1]
    assert db.query(EmailOutbox).filter_by(kind=staff_invite_expiry.KIND).count() == 1


def test_an_invite_that_lapsed_on_shabbat_waits_for_sunday(db):
    producer, owner = _owned(db)
    saturday = MONDAY - timedelta(days=2)
    _lapses(db, producer, owner, "a@example.com", _at(saturday - timedelta(days=1), 20))
    run = staff_invite_expiry.send_expired_invites
    assert run(db, now=_at(saturday, 9)) == 0
    assert run(db, now=_at(saturday + timedelta(days=1), 9)) == 1


def test_one_invite_and_many_read_right():
    one = staff_invite_expiry.build_expired_email(["a@example.com"])
    many = staff_invite_expiry.build_expired_email(["a@example.com", "b@example.com"])
    assert one[0] == many[0] == "ההצטרפות לצוות לא הושלמה"
    assert "7 ימים" in one[1] and "/tools#staff" in many[1]
