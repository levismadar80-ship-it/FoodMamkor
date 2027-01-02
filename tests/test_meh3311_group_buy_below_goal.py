"""MEH-3311 — a funded group buy that drops below its goal tells those who
stayed, once; when it is back at the goal everyone hears it, once.

Before: a leave reverted funded → open silently, and the one-way latch
(funded_notified_at, MEH-1651) meant a re-crossing sent nothing either.
The latch stays one-way; two more stamps bound each participant to three
emails in all, however often the group flaps, and whoever joins later still
hears once that the group reached its goal (MEH-4467). The business, which
prepares by the count, hears every drop and every return (MEH-4467).
"""

from datetime import timedelta

import pytest

import app.services.group_buy_goal_flap as flap
from app.models.models import GroupBuyCommit, User
from app.services.group_buy_notifications import business_below_goal
from app.utils.clock import utc_now
from conftest import auth_header, make_user
from test_group_buys_api import _make_group_buy, _producer_user

PASSWORD = "Zx7Yp9Mq2Lr4"  # guard-ok: make_user's test default


@pytest.fixture
def mail(monkeypatch):
    """(kind, recipients) per queued batch."""
    calls = []
    monkeypatch.setattr(
        flap,
        "send_below_goal_emails",
        lambda emails, *a, **kw: calls.append(("below", sorted(emails))),
    )
    monkeypatch.setattr(
        flap,
        "send_funded_notifications",
        lambda owner, emails, *a, **kw: calls.append(("funded", sorted(emails), owner)),
    )
    monkeypatch.setattr(
        flap,
        "send_business_news",
        lambda emails, news, **kw: calls.append(("business", emails, news)),
    )
    return calls


def _to_members(mail):
    return [m for m in mail if m[0] != "business"]


def _to_business(mail):
    return [news for kind, _to, news in (m for m in mail if m[0] == "business")]


def _member(db, gb, email):
    user = make_user(db, email=email)
    db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=user.id, quantity=1))
    db.commit()
    return user


def _funded_group(db, members=("a@example.com", "b@example.com")):
    producer, _ = _producer_user(db)
    gb = _make_group_buy(db, producer, status="funded", min_participants=len(members))
    gb.funded_notified_at = utc_now()
    db.commit()
    users = [_member(db, gb, e) for e in members]
    return gb, users


def _leave(client, gb, user):
    return client.delete(f"/group-buys/{gb.id}/commit", headers=auth_header(user))


def _join(client, db, gb, email):
    user = make_user(db, email=email)
    r = client.post(
        f"/group-buys/{gb.id}/commit", json={"quantity": 1}, headers=auth_header(user)
    )
    assert r.status_code == 201, r.text
    return user


def test_dropping_below_goal_tells_those_who_stayed(client, db, mail):
    gb, (a, _b) = _funded_group(db)
    assert _leave(client, gb, a).status_code == 200
    db.refresh(gb)
    assert gb.status == "open"
    assert _to_members(mail) == [("below", ["b@example.com"])]
    assert gb.below_goal_notified_at is not None


def test_a_leave_that_stays_at_goal_tells_only_the_business(client, db, mail):
    gb, (a, _b, _c) = _funded_group(
        db, ("a@example.com", "b@example.com", "c@example.com")
    )
    gb.min_participants = 2
    db.commit()
    assert _leave(client, gb, a).status_code == 200
    db.refresh(gb)
    assert gb.status == "funded"
    # Only the business, which prepares by the count (MEH-4467).
    [(_kind, _to, news)] = mail
    assert news[0] == "group_buy_units_changed"


def test_back_at_goal_mails_every_member_once(client, db, mail):
    gb, (a, _b) = _funded_group(db)
    _leave(client, gb, a)
    _join(client, db, gb, "new@example.com")
    db.refresh(gb)
    assert gb.status == "funded"
    assert _to_members(mail) == [
        ("below", ["b@example.com"]),
        ("funded", ["b@example.com", "new@example.com"], None),
    ]


def test_a_second_flap_is_told_to_the_business_and_the_new_member(client, db, mail):
    gb, (a, _b) = _funded_group(db)
    _leave(client, gb, a)
    newcomer = _join(client, db, gb, "new@example.com")
    _leave(client, gb, newcomer)
    _join(client, db, gb, "again@example.com")
    # Whoever was told once is not told again; the one who joined since is.
    assert _to_members(mail)[2:] == [("funded", ["again@example.com"], None)]
    assert [kind for kind, *_ in _to_business(mail)] == [
        "group_buy_below_goal_business",
        "group_buy_back_at_goal_business",
    ] * 2


