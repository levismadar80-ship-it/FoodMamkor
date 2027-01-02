"""MEH-4096 — «בקשת גישה» on the sign-up warning.

MEH-3884 tells someone signing up that this business already has a page, in
the account o***@…. A staff member (Farmerim, 26/11) had no way to reach that
owner. The button emails the owner her name and address and where to add her
to the team. It grants nothing: the owner adds her, and she accepts.

The target is the page the warning named, found again on the server from the
same phone. The browser never sends a business id, so the button cannot be
pointed at any other business.
"""

import pytest

from app.config import settings
from app.models import AdminSetting
from app.services import access_request
from app.services.business_identity import signup_match
from conftest import auth_header, make_producer, make_user

PHONE = "052-555-1234"
URL = "/producer-access-request"


def _owned(
    db, *, phone=PHONE, email="order@farmerim.com", name="Farmerim", is_test=False
):
    biz = make_producer(db, name=name, status="draft")
    biz.phone = phone
    owner = make_user(db, email=email, role="producer")
    owner.producer_id = biz.id
    owner.is_producer = True
    owner.is_test = is_test
    db.commit()
    return biz, owner


@pytest.fixture
def outbox(monkeypatch):
    sent = []

    def fake_send(to, subject, body, **kw):
        sent.append((to, subject, body, kw.get("test_cause", False)))
        return "skipped_test" if kw.get("test_cause") else "sent"

    monkeypatch.setattr(access_request, "send_email_result", fake_send)
    monkeypatch.setattr(settings, "frontend_url", "https://mehamakor.example")
    return sent


def _ask(
    client, *, phone=PHONE, name="תמר כהן", email="tamar@example.com", headers=None
):
    r = client.post(
        URL, json={"phone": phone, "name": name, "email": email}, headers=headers or {}
    )
    assert r.status_code == 200, r.text
    return r.json()["sent"]


def test_owner_gets_one_email_with_name_address_and_team_link(client, db, outbox):
    _owned(db)
    assert _ask(client) is True
    assert len(outbox) == 1
    to, subject, body, _tc = outbox[0]
    assert to == "order@farmerim.com"
    assert subject == "מהמקור - בקשה להצטרף לצוות של Farmerim"
    assert "תמר כהן" in body and "tamar@example.com" in body
    assert "https://mehamakor.example/producer/dashboard/tools" in body
    assert "הבקשה לא נותנת גישה לחנות שלכם." in body


def test_the_answer_never_carries_the_owner_address(client, db, outbox):
    _owned(db)
    r = client.post(URL, json={"phone": PHONE, "name": "תמר", "email": "t@example.com"})
    assert "order@farmerim.com" not in r.text
    assert set(r.json()) == {"sent"}


def test_no_matching_business_sends_nothing(client, db, outbox):
    _owned(db)
    assert _ask(client, phone="050-777-8888") is False
    assert outbox == []


def _unowned(db, monkeypatch, *, status="draft", admin="admin@example.com"):
    """A page we prepared that nobody has an account for (MEH-4590)."""
    biz = make_producer(db, name="מאפיית הדגמה", status=status)
    biz.phone = PHONE
    db.commit()
    monkeypatch.setattr(settings, "admin_email", admin)
    return biz


def test_a_page_with_no_owner_tells_the_admin(client, db, outbox, monkeypatch):
    biz = _unowned(db, monkeypatch)
    r = client.post(
        URL, json={"phone": PHONE, "name": "תמר כהן", "email": "tamar@example.com"}
    )
    assert r.json() == {"sent": True}  # nothing about the page leaves the server
    (to, subject, body, _tc) = outbox[0]
    assert len(outbox) == 1 and to == "admin@example.com"
    assert "מאפיית הדגמה" in subject
    assert "תמר כהן" in body and "tamar@example.com" in body and "לא מוכיח" in body
    assert f"/admin/producers/{biz.id}/edit?tab=owner" in body
    assert "נמצא \"הקישור לשיוך החשבון\"" in body
    assert "/claim/" not in body  # no link that hands the page over


