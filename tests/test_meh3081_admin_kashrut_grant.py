"""MEH-3081 — the admin attaches a kashrut certificate for a business.

19 businesses say «כשר» in their about text and 18 have no owner account, so
nobody could file `POST /producers/me/kashrut-request` for them. The admin now
uploads the photo the business sent (`/upload/kashrut-cert` accepts an admin)
and turns the badge on with `POST /admin/producers/{id}/kashrut`, which stores
an approved request (so the public cert proxy serves it) and applies the same
printed-expiry rule as approve (MEH-2518).

Clock: dates relative to `israel_today()` (testing.md, MEH-2290).
"""

from datetime import timedelta

import uuid

import pytest

from app.models.models import KashrutBadgeRequest
from app.services.kashrut_grant import certificate_expiry
from app.services.trust_tier import RABBINATE_CODE, VALID_BADGE_CODES
from app.utils.clock import israel_today, utc_now
from tests.conftest import auth_header, make_producer, make_user

CERT = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/kashrut/u/x/cert.jpg"


def _body(code="rabanut", days=60, url=CERT):
    return {
        "badge_code": code,
        "cert_url": url,
        "expires_on": (israel_today() + timedelta(days=days)).isoformat(),
    }


def _grant(client, user, producer, **kw):
    return client.post(
        f"/admin/producers/{producer.id}/kashrut",
        json=_body(**kw),
        headers=auth_header(user),
    )


def test_admin_grant_turns_the_badge_on_with_the_printed_date(client, db):
    producer = make_producer(db, name="המתססה")
    admin = make_user(db, role="admin")
    r = _grant(client, admin, producer, days=60)
    assert r.status_code == 201, r.text
    db.refresh(producer)
    assert producer.kashrut_badges == ["rabanut"]
    assert producer.kashrut_verified_at is not None
    assert producer.kashrut_expires_at == certificate_expiry(
        israel_today() + timedelta(days=60)
    )
    req = db.query(KashrutBadgeRequest).filter_by(producer_id=producer.id).one()
    assert (req.status, req.cert_url, req.reviewed_by) == ("approved", CERT, admin.id)


def test_public_cert_list_includes_the_admin_attached_cert(client, db):
    producer = make_producer(db, name="המתססה")
    admin = make_user(db, role="admin")
    assert _grant(client, admin, producer).status_code == 201
    r = client.get(f"/producers/{producer.id}")
    assert r.status_code == 200, r.text
    assert [c["badge_code"] for c in r.json()["kashrut_certs"]] == ["rabanut"]


def test_non_admin_is_refused(client, db):
    producer = make_producer(db, name="המתססה")
    owner = make_user(db, role="producer")
    r = _grant(client, owner, producer)
    assert r.status_code == 403
    db.refresh(producer)
    assert not producer.kashrut_badges


def test_unknown_business_is_404(client, db):
    admin = make_user(db, role="admin")
    r = client.post(
        f"/admin/producers/{uuid.uuid4()}/kashrut",
        json=_body(),
        headers=auth_header(admin),
    )
    assert r.status_code == 404


def test_organizer_is_refused(client, db):
    producer = make_producer(db, name="שוק האיכרים")
    producer.kind = "organizer"
    db.commit()
    admin = make_user(db, role="admin")
    assert _grant(client, admin, producer).status_code == 409
    db.refresh(producer)
    assert not producer.kashrut_badges


def test_unknown_badge_code_is_refused(client, db):
    producer = make_producer(db, name="המתססה")
    admin = make_user(db, role="admin")
    assert _grant(client, admin, producer, code="kosher-ish").status_code == 400


def test_past_expiry_is_refused(client, db):
    producer = make_producer(db, name="המתססה")
    admin = make_user(db, role="admin")
    assert _grant(client, admin, producer, days=-1).status_code == 422


