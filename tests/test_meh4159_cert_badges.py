"""MEH-4159 — certificate badges (organic, olive oil) and «בעונה».

A certificate badge rides the kashrut request table but keeps its own printed
expiry on its row, never enters producers.kashrut_badges, and shows on the
public page only while that date is today or later. «בעונה» is computed from a
category slug and the Israel month.
"""

from datetime import date, timedelta
from unittest.mock import patch

import pytest

from app.models.models import KashrutBadgeRequest
from app.services import cert_badges
from app.utils.clock import israel_today, utc_now
from tests.conftest import (
    own_cert_url,
    auth_header,
    make_category,
    make_producer,
    make_user,
)

CERT_URL = "https://res.cloudinary.com/demo/image/upload/v1/organic.jpg"


def _setup(db, code):
    producer = make_producer(db, name="משק הזיתים")
    admin = make_user(db, role="admin")
    req = KashrutBadgeRequest(
        producer_id=producer.id, badge_code=code, cert_url=CERT_URL
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    return producer, admin, req


def _approve(client, admin, req, days):
    return client.post(
        f"/admin/kashrut/{req.id}/approve",
        json={"expires_on": (israel_today() + timedelta(days=days)).isoformat()},
        headers=auth_header(admin),
    )


def _public(client, producer):
    return client.get(f"/producers/{producer.id}").json()


def test_approved_certificate_shows_with_its_own_expiry(client, db):
    producer, admin, req = _setup(db, "organic-certified")
    assert _approve(client, admin, req, 200).status_code == 200
    db.refresh(req)
    db.refresh(producer)
    assert req.expires_on == israel_today() + timedelta(days=200)
    # The kashrut fields stay untouched: a certificate is not a kashrut badge.
    assert not producer.kashrut_badges
    assert producer.kashrut_expires_at is None
    body = _public(client, producer)
    assert body["cert_badges"] == ["organic-certified"]
    assert not (body.get("kashrut_badges") or [])
    assert body["kashrut_certs"] == []


def test_expired_certificate_does_not_show(client, db):
    producer, admin, req = _setup(db, "olive-oil-lab")
    assert _approve(client, admin, req, 30).status_code == 200
    req.expires_on = israel_today() - timedelta(days=1)
    db.commit()
    assert _public(client, producer)["cert_badges"] == []


def test_pending_certificate_does_not_show(client, db):
    producer, _admin, _req = _setup(db, "olive-oil-lab")
    assert _public(client, producer)["cert_badges"] == []


def test_lab_test_wins_over_the_board_mark(client, db):
    producer, admin, lab = _setup(db, "olive-oil-lab")
    board = KashrutBadgeRequest(
        producer_id=producer.id, badge_code="olive-oil-board", cert_url=CERT_URL
    )
    db.add(board)
    db.commit()
    assert _approve(client, admin, lab, 60).status_code == 200
    assert _public(client, producer)["cert_badges"] == ["olive-oil-lab"]
    assert _approve(client, admin, board, 60).status_code == 200
    assert _public(client, producer)["cert_badges"] == ["olive-oil-lab"]


def test_revoked_certificate_stops_showing(client, db):
    producer, admin, req = _setup(db, "organic-certified")
    assert _approve(client, admin, req, 90).status_code == 200
    r = client.post(
        f"/admin/kashrut/{req.id}/revoke",
        json={"notes": "התעודה בוטלה"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    assert _public(client, producer)["cert_badges"] == []


def test_admin_grant_stores_the_certificate_expiry(client, db):
    producer = make_producer(db, name="שמן מהגליל")
    admin = make_user(db, role="admin")
    r = client.post(
        f"/admin/producers/{producer.id}/kashrut",
        json={
            "badge_code": "olive-oil-board",
            "cert_url": "https://res.cloudinary.com/demo/image/upload/v1/cert.jpg",
            "expires_on": (israel_today() + timedelta(days=120)).isoformat(),
        },
        headers=auth_header(admin),
    )
    assert r.status_code == 201, r.text
    db.refresh(producer)
    assert not producer.kashrut_badges
    assert _public(client, producer)["cert_badges"] == ["olive-oil-board"]


def test_season_by_slug_and_month():
    assert cert_badges.season_for(["oil"], date(2026, 12, 2)) == "oil"
    assert cert_badges.season_for(["oil"], date(2027, 1, 31)) == "oil"
    assert cert_badges.season_for(["oil"], date(2026, 6, 1)) is None
    assert cert_badges.season_for(["bread", "honey"], date(2026, 9, 10)) == "honey"
    assert cert_badges.season_for([], date(2026, 12, 2)) is None
    assert cert_badges.season_for([None, "bread"], date(2026, 12, 2)) is None


def test_public_page_carries_in_season(client, db, monkeypatch):
    monkeypatch.setattr(cert_badges, "israel_today", lambda: date(2026, 12, 2))
    producer = make_producer(db, name="בית הבד")
    cat = make_category(db, name="שמן זית")
    cat.slug = "oil"
    producer.categories.append(cat)
    db.commit()
    # «שמנים» holds every oil: without the olive in her own words, no badge.
    assert _public(client, producer)["in_season"] is None
    producer.description = "שמן זית כתית מעולה מהמסיק של השנה"
    db.commit()
    assert _public(client, producer)["in_season"] == "oil"
    monkeypatch.setattr(cert_badges, "israel_today", lambda: date(2026, 6, 2))
    assert _public(client, producer)["in_season"] is None


def test_expiring_today_still_shows_and_no_date_never_shows(client, db):
    producer, admin, req = _setup(db, "organic-certified")
    assert _approve(client, admin, req, 10).status_code == 200
    req.expires_on = israel_today()
    db.commit()
    assert _public(client, producer)["cert_badges"] == ["organic-certified"]
    req.expires_on = None
    db.commit()
    assert _public(client, producer)["cert_badges"] == []


def test_rejected_certificate_shows_nothing_and_sends_no_kashrut_mail(client, db):
    producer, admin, req = _setup(db, "organic-certified")
    make_user(
        db, role="producer", email="owner4159@example.com"
    ).producer_id = producer.id
    db.commit()
    with patch("app.routers.admin_kashrut.notify_kashrut_rejected") as mail:
        r = client.post(
            f"/admin/kashrut/{req.id}/reject",
            json={"notes": "התעודה לא קריאה"},
            headers=auth_header(admin),
        )
    assert r.status_code == 200, r.text
    mail.assert_not_called()
    assert _public(client, producer)["cert_badges"] == []


def test_revoking_a_certificate_keeps_the_kashrut_badge(client, db):
    producer, admin, req = _setup(db, "organic-certified")
    assert _approve(client, admin, req, 90).status_code == 200
    # A legacy «כשר»: verified, with no badge list. Revoking the certificate
    # must not read the empty list as "the last kashrut badge just went".
    producer.kashrut_badges = None
    producer.kashrut_verified_at = israel_today()
    producer.kashrut_expires_at = israel_today() + timedelta(days=60)
    db.commit()
    r = client.post(
        f"/admin/kashrut/{req.id}/revoke",
        json={"notes": "התעודה בוטלה"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    db.refresh(producer)
    assert producer.kashrut_badges is None
    assert producer.kashrut_verified_at is not None
    assert producer.kashrut_expires_at is not None


def test_certificate_file_is_not_served_by_the_kashrut_proxy(client, db):
    producer = make_producer(db, name="שמן מהגליל")
    admin = make_user(db, role="admin")
    r = client.post(
        f"/admin/producers/{producer.id}/kashrut",
        json={
            "badge_code": "olive-oil-board",
            "cert_url": "https://res.cloudinary.com/demo/image/upload/v1/cert.jpg",
            "expires_on": (israel_today() + timedelta(days=120)).isoformat(),
        },
        headers=auth_header(admin),
    )
    assert r.status_code == 201, r.text
    assert _public(client, producer)["kashrut_certs"] == []
    proxy = client.get(f"/producers/{producer.id}/kashrut-cert/olive-oil-board")
    assert proxy.status_code == 404


def test_owner_may_request_a_certificate_but_not_an_unknown_code(client, db):
    producer = make_producer(db, name="משק אורגני")
    owner = make_user(db, role="producer", email="owner-cert@example.com")
    owner.producer_id = producer.id
    owner.is_producer = True
    db.commit()
    url = own_cert_url(owner)
    ok = client.post(
        "/producers/me/kashrut-request",
        json={"badge_code": "organic-certified", "cert_url": url},
        headers=auth_header(owner),
    )
    assert ok.status_code == 201, ok.text
    bad = client.post(
        "/producers/me/kashrut-request",
        json={"badge_code": "made-in-israel", "cert_url": url},
        headers=auth_header(owner),
    )
    assert bad.status_code == 400


def test_the_list_carries_the_certificate_too(client, db):
    producer, admin, req = _setup(db, "olive-oil-lab")
    assert _approve(client, admin, req, 60).status_code == 200
    body = client.get("/producers").json()
    rows = body["items"] if isinstance(body, dict) else body
    row = next(r for r in rows if r["id"] == str(producer.id))
    assert row["cert_badges"] == ["olive-oil-lab"]


# --- chunk B: the owner sends a certificate from her dashboard ---


def _owner(db, email):
    producer = make_producer(db, name="משק אורגני")
    owner = make_user(db, role="producer", email=email)
    owner.producer_id = producer.id
    owner.is_producer = True
    db.commit()
    return producer, owner


def _request(client, owner, code, url="own"):
    url = own_cert_url(owner) if url == "own" else url
    return client.post(
        "/producers/me/kashrut-request",
        json={"badge_code": code, "cert_url": url},
        headers=auth_header(owner),
    )


def test_a_certificate_request_keeps_the_no_kashrut_answer(client, db):
    """An organic certificate says nothing about kashrut."""
    producer, owner = _owner(db, "owner-none@example.com")
    producer.kashrut_none_declared_at = utc_now()
    db.commit()
    assert _request(client, owner, "organic-certified").status_code == 201
    db.refresh(producer)
    assert producer.kashrut_none_declared_at is not None
    # control: a kashrut request does end it (MEH-4476)
    assert _request(client, owner, "rabanut").status_code == 201
    db.refresh(producer)
    assert producer.kashrut_none_declared_at is None


def test_a_certificate_request_needs_the_photo(client, db):
    """The badge says a document was checked, so there must be a document."""
    _producer, owner = _owner(db, "owner-photo@example.com")
    r = _request(client, owner, "olive-oil-lab", url=None)
    assert r.status_code == 400, r.text
    assert r.json()["detail"]["code"] == "badge_request_photo_required"
    # control: the same request with a photo goes through
    assert _request(client, owner, "olive-oil-lab").status_code == 201
    # MEH-4467: a kashrut request too, it could never be approved.
    assert _request(client, owner, "rabanut", url=None).status_code == 400


def test_owner_and_admin_lists_carry_the_certificate_expiry(client, db):
    _producer, owner = _owner(db, "owner-expiry@example.com")
    admin = make_user(db, role="admin")
    req_id = _request(client, owner, "organic-certified").json()["id"]
    req = db.query(KashrutBadgeRequest).filter_by(id=req_id).one()
    assert _approve(client, admin, req, 200).status_code == 200
    expected = (israel_today() + timedelta(days=200)).isoformat()
    mine = client.get("/producers/me/kashrut-requests", headers=auth_header(owner))
    assert mine.json()[0]["expires_on"] == expected
    queue = client.get("/admin/kashrut?status=approved", headers=auth_header(admin))
    assert queue.json()[0]["expires_on"] == expected


def test_organic_kosher_is_no_longer_requestable(client, db):
    """«אורגני כשר» gave way to the organic certificate badge."""
    _producer, owner = _owner(db, "owner-old-code@example.com")
    assert _request(client, owner, "organic-kosher").status_code == 400


@pytest.mark.parametrize("code", ["organic-certified", "rabanut"])
def test_a_certificate_photo_must_be_the_owners_own_upload(client, db, code):
    """A file on another host could be swapped after the admin approved it."""
    _producer, owner = _owner(db, "owner-external@example.com")
    outside = "https://files.example.com/cert.jpg"
    r = _request(client, owner, code, url=outside)
    assert r.status_code == 403, r.text
    # control: her own upload is accepted
    assert _request(client, owner, "organic-certified").status_code == 201


_UPLOADS = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor"


@pytest.mark.parametrize(
    "cert_url",
    [
        None,
        "https://files.example.com/cert.jpg",
        # A new upload changes the photo behind these two.
        f"{_UPLOADS}/avatars/user_00000000-0000-4000-8000-000000000001.jpg",
        f"{_UPLOADS}/owner/owner_00000000-0000-4000-8000-000000000001.jpg",
    ],
)
def test_a_certificate_without_our_photo_cannot_be_approved(client, db, cert_url):
    """Requests filed before the photo had to be an upload may still wait: the
    admin can only reject, and the owner sends the photo again."""
    producer, admin, req = _setup(db, "organic-certified")
    req.cert_url = cert_url
    db.commit()
    r = _approve(client, admin, req, 90)
    assert r.status_code == 400, r.text
    assert r.json()["detail"]["code"] == "badge_approval_needs_photo"
    assert _public(client, producer)["cert_badges"] == []
    # control: an old request whose photo is a real upload is approved
    req.cert_url = f"{_UPLOADS}/kashrut/u/0123456789abcdef0123/cert.jpg"
    db.commit()
    r = _approve(client, admin, req, 90)
    assert r.status_code == 200, r.text


def test_a_waiting_request_for_a_retired_code_cannot_be_approved(client, db):
    """It would turn on «כשר» for a badge the site no longer shows."""
    producer, admin, req = _setup(db, "organic-kosher")
    r = _approve(client, admin, req, 90)
    assert r.status_code == 400, r.text
    assert r.json()["detail"]["code"] == "badge_code_retired"
    db.refresh(producer)
    assert not producer.kashrut_badges
    assert producer.kashrut_verified_at is None
