"""MEH-4467 «מי משגיח» — a business can name who supervises it.

A body rides the kashrut request table like a certificate badge: its own
expiry on its own row. It never makes a business «כשר»: a badatz with no
rabbinate certificate stays out of the tag, the ?kosher filter and the public
certificate photo (Kashrut (Prohibition of Deceit) Law 1983).
"""

from datetime import timedelta

import pytest

from app.config import settings
from app.kashrut_supervisors import (
    ALL_SUPERVISOR_CODES,
    SUPERVISOR_CODES,
    SUPERVISOR_NAMES,
)
from app.models.models import KashrutBadgeRequest
from app.services.image_ownership import owner_key
from app.services.lapsed_documents import DOCUMENT_NAMES
from app.services.mcp_business_out import supervision
from app.services.trust_tier import VALID_BADGE_CODES
from app.utils.clock import israel_today, utc_now
from tests.conftest import auth_header, make_producer, make_user

CERT_URL = "https://res.cloudinary.com/demo/image/upload/v1/badatz.jpg"


def _business(db, name="מאפיית הדוגמה", **fields):
    producer = make_producer(db, name=name)
    for key, value in fields.items():
        setattr(producer, key, value)
    db.commit()
    return producer


def _supervised(
    db, code="sup-beit-yosef", *, name=None, days=90, status="approved", **fields
):
    producer = _business(db, **fields)
    db.add(
        KashrutBadgeRequest(
            producer_id=producer.id,
            badge_code=code,
            supervisor_name=name,
            cert_url=CERT_URL,
            status=status,
            expires_on=israel_today() + timedelta(days=days),
        )
    )
    db.commit()
    return producer


def _named(db, code, business, **fields):
    producer = _supervised(db, code, **fields)
    producer.name = business
    db.commit()
    return producer


def _ids(client, query):
    r = client.get(f"/producers?{query}")
    assert r.status_code == 200
    return {row["id"] for row in r.json()}


def test_every_listed_body_has_a_name_and_a_document_name():
    assert set(SUPERVISOR_NAMES) == set(SUPERVISOR_CODES)
    assert ALL_SUPERVISOR_CODES <= set(DOCUMENT_NAMES)
    assert not ALL_SUPERVISOR_CODES & VALID_BADGE_CODES


def test_a_body_without_the_rabbinate_never_reads_as_kosher(client, db):
    producer = make_producer(db, name="מאפיית הדוגמה")
    admin = make_user(db, role="admin")
    req = KashrutBadgeRequest(
        producer_id=producer.id, badge_code="sup-beit-yosef", cert_url=CERT_URL
    )
    db.add(req)
    db.commit()
    r = client.post(
        f"/admin/kashrut/{req.id}/approve",
        json={"expires_on": (israel_today() + timedelta(days=90)).isoformat()},
        headers=auth_header(admin),
    )
    assert r.status_code == 200

    body = client.get(f"/producers/{producer.id}").json()
    assert body["kashrut_supervision"] == {
        "bodies": [{"code": "sup-beit-yosef", "name": "בד״ץ בית יוסף"}],
        "kosher_shown": False,
    }
    assert body["kashrut_verified_at"] is None
    assert not body["kashrut_badges"]
    assert body["kashrut_certs"] == []
    assert client.get(
        f"/producers/{producer.id}/kashrut-cert/sup-beit-yosef"
    ).status_code in (404, 422)
    assert str(producer.id) in _ids(client, "supervisor=sup-beit-yosef")
    assert str(producer.id) not in _ids(client, "kosher=true")
    assert str(producer.id) not in _ids(client, "kosher_level=mehadrin")


def test_beside_a_checked_certificate_the_body_joins_the_kosher_line(client, db):
    with_tag = {
        "kashrut_badges": ["rabanut"],
        "kashrut_verified_at": utc_now(),
        "kashrut_expires_at": utc_now() + timedelta(days=60),
    }
    strict = _supervised(db, "sup-beit-yosef", **with_tag)
    tzohar = _named(db, "sup-tzohar", "צהר", **with_tag)
    body = client.get(f"/producers/{strict.id}").json()
    assert body["kashrut_supervision"]["kosher_shown"] is True
    mehadrin = _ids(client, "kosher_level=mehadrin")
    assert str(strict.id) in mehadrin
    assert str(tzohar.id) not in mehadrin


@pytest.mark.parametrize(
    ("days", "status"), [(-1, "approved"), (90, "pending"), (90, "revoked")]
)
def test_an_ended_or_unapproved_document_shows_nothing(client, db, days, status):
    producer = _supervised(db, days=days, status=status)
    assert client.get(f"/producers/{producer.id}").json()["kashrut_supervision"] is None
    assert _ids(client, "supervisor=sup-beit-yosef") == set()


def test_the_filter_joins_bodies_with_or_and_refuses_an_unlisted_one(client, db):
    one = _named(db, "sup-landa", "אחת")
    two = _named(db, "sup-belz", "שתיים")
    _named(db, "sup-rubin", "שלוש")
    assert _ids(client, "supervisor=sup-landa&supervisor=sup-belz") == {
        str(one.id),
        str(two.id),
    }
    assert client.get("/producers?supervisor=sup-other").status_code == 422