def test_cert_off_cloudinary_is_refused(client, db):
    # The public proxy only fetches res.cloudinary.com; any other host would
    # be a badge whose certificate link is dead.
    producer = make_producer(db, name="המתססה")
    admin = make_user(db, role="admin")
    r = _grant(client, admin, producer, url="https://example.com/cert.jpg")
    assert r.status_code == 422


def test_second_badge_keeps_the_earlier_expiry(client, db):
    producer = make_producer(db, name="המתססה")
    admin = make_user(db, role="admin")
    assert _grant(client, admin, producer, code="rabanut", days=30).status_code == 201
    db.refresh(producer)
    first = producer.kashrut_expires_at
    assert _grant(client, admin, producer, code="mehadrin", days=200).status_code == 201
    db.refresh(producer)
    assert producer.kashrut_badges == ["rabanut", "mehadrin"]
    assert producer.kashrut_expires_at == first


def test_cert_upload_accepts_an_admin_without_a_business(client, db):
    admin = make_user(db, role="admin")
    png = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\rIDATx\x9cc\xf8\x0f"
        b"\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    r = client.post(
        "/upload/kashrut-cert",
        files={"file": ("cert.png", png, "image/png")},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    assert r.json()["url"]


def test_cert_upload_still_refuses_a_consumer(client, db):
    consumer = make_user(db, role="consumer")
    r = client.post(
        "/upload/kashrut-cert",
        files={"file": ("cert.png", b"\x89PNG\r\n\x1a\n" + b"0" * 64, "image/png")},
        headers=auth_header(consumer),
    )
    assert r.status_code == 403


def test_admin_cannot_grant_the_removed_farm_dairy_code(client, db):
    """MEH-4352: «מוצרי חלב מהחווה» is not a kashrut level; the code is gone."""
    producer = make_producer(db, name="חוות בדיקה")
    admin = make_user(db, role="admin")
    r = _grant(client, admin, producer, code="artisan-dairy")
    assert r.status_code == 400, r.text
    db.refresh(producer)
    assert "artisan-dairy" not in (producer.kashrut_badges or [])
    # control: a real code still goes through, so the 400 is about the code
    assert _grant(client, admin, producer, code="rabanut").status_code == 201


def test_owner_cannot_request_the_removed_farm_dairy_code(client, db):
    """MEH-4352, owner side: the request form's POST refuses the code too."""
    producer = make_producer(db, name="חוות בדיקה")
    owner = make_user(db, role="producer", email="owner4352@example.com")
    owner.producer_id = producer.id
    owner.is_producer = True
    db.commit()

    def ask(code):
        return client.post(
            "/producers/me/kashrut-request",
            # the URL form test_meh4159 uses for an owner (CERT is the admin form)
            json={"badge_code": code, "cert_url": "https://res.cloudinary.com/demo/image/upload/v1/farm.jpg"},
            headers=auth_header(owner),
        )

    assert ask("artisan-dairy").status_code == 400
    # control: a real code is accepted, so the 400 is about the code
    assert ask("mehadrin").status_code == 201


# --- MEH-4467: no kashrut badge without the rabbinate's certificate ---------

OTHER_CODES = sorted(VALID_BADGE_CODES - {RABBINATE_CODE})


@pytest.mark.parametrize("code", OTHER_CODES)
def test_grant_needs_the_rabbinate_first(client, db, code):
    producer = make_producer(db, name="מאפיית הבדיקה")
    admin = make_user(db, role="admin")
    r = _grant(client, admin, producer, code=code)
    assert r.status_code == 409, r.text
    assert r.json()["detail"]["code"] == "kashrut_needs_rabbinate"
    db.refresh(producer)
    assert not producer.kashrut_badges
    assert db.query(KashrutBadgeRequest).filter_by(producer_id=producer.id).count() == 0
    # control: after the rabbinate badge the same grant goes through
    assert _grant(client, admin, producer, code="rabanut").status_code == 201
    assert _grant(client, admin, producer, code=code).status_code == 201


