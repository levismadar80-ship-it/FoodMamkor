"""MEH-2602: the mails the staging sweep (29/10) found missing.

Approving a recipe or a kashrut certificate, a new review, and an owner's
reply all sent nothing. Experiences already mailed on every outcome
(test_meh1176); these assert the same for the other surfaces, through the
public endpoints, by capturing the one send_email the new module calls.

Every positive case has a negative twin (an edit, a second reply, a business
with no owner account) so a module that mailed on everything cannot pass.

DISCRIMINATION: with the new module present but the three routers reverted to
staging, 7 failed and 1 passed — the survivor is the no-owner control, which
asserts silence and is not evidence. (On the bare pre-2602 tree all 8 error at
the fixture, because the module does not exist; that run proves nothing.)
"""

from datetime import timedelta

import pytest

from app.models import ProducerWhatsAppClick
from app.models.models import KashrutBadgeRequest, ProducerRecipe, ProducerReview
from app.utils.clock import israel_today
from tests.conftest import auth_header, make_producer, make_user

BODY = "המוצרים מדהימים ואוהבת את השירות!"


@pytest.fixture
def sent(monkeypatch):
    from app.services import content_notifications

    box = []
    monkeypatch.setattr(
        content_notifications,
        "send_email",
        lambda to, subject, body, **_: box.append((to, subject, body)),
    )
    return box


def _owned_producer(db, email="owner@example.com"):
    producer = make_producer(db, name="מאפיית השדה")
    producer.slug = "maafiyat-hasade"
    owner = make_user(db, email=email, role="producer")
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


def _recipe(db, producer):
    recipe = ProducerRecipe(
        producer_id=producer.id,
        title="לחם מחמצת",
        ingredients="א" * 20,
        instructions="ב" * 20,
        moderation_status="pending",
        published=False,
    )
    db.add(recipe)
    db.commit()
    db.refresh(recipe)
    return recipe


# --- recipes ---


def test_recipe_approval_mails_the_owner(client, db, sent):
    producer, owner = _owned_producer(db)
    recipe = _recipe(db, producer)
    admin = make_user(db, role="admin")

    r = client.post(f"/admin/recipes/{recipe.id}/approve", headers=auth_header(admin))

    assert r.status_code == 200, r.text
    assert [s[0] for s in sent] == [owner.email]
    assert "לחם מחמצת" in sent[0][1]
    assert f"/maafiyat-hasade/recipes/{recipe.id}" in sent[0][2]


def test_recipe_change_request_mails_the_feedback(client, db, sent):
    producer, owner = _owned_producer(db)
    recipe = _recipe(db, producer)
    admin = make_user(db, role="admin")

    r = client.post(
        f"/admin/recipes/{recipe.id}/request-changes",
        json={"feedback": "חסרה כמות\nהקמח"},
        headers=auth_header(admin),
    )

    assert r.status_code == 200, r.text
    assert [s[0] for s in sent] == [owner.email]
    assert "חסרה כמות הקמח" in sent[0][2]  # the line break never reaches the mail


def test_recipe_rejection_mails_the_owner(client, db, sent):
    producer, owner = _owned_producer(db)
    recipe = _recipe(db, producer)
    admin = make_user(db, role="admin")

    r = client.post(
        f"/admin/recipes/{recipe.id}/reject",
        json={"feedback": ""},
        headers=auth_header(admin),
    )

    assert r.status_code == 200, r.text
    assert [s[0] for s in sent] == [owner.email]


def test_control_no_owner_account_no_mail(client, db, sent):
    producer = make_producer(db, name="עסק בלי חשבון")
    recipe = _recipe(db, producer)
    admin = make_user(db, role="admin")

    r = client.post(f"/admin/recipes/{recipe.id}/approve", headers=auth_header(admin))

    assert r.status_code == 200, r.text
    assert sent == []


# --- kashrut ---


