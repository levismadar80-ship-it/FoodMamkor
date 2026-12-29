# ruff: noqa: F811 — a fixture is imported and then named as an argument
"""MEH-4467: the changes that used to happen in silence tell the person they
are about, once, and only when something changed (services/change_notices.py,
services/staff_invite_expiry.py)."""

import uuid
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.models import Producer
from app.models.email_outbox import EmailOutbox
from app.models.models import CategoryRequest, ProducerReview
from app.models.producer_staff import ProducerStaff
from app.services import change_notices, staff_invite_expiry
from app.utils.clock import ISRAEL_TZ
from tests._test_meh3263_order_route__common import Shop, flag_on  # noqa: F401
from tests.conftest import auth_header, make_producer, make_user
from tests.test_producer_staff import ACCEPT, INVITES, LEAVE, _invite, _staff, _token
from tests.test_producer_staff import mails  # noqa: F401 — the invite's fixture


@pytest.fixture
def sent(monkeypatch):
    """(to, kind, subject, body) of every notice that would leave."""
    box = []

    def keep(to, subject, body, *, test_cause, kind):
        if not test_cause:
            box.append((to, kind, subject, body))

    monkeypatch.setattr(change_notices, "send_email", keep)
    return box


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
    return [(to, kind) for to, kind, *_ in sent]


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
    tasks = SimpleNamespace(out=[])
    tasks.add_task = lambda _fn, *a, **k: tasks.out.append((*a, k["kind"]))
    db = SimpleNamespace(
        get=lambda model, _id: producer if model is Producer else person
    )
    monkeypatch.setattr(change_notices, "verified_owner", lambda _db, _id: person)
    if args and args[0] == "producer":
        args = (producer, *args[1:])
    notice(db, tasks, *args, **kwargs)
    assert len(tasks.out) == 1
    return tasks.out[0]


def test_each_notice_names_the_business_and_a_place_to_go(monkeypatch):
    _, subject, text, _ = _said(monkeypatch, change_notices.page_back, "producer")
    assert subject == "החנות של מאפייה טובה שוב באתר מהמקור"
    assert text.endswith("/p/tova")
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


def test_a_failed_lookup_does_not_fail_the_change(monkeypatch):
    rolled = []
    db = SimpleNamespace(get=lambda *_: 1 / 0, rollback=lambda: rolled.append(1))
    change_notices.reply_removed(db, None, SimpleNamespace(producer_id=1))
    assert rolled == [1]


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
    assert _told(sent) == [(owner.email, "category_request_answered")]
    assert "תבלינים" in sent[0][3] and "הערה פנימית" not in sent[0][3]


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
        sent.clear()
        r = client.put(f"/admin/reviews/{review.id}/{door}", headers=admin)
        assert r.status_code == 200, r.text
        return [subject for _to, _kind, subject, _body in sent]

    assert press("hide") == ["הביקורת שלכם על מאפיית השדה לא מוצגת באתר"]
    assert press("hide") == []
    review.edited_after_hidden_at = datetime.now(timezone.utc)
    db.commit()
    press("hide")
    assert "אחרי העריכה שלכם" in sent[0][3]
    assert press("unhide") == ["הביקורת שלכם על מאפיית השדה שוב באתר"]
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
    admin = _admin(db)
    for _ in range(2):
        r = client.put(f"/admin/reviews/{review.id}/clear-reply", headers=admin)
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

    sent.clear()
    for scope in ("deliveries", "deliveries"):
        r = client.patch(
            f"{INVITES}/{row.id}", json={"orders_scope": scope}, headers=shop.headers
        )
        assert r.status_code == 200, r.text
    assert _told(sent) == [(person.email, "staff_access")]

    sent.clear()
    assert client.delete(LEAVE, headers=auth_header(person)).status_code == 204
    assert _told(sent) == [(owner, "staff_news")]

    sent.clear()
    again = _staff(client, db, shop, mails, email="other@example.com")
    row = db.query(ProducerStaff).filter_by(user_id=again.id).one()
    sent.clear()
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
    assert sent == []


def test_a_test_business_tells_nobody(client, db, flag_on, mails, sent):
    shop = Shop(db)
    shop.producer.is_test = True
    db.commit()
    person = make_user(db, email="s@example.com")
    _invite(client, shop, person.email)
    r = client.post(ACCEPT, json={"token": _token(mails)}, headers=auth_header(person))
    assert r.status_code == 200, r.text
    assert sent == []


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