@pytest.mark.parametrize(
    ("status", "can_hand_over"),
    [("approved", True), ("inactive", True), ("pending", False), ("rejected", False)],
)
def test_the_admin_is_told_what_the_edit_page_can_do(
    client, db, outbox, monkeypatch, status, can_hand_over
):
    """AccountLinkPanel shows no link for a pending or rejected page."""
    _unowned(db, monkeypatch, status=status)
    assert _ask(client) is True
    assert ("ממתינה לאישור או נדחתה" in outbox[0][2]) is not can_hand_over


def test_the_admin_email_has_no_reply_address(client, db, monkeypatch):
    _unowned(db, monkeypatch)
    calls = []
    monkeypatch.setattr(
        access_request, "send_email_result", lambda *a, **k: calls.append(k) or "sent"
    )
    assert _ask(client) is True
    assert calls[0]["reply_to"] is None
    assert calls[0]["kind"] == "admin_shop_request"


def test_no_admin_address_says_not_sent(client, db, outbox, monkeypatch, caplog):
    _unowned(db, monkeypatch, admin="")
    assert _ask(client) is False
    assert outbox == []
    assert "ADMIN_EMAIL is not set" in caplog.text


def test_a_page_with_no_owner_has_the_same_limits(client, db, outbox, monkeypatch):
    _unowned(db, monkeypatch)
    cap = access_request.PER_BUSINESS_PER_DAY
    assert [_direct(db, "p0@example.com") for _ in range(2)] == [True, True]
    assert len(outbox) == 1  # the same person, once a week
    answers = [_direct(db, f"p{i}@example.com") for i in range(1, cap + 1)]
    assert answers[-1] is False
    assert len(outbox) == cap


def test_a_failed_admin_email_is_not_counted(client, db, monkeypatch):
    biz = _unowned(db, monkeypatch)
    monkeypatch.setattr(access_request, "send_email_result", lambda *a, **k: "failed")
    assert _ask(client) is False
    db.expire_all()
    assert db.get(AdminSetting, f"{access_request.KEY_PREFIX}{biz.id}") is None


def test_the_same_person_is_sent_once_a_week(client, db, outbox):
    _owned(db)
    assert _ask(client) is True
    assert _ask(client) is True  # same answer, so the button cannot probe
    assert _ask(client, email="TAMAR@example.com") is True
    assert len(outbox) == 1


def _direct(db, email):
    """The service itself: the route's own per-IP limit (3/hour) would stop a
    loop before the per-business cap is reached."""
    match = signup_match(db, PHONE, None)
    return access_request.request_access(db, match, name="פלונית", email=email)


def test_a_business_gets_at_most_three_a_day(client, db, outbox):
    _owned(db)
    answers = [
        _direct(db, f"p{i}@example.com")
        for i in range(access_request.PER_BUSINESS_PER_DAY + 2)
    ]
    assert len(outbox) == access_request.PER_BUSINESS_PER_DAY
    assert answers[-1] is False


def test_the_route_stops_one_address_after_three_an_hour(client, db, outbox):
    _owned(db)
    for i in range(3):
        _ask(client, email=f"p{i}@example.com")
    r = client.post(
        URL, json={"phone": PHONE, "name": "תמר", "email": "p9@example.com"}
    )
    assert r.status_code == 429


def test_the_day_count_resets_on_the_next_israel_day(client, db, outbox, monkeypatch):
    from datetime import date

    _owned(db)
    monkeypatch.setattr(access_request, "israel_today", lambda: date(2026, 12, 1))
    for i in range(access_request.PER_BUSINESS_PER_DAY):
        _direct(db, f"p{i}@example.com")
    assert _direct(db, "late@example.com") is False
    monkeypatch.setattr(access_request, "israel_today", lambda: date(2026, 12, 2))
    assert _direct(db, "next@example.com") is True
    assert len(outbox) == access_request.PER_BUSINESS_PER_DAY + 1


def test_a_failed_send_is_not_counted(client, db, outbox, monkeypatch):
    _owned(db)
    monkeypatch.setattr(access_request, "send_email_result", lambda *a, **k: "failed")
    assert _ask(client) is False
    monkeypatch.setattr(
        access_request,
        "send_email_result",
        lambda to, s, b, **k: outbox.append((to, s, b, False)) or "sent",
    )
    assert _ask(client) is True
    assert len(outbox) == 1