def _kashrut_request(db, producer):
    req = KashrutBadgeRequest(
        producer_id=producer.id,
        badge_code="rabanut",
        cert_url="https://res.cloudinary.com/demo/image/upload/v1/cert.jpg",
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    return req


def test_kashrut_approval_mails_the_owner_with_the_expiry(client, db, sent):
    producer, owner = _owned_producer(db)
    req = _kashrut_request(db, producer)
    admin = make_user(db, role="admin")
    expires = israel_today() + timedelta(days=90)

    r = client.post(
        f"/admin/kashrut/{req.id}/approve",
        json={"expires_on": expires.isoformat()},
        headers=auth_header(admin),
    )

    assert r.status_code == 200, r.text
    assert [s[0] for s in sent] == [owner.email]
    assert expires.strftime("%d.%m.%Y") in sent[0][2]


GRANT = {
    "badge_code": "rabanut",
    "cert_url": "https://res.cloudinary.com/demo/image/upload/v1/cert.jpg",
}


def _grant(db, client, producer, **over):
    admin = auth_header(make_user(db, role="admin"))
    soon = (israel_today() + timedelta(days=60)).isoformat()
    return client.post(
        f"/admin/producers/{producer.id}/kashrut",
        json={**GRANT, "expires_on": soon, **over},
        headers=admin,
    )


def test_a_certificate_the_team_attached_mails_the_owner(client, db, sent):
    """MEH-4467: the same badge through the other door told nobody."""
    producer, owner = _owned_producer(db)
    r = _grant(db, client, producer)
    assert r.status_code == 201, r.text
    assert [(s[0], s[1]) for s in sent] == [(owner.email, "מהמקור: תעודת הכשרות אושרה")]


@pytest.mark.parametrize("case", ["no owner account", "certificate badge"])
def test_an_attached_certificate_that_mails_nobody(client, db, sent, case):
    if case == "no owner account":
        r = _grant(db, client, make_producer(db, name="עסק בלי חשבון"))
    else:  # MEH-4159: its own mail waits for wording; this one says «כשרות»
        r = _grant(db, client, _owned_producer(db)[0], badge_code="organic-certified")
    assert r.status_code == 201, r.text
    assert sent == []


def _approve_recipe(db, client, producer):
    admin = auth_header(make_user(db, role="admin"))
    recipe = _recipe(db, producer)
    return client.post(f"/admin/recipes/{recipe.id}/approve", headers=admin)


def _approve_kashrut(db, client, producer):
    admin = auth_header(make_user(db, role="admin"))
    soon = (israel_today() + timedelta(days=60)).isoformat()
    url = f"/admin/kashrut/{_kashrut_request(db, producer).id}/approve"
    return client.post(url, json={"expires_on": soon}, headers=admin)


def _approve_video(db, client, producer):
    admin = auth_header(make_user(db, role="admin"))
    producer.video_pending_provider = "youtube"
    producer.video_pending_id = "dQw4w9WgXcQ"
    db.commit()
    seen = {"provider": "youtube", "id": "dQw4w9WgXcQ"}
    url = f"/admin/producers/{producer.id}/video/approve"
    return client.post(url, json=seen, headers=admin)


@pytest.mark.parametrize("approve", [_approve_recipe, _approve_kashrut, _approve_video])
@pytest.mark.parametrize("status", ["approved", "pending", "inactive"])
def test_an_approval_says_showing_only_when_customers_can_see_it(
    client, db, sent, approve, status
):
    """MEH-4467: a business still waiting, or paused, was told that its recipe
    is showing now, with a link to a page that does not open."""
    producer, _ = _owned_producer(db)
    producer.status = status
    db.commit()
    r = approve(db, client, producer)
    assert r.status_code == 200, r.text
    ((_, subject, body),) = sent
    assert "אושר" in subject
    public = status == "approved"
    assert ("מופיע עכשיו" in body, "maafiyat-hasade" in body) == (public, public)
    assert ("פורסם" in subject) == (public and approve is _approve_recipe)
    assert ("/producer/dashboard" in body) == (not public)


def test_kashrut_rejection_mails_the_notes(client, db, sent):
    producer, owner = _owned_producer(db)
    req = _kashrut_request(db, producer)
    admin = make_user(db, role="admin")

    r = client.post(
        f"/admin/kashrut/{req.id}/reject",
        json={"notes": "התעודה לא קריאה"},
        headers=auth_header(admin),
    )

    assert r.status_code == 200, r.text
    assert [s[0] for s in sent] == [owner.email]
    assert "התעודה לא קריאה" in sent[0][2]


# --- reviews ---


def _reviewer(db, producer, email="buyer@example.com"):
    buyer = make_user(db, email=email)
    db.add(ProducerWhatsAppClick(producer_id=producer.id, user_id=buyer.id))
    db.commit()
    return buyer


def test_new_review_mails_the_owner_once(client, db, sent):
    producer, owner = _owned_producer(db)
    buyer = _reviewer(db, producer)

    r = client.post(
        f"/producers/{producer.id}/reviews",
        json={"stars": 5, "body": BODY},
        headers=auth_header(buyer),
    )
    assert r.status_code == 201, r.text
    assert [s[0] for s in sent] == [owner.email]
    assert "5 מתוך 5" in sent[0][2]

    # An edit of the same review is not news.
    r = client.post(
        f"/producers/{producer.id}/reviews",
        json={"stars": 4, "body": BODY + " עריכה"},
        headers=auth_header(buyer),
    )
    assert r.status_code == 201, r.text
    assert len(sent) == 1


def test_first_owner_reply_mails_the_reviewer_once(client, db, sent):
    producer, owner = _owned_producer(db)
    buyer = _reviewer(db, producer)
    review = ProducerReview(
        producer_id=producer.id, user_id=buyer.id, stars=5, body=BODY
    )
    db.add(review)
    db.commit()

    r = client.put(
        f"/reviews/{review.id}/reply",
        json={"reply": "תודה רבה, שמחנו!"},
        headers=auth_header(owner),
    )
    assert r.status_code == 200, r.text
    assert [s[0] for s in sent] == [buyer.email]
    assert "/p/maafiyat-hasade#reviews" in sent[0][2]

    # Editing the reply does not mail again.
    r = client.put(
        f"/reviews/{review.id}/reply",
        json={"reply": "תודה רבה, שמחנו מאוד!"},
        headers=auth_header(owner),
    )
    assert r.status_code == 200, r.text
    assert len(sent) == 1


def test_owner_written_names_never_break_the_subject_line(monkeypatch):
    """A recipe title and a business name are owner-written; a line break in
    either must not reach the subject (CI reviewer, #3878)."""
    from app.services import content_notifications as cn

    sent = []
    monkeypatch.setattr(
        cn,
        "send_email",
        lambda to, subject, body, test_cause=False, kind=None, headers=None: (
            sent.append(subject)
        ),
    )
    cn.notify_recipe_approved("o@sample.co.il", "עוגה\r\nBcc: x@evil.test", "/x")
    cn.notify_owner_new_review("o@sample.co.il", "מאפייה\nשנייה", 5, "/p/x")
    cn.notify_reviewer_reply("r@sample.co.il", "מאפייה\rשנייה", "/p/x")
    assert len(sent) == 3
    for subject in sent:
        assert "\n" not in subject and "\r" not in subject, subject
