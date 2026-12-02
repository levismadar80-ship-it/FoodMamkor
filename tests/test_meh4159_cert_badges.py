"""MEH-4159 — certificate badges (organic, olive oil) and «בעונה».

A certificate badge rides the kashrut request table but keeps its own printed
expiry on its row, never enters producers.kashrut_badges, and shows on the
public page only while that date is today or later. «בעונה» is computed from a
category slug and the Israel month.
"""

from datetime import date, timedelta

from app.models.models import KashrutBadgeRequest
from app.services import cert_badges
from app.utils.clock import israel_today
from tests.conftest import auth_header, make_category, make_producer, make_user


def _setup(db, code):
    producer = make_producer(db, name="משק הזיתים")
    admin = make_user(db, role="admin")
    req = KashrutBadgeRequest(producer_id=producer.id, badge_code=code)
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
    board = KashrutBadgeRequest(producer_id=producer.id, badge_code="olive-oil-board")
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
    assert _public(client, producer)["in_season"] == "oil"
    monkeypatch.setattr(cert_badges, "israel_today", lambda: date(2026, 6, 2))
    assert _public(client, producer)["in_season"] is None