def test_whoever_waits_below_the_goal_hears_when_it_is_reached(client, db, mail):
    """Her join email says «נעדכן במייל כשהקבוצה תגיע ליעד», on any flap."""
    gb, (a, b) = _funded_group(db)
    _leave(client, gb, a)
    newcomer = _join(client, db, gb, "new@example.com")  # back at the goal
    _leave(client, gb, newcomer)
    _leave(client, gb, b)
    mail.clear()
    _join(client, db, gb, "first@example.com")
    assert _to_members(mail) == []
    _join(client, db, gb, "second@example.com")
    assert _to_members(mail) == [
        ("funded", ["first@example.com", "second@example.com"], None)
    ]


def test_a_late_joiner_is_not_told_twice(client, db, mail):
    gb, (a, _b) = _funded_group(db)
    _leave(client, gb, a)
    newcomer = _join(client, db, gb, "new@example.com")
    _join(client, db, gb, "late@example.com")  # told on joining (MEH-3289)
    _leave(client, gb, newcomer)
    mail.clear()
    gb.min_participants = 3
    gb.status = "open"
    db.commit()
    _join(client, db, gb, "again@example.com")
    assert _to_members(mail) == [("funded", ["again@example.com"], None)]


def test_the_business_hears_the_count_and_the_goal(client, db, mail):
    gb, (a, _b) = _funded_group(db)
    _leave(client, gb, a)
    _join(client, db, gb, "new@example.com")
    (owner,) = db.query(User.email).filter(User.producer_id == gb.producer_id).one()
    told = [to for kind, to, *_ in mail if kind == "business"]
    assert told == [[owner], [owner]]
    below, back = (body for _kind, _subject, body in _to_business(mail))
    assert "עכשיו יש בה הצטרפות אחת, והיעד הוא 2. כדאי לחכות עם ההכנות." in below
    assert "חזרה ליעד: יש בה עכשיו שתי הצטרפויות. אפשר להמשיך בהכנות." in back
    assert str(gb.id) in back


@pytest.mark.parametrize(
    ("joins", "text"),
    [
        (0, "עכשיו אין בה הצטרפויות"),
        (1, "עכשיו יש בה הצטרפות אחת"),
        (2, "עכשיו יש בה שתי הצטרפויות"),
        (8, "עכשיו יש בה 8 הצטרפויות"),
    ],
)
def test_every_count_reads_as_hebrew(joins, text):
    _kind, _subject, body = business_below_goal("קמח מלא", joins, 10)
    assert f"{text}, והיעד הוא 10." in body


def test_a_deleted_account_tells_like_a_leave(client, db, mail):
    gb, (a, _b) = _funded_group(db)
    r = client.post(
        "/auth/me/delete", json={"password": PASSWORD}, headers=auth_header(a)
    )
    assert r.status_code == 200, r.text
    assert _to_members(mail) == [("below", ["b@example.com"])]
    ((kind, _subject, body),) = _to_business(mail)
    assert kind == "group_buy_below_goal_business"
    assert "הצטרפות אחת" in body  # without the one who left


def test_a_deleted_account_after_the_deadline_keeps_the_group_funded(client, db, mail):
    """The group reached its goal and closed to changes: reopened, the next
    expiry run would cancel it and tell everyone it is not going ahead."""
    gb, (a, _b) = _funded_group(db)
    gb.deadline = utc_now() - timedelta(hours=1)
    db.commit()
    r = client.post(
        "/auth/me/delete", json={"password": PASSWORD}, headers=auth_header(a)
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    assert gb.status == "funded"
    # Only the business, which prepares by the count (MEH-4467).
    [(_kind, _to, news)] = mail
    assert news[0] == "group_buy_units_changed"


def test_a_group_never_announced_as_funded_sends_nothing(client, db, mail):
    gb, (a, _b) = _funded_group(db)
    gb.funded_notified_at = None  # e.g. funded by the owner, not by joins
    db.commit()
    _leave(client, gb, a)
    assert mail == []


def test_below_goal_copy(monkeypatch):
    out = []
    monkeypatch.setattr(
        flap, "send_email", lambda to, s, b, **kw: out.append((to, s, b))
    )
    flap.send_below_goal_emails(["b@example.com"], "קמח מלא", "טחנת הגליל", "gb-1")
    to, subject, body = out[0]
    assert to == "b@example.com"
    assert subject == "מהמקור: הקבוצה \"קמח מלא\" ירדה מתחת ליעד"
    assert "מישהו עזב את הקבוצה \"קמח מלא\" של טחנת הגליל" in body
    assert "ההצטרפות שלכם נשארת בתוקף" in body
    assert body.rstrip().endswith("/group-buys/gb-1\n\nבברכה,\nצוות מהמקור".rstrip())
    assert "@" not in body  # MEH-1651: no contact details in a body