def test_revoking_one_unlisted_body_leaves_the_other(client, db):
    producer = _supervised(db, "sup-other", name="בד״ץ מהדרין העיר")
    second = KashrutBadgeRequest(
        producer_id=producer.id,
        badge_code="sup-other",
        supervisor_name="ועד הכשרות הדרומי",
        cert_url=CERT_URL,
        status="approved",
        expires_on=israel_today() + timedelta(days=30),
    )
    db.add(second)
    db.commit()
    admin = make_user(db, role="admin")
    r = client.post(
        f"/admin/kashrut/{second.id}/revoke",
        json={"notes": "ההשגחה הסתיימה"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200
    shown = client.get(f"/producers/{producer.id}").json()["kashrut_supervision"]
    assert [b["name"] for b in shown["bodies"]] == ["בד״ץ מהדרין העיר"]


def test_the_owner_sends_a_document_and_names_an_unlisted_body(client, db, monkeypatch):
    monkeypatch.setattr(settings, "cloudinary_cloud_name", "demo")
    producer = _business(db, kashrut_none_declared_at=utc_now())
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    url = f"https://res.cloudinary.com/demo/image/upload/v1/mehamakor/kashrut/u/{owner_key(owner.id)}/a.jpg"

    def send(**body):
        return client.post(
            "/producers/me/kashrut-request",
            json={"cert_url": url, **body},
            headers=auth_header(owner),
        )

    assert send(badge_code="sup-other").status_code == 422
    assert send(badge_code="sup-other", supervisor_name=" 12 ").status_code == 422
    r = send(badge_code="sup-other", supervisor_name="  ועד   הכשרות הדרומי ")
    assert r.status_code == 201
    assert r.json()["supervisor_name"] == "ועד הכשרות הדרומי"
    # A second unlisted body is another request; the same one is not.
    assert (
        send(badge_code="sup-other", supervisor_name="ועד הכשרות הדרומי").status_code
        == 409
    )
    assert send(badge_code="sup-other", supervisor_name="ועד הצפון").status_code == 201
    # Straight quotes and hidden direction marks are the same body.
    assert (
        send(badge_code="sup-other", supervisor_name='בד"ץ \u202eהגליל').json()[
            "supervisor_name"
        ]
        == "בד״ץ הגליל"
    )
    same = send(badge_code="sup-other", supervisor_name="בד״ץ הגליל")
    assert same.status_code == 409
    # A name is not a place for the claim itself, or for a link.
    for claim in ("כשר למהדרין", "מהדרין וכשר", "https://x.example", "ועד www.x"):
        r = send(badge_code="sup-other", supervisor_name=claim)
        assert r.status_code == 422, claim
    # Five typed names may wait at once, not more.
    for name in ("ועד מזרח", "ועד מערב"):
        assert send(badge_code="sup-other", supervisor_name=name).status_code == 201
    assert send(badge_code="sup-other", supervisor_name="ועד סיני").status_code == 409
    # A listed body drops a typed name.
    r = send(badge_code="sup-landa", supervisor_name="משהו אחר")
    assert r.json()["supervisor_name"] is None
    # Naming who supervises is not a rabbinate certificate: her own «בלי תעודת
    # כשרות» stays.
    db.refresh(producer)
    assert producer.kashrut_none_declared_at is not None


def test_the_assistant_is_told_there_is_no_rabbinate_certificate():
    from types import SimpleNamespace as Row

    held = Row(bodies=[Row(code="sup-landa", name="הרב לנדא")], kosher_shown=False)
    out = supervision(Row(kashrut_supervision=held))
    assert out["bodies"] == ["הרב לנדא"]
    assert out["kosher"] is False
    assert "no kashrut certificate from the Chief Rabbinate" in out["note"]
    assert supervision(Row(kashrut_supervision=None)) is None


def test_the_page_refreshes_when_a_document_is_approved_or_revoked(db):
    """The revoke touches no producers row, so this table has to be the one that
    asks for the refresh, or the name stays on the cached page for an hour."""
    from app.services.page_revalidate import touches_public

    producer = _supervised(db, "sup-landa")
    row = db.query(KashrutBadgeRequest).filter_by(producer_id=producer.id).one()
    assert touches_public(db) is False  # control: nothing changed yet
    row.status = "revoked"
    assert touches_public(db) is True


def test_a_lapsed_typed_body_is_not_hidden_by_a_live_one(db):
    from app.services.lapsed_documents import find_lapsed

    producer = _supervised(db, "sup-other", name="ועד הצפון")
    db.add(
        KashrutBadgeRequest(
            producer_id=producer.id,
            badge_code="sup-other",
            supervisor_name="ועד הדרום",
            cert_url=CERT_URL,
            status="approved",
            expires_on=israel_today() - timedelta(days=2),
        )
    )
    db.commit()
    assert [d.document for d in find_lapsed(db)] == ["sup-other"]