def test_a_corrupt_saved_row_is_read_as_empty(client, db, outbox):
    biz, _ = _owned(db)
    key = f"{access_request.KEY_PREFIX}{biz.id}"
    db.add(AdminSetting(key=key, value="not json"))
    db.commit()
    assert _ask(client) is True
    assert len(outbox) == 1
    db.expire_all()
    assert '"count": 1' in db.get(AdminSetting, key).value


def test_on_a_full_day_every_address_gets_the_same_answer(client, db, outbox):
    """Rule-5a review 01/12: a repeat, a new address and the owner's own must
    not be told apart once the day is full."""
    _owned(db)
    for i in range(access_request.PER_BUSINESS_PER_DAY):
        assert _direct(db, f"p{i}@example.com") is True
    assert _direct(db, "p0@example.com") is False  # asked this week
    assert _direct(db, "new@example.com") is False
    assert _direct(db, "order@farmerim.com") is False  # the owner
    assert len(outbox) == access_request.PER_BUSINESS_PER_DAY


def test_a_test_requester_is_never_really_emailed_out(client, db, outbox):
    _owned(db)
    me = make_user(db, email="tester@example.com")
    me.is_test = True
    db.commit()
    match = signup_match(db, PHONE, None)
    access_request.request_access(
        db, match, name="בודקת", email="tester@example.com", requester_is_test=True
    )
    assert outbox[0][3] is True


def test_an_unverified_signed_in_email_keeps_the_typed_one(client, db, outbox):
    _owned(db)
    me = make_user(db, email="unverified@example.com")
    me.email_verified = False
    db.commit()
    _ask(client, email="typed@example.com", headers=auth_header(me))
    assert "typed@example.com" in outbox[0][2]


@pytest.mark.parametrize(
    "name",
    [
        "החשבון ייחסם. לאישור https://evil.example/login",
        "evil.example",
        "www evil",  # letters only: allowed, and no link without a dot
        "a1",
    ],
)
def test_a_name_cannot_carry_a_link(client, db, outbox, name):
    _owned(db)
    r = client.post(URL, json={"phone": PHONE, "name": name, "email": "t@example.com"})
    if name == "www evil":
        assert r.status_code == 200
    else:
        assert r.status_code == 422
        assert outbox == []


def test_the_html_email_has_exactly_one_link(client, db, outbox):
    from app.services.email_layout import text_to_html

    _owned(db)
    _ask(client, name="תמר כהן")
    _to, subject, body, _tc = outbox[0]
    assert text_to_html(subject, body).count("href=") == 1


def test_the_owner_asking_for_her_own_page_sends_nothing(client, db, outbox):
    _owned(db)
    assert _ask(client, email="Order@Farmerim.com") is True
    assert outbox == []


def test_the_owners_own_address_is_answered_like_any_other(client, db, outbox):
    """MEH-4900: the same address asking again gets the same answer, whether or
    not it is the owner's."""
    _owned(db)
    answers = {
        email: [_direct(db, email) for _ in range(2)]
        for email in ("order@farmerim.com", "someone@example.com")
    }
    assert answers["order@farmerim.com"] == answers["someone@example.com"]


def test_a_name_cannot_add_a_line_to_the_email(client, db, outbox):
    _owned(db)
    _ask(client, name="תמר\nמזויפת")
    body = outbox[0][2]
    assert "תמר מזויפת" in body and "\nמזויפת" not in body


def test_a_signed_in_users_verified_email_replaces_the_typed_one(client, db, outbox):
    _owned(db)
    me = make_user(db, email="tamar.verified@example.com")
    me.email_verified = True
    db.commit()
    _ask(client, email="someone-else@example.com", headers=auth_header(me))
    assert "tamar.verified@example.com" in outbox[0][2]
    assert "someone-else@example.com" not in outbox[0][2]


def test_a_test_owner_is_never_really_emailed(client, db, outbox):
    _owned(db, is_test=True)
    assert _ask(client) is True
    assert outbox[0][3] is True  # test_cause → the send layer skips it