def test_an_expired_rabbinate_badge_does_not_carry_another(client, db):
    producer = make_producer(db, name="מאפיית הבדיקה")
    admin = make_user(db, role="admin")
    assert _grant(client, admin, producer, code="rabanut").status_code == 201
    db.refresh(producer)
    producer.kashrut_expires_at = utc_now() - timedelta(days=1)
    row = db.query(KashrutBadgeRequest).filter_by(producer_id=producer.id).one()
    row.expires_on = israel_today() - timedelta(days=1)
    db.commit()
    assert _grant(client, admin, producer, code="badatz").status_code == 409


def _pending(db, producer, code, cert_url=CERT):
    req = KashrutBadgeRequest(
        producer_id=producer.id, badge_code=code, cert_url=cert_url
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    return req


def _approve(client, admin, req):
    return client.post(
        f"/admin/kashrut/{req.id}/approve",
        json={"expires_on": (israel_today() + timedelta(days=60)).isoformat()},
        headers=auth_header(admin),
    )


def test_approve_needs_the_rabbinate_and_the_request_stays_pending(client, db):
    producer = make_producer(db, name="מאפיית הבדיקה")
    admin = make_user(db, role="admin")
    req = _pending(db, producer, "badatz")
    r = _approve(client, admin, req)
    assert r.status_code == 409, r.text
    assert r.json()["detail"]["code"] == "kashrut_needs_rabbinate"
    db.refresh(req)
    assert req.status == "pending"
    assert _approve(client, admin, _pending(db, producer, "rabanut")).status_code == 200
    assert _approve(client, admin, req).status_code == 200


def test_approve_needs_a_photo_of_the_certificate(client, db):
    producer = make_producer(db, name="מאפיית הבדיקה")
    admin = make_user(db, role="admin")
    r = _approve(client, admin, _pending(db, producer, "rabanut", cert_url=None))
    assert r.status_code == 400, r.text
    assert r.json()["detail"]["code"] == "badge_approval_needs_photo"


def test_the_rabbinate_badge_comes_down_last(client, db):
    producer = make_producer(db, name="מאפיית הבדיקה")
    admin = make_user(db, role="admin")
    ids = {
        code: _grant(client, admin, producer, code=code).json()["id"]
        for code in ("rabanut", "badatz")
    }

    def revoke(code):
        return client.post(
            f"/admin/kashrut/{ids[code]}/revoke", json={}, headers=auth_header(admin)
        )

    r = revoke("rabanut")
    assert r.status_code == 409, r.text
    assert r.json()["detail"]["code"] == "kashrut_revoke_others_first"
    db.refresh(producer)
    assert producer.kashrut_badges == ["rabanut", "badatz"]
    assert revoke("badatz").status_code == 200
    assert revoke("rabanut").status_code == 200


def test_the_rabbinate_badge_takes_down_one_that_has_no_certificate(client, db):
    """An old badge with no approved row cannot be revoked by itself, so it
    must not block the rabbinate's revoke for good."""
    producer = make_producer(db, name="מאפיית הבדיקה")
    admin = make_user(db, role="admin")
    row_id = _grant(client, admin, producer, code="rabanut").json()["id"]
    db.refresh(producer)
    producer.kashrut_badges = ["rabanut", "badatz"]
    db.commit()
    r = client.post(
        f"/admin/kashrut/{row_id}/revoke", json={}, headers=auth_header(admin)
    )
    assert r.status_code == 200, r.text
    db.refresh(producer)
    assert producer.kashrut_badges == []
    assert producer.kashrut_verified_at is None


def test_owner_request_needs_a_photo(client, db):
    """No approval without a photo, so no request without one either: it would
    wait for ever."""
    producer = make_producer(db, name="מאפיית הבדיקה")
    owner = make_user(db, role="producer", email="owner4467k@example.com")
    owner.producer_id = producer.id
    owner.is_producer = True
    db.commit()
    r = client.post(
        "/producers/me/kashrut-request",
        json={"badge_code": "rabanut"},
        headers=auth_header(owner),
    )
    assert r.status_code == 400, r.text
    assert r.json()["detail"]["code"] == "badge_request_photo_required"