@pytest.mark.parametrize(
    "body",
    [
        {"phone": PHONE, "name": "תמר", "email": "not-an-email"},
        {"phone": PHONE, "name": "", "email": "t@example.com"},
        {"phone": PHONE, "name": "א" * 81, "email": "t@example.com"},
    ],
)
def test_a_bad_body_is_refused(client, db, outbox, body):
    _owned(db)
    assert client.post(URL, json=body).status_code == 422
    assert outbox == []


# --- «העסק שלכם? לניהול החנות» on the business page itself (MEH-4590) --------


def _live(db, monkeypatch, *, contact=True):
    biz = _unowned(db, monkeypatch, status="approved")
    biz.slug = "demo-bakery"
    biz.phone = PHONE if contact else None
    biz.contact_email = None
    db.commit()
    return biz


def _ask_from_page(client, biz, email="tamar@example.com", headers=None):
    return client.post(
        f"/producers/{biz.id}/ownership-request",
        json={"name": "תמר כהן", "email": email},
        headers=headers or {},
    )


def _offers_link(client, biz, headers=None):
    r = client.get(f"/producers/{biz.id}", headers=headers or {})
    assert r.status_code == 200, r.text
    return r.json()["can_request_ownership"]


def test_page_request_tells_the_admin_whom_to_contact(client, db, outbox, monkeypatch):
    biz = _live(db, monkeypatch)
    biz.contact_email = "saved@example.com"
    db.commit()
    assert _offers_link(client, biz) is True
    r = _ask_from_page(client, biz)
    assert r.json() == {"sent": True, "next": None}  # never the saved phone or email
    [(to, _subject, body, _tc)] = outbox
    assert to == "admin@example.com"
    assert body.startswith("בחנות של מאפיית הדגמה ביקשו לנהל אותה.")
    assert f"ששמורים אצלנו לעסק: {PHONE}, saved@example.com" in body
    assert "tamar@example.com" in body and "לא מוכיח" in body
    assert f"/admin/producers/{biz.id}/edit?tab=owner" in body
    assert "/claim/" not in body


def test_an_owned_page_offers_nothing_and_mails_no_one(client, db, outbox, monkeypatch):
    """A page cached before its owner came must not write to her."""
    biz = _live(db, monkeypatch)
    owner = make_user(db, email="owner@example.com", role="producer")
    owner.producer_id = biz.id
    db.commit()
    assert _offers_link(client, biz) is False
    assert _ask_from_page(client, biz).json() == {"sent": False, "next": None}
    assert outbox == []


def test_no_saved_contact_offers_nothing(client, db, outbox, monkeypatch):
    """The window promises to write to the saved phone or email."""
    biz = _live(db, monkeypatch, contact=False)
    assert _offers_link(client, biz) is False
    assert _ask_from_page(client, biz).json() == {"sent": False, "next": None}
    assert outbox == []


@pytest.mark.parametrize(
    "change", [{"status": "draft"}, {"kind": "organizer"}, {"is_test": True}]
)
def test_a_page_that_is_not_public_is_refused(client, db, outbox, monkeypatch, change):
    biz = _live(db, monkeypatch)
    for field, value in change.items():
        setattr(biz, field, value)
    db.commit()
    admin = make_user(db, email="boss@example.com", role="admin")
    # The trial of the automatic way runs on a test shop, for an admin.
    assert _offers_link(client, biz, auth_header(admin)) is (
        change == {"is_test": True}
    )
    assert _ask_from_page(client, biz).status_code == 404
    assert outbox == []


def test_the_page_and_the_sign_up_share_one_daily_cap(client, db, outbox, monkeypatch):
    biz = _live(db, monkeypatch)
    match = signup_match(db, PHONE, None)
    for i in range(access_request.PER_BUSINESS_PER_DAY):
        access_request.request_access(db, match, name="פלונית", email=f"a{i}@x.co")
    assert _ask_from_page(client, biz).json() == {"sent": False, "next": None}
    assert len(outbox) == access_request.PER_BUSINESS_PER_DAY


def test_with_no_saved_contact_the_admin_is_told_not_to_hand_over():
    match = access_request.IdentityMatch(
        producer_id="x", name="עסק", status="draft", owner_email=None, reasons=[]
    )
    _s, body = access_request.build_unowned_request_email(match, "דנה", "d@x.co", [])
    assert "לא מעבירים את החנות" in body
    assert "הקישור לשיוך החשבון" not in body
