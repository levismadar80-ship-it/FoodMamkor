"""MEH-3457 (Sapir 21/12/2026): the signup opener's ownership box is kept on
the business: when she ticked it and the link she imported from.

The first group runs the stamping rule and the schema with no database; the
second registers a business through the real route, on both branches (a new
account and a signed-in upgrade), and reads the row back.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from pydantic import ValidationError

from app.schemas.registration import ProducerRegister
from app.services.import_consent import import_consent_columns
from conftest import auth_header, make_user, valid_producer_register_payload

NOW = datetime(2026, 12, 21, 9, 0, tzinfo=timezone.utc)
SITE = "https://nuna-rest.co.il/"
SAFE_PASSWORD = "Zx7Yp9Mq2Lr4"


def test_no_import_writes_nothing():
    assert import_consent_columns(None, None, NOW) == {}


def test_the_tick_time_and_link_are_kept():
    ticked = NOW - timedelta(hours=3)
    assert import_consent_columns(ticked, SITE, NOW) == {
        "import_consented_at": ticked,
        "import_source_url": SITE,
    }


def test_a_menu_file_keeps_the_time_without_a_link():
    ticked = NOW - timedelta(minutes=2)
    assert import_consent_columns(ticked, None, NOW) == {
        "import_consented_at": ticked,
        "import_source_url": None,
    }


@pytest.mark.parametrize(
    "ticked",
    [NOW + timedelta(hours=1), NOW - timedelta(days=40)],
    ids=["ahead-of-the-server-clock", "older-than-the-rows-are-kept"],
)
def test_an_unbelievable_tick_time_becomes_the_server_time(ticked):
    assert import_consent_columns(ticked, SITE, NOW)["import_consented_at"] == NOW


def test_a_tick_time_without_a_zone_is_read_as_utc():
    naive = datetime(2026, 12, 21, 8, 30)
    got = import_consent_columns(naive, None, NOW)["import_consented_at"]
    assert got == naive.replace(tzinfo=timezone.utc)


def _schema(**fields) -> ProducerRegister:
    return ProducerRegister(
        producer_name="חוות הבדיקה",
        city="תל אביב",
        category_ids=[1],
        declaration_accepted=True,
        terms_accepted=True,
        **fields,
    )


def test_the_schema_refuses_a_link_that_is_not_a_web_address():
    with pytest.raises(ValidationError):
        _schema(import_consented_at=NOW, import_source_url="javascript:alert(1)")


def test_the_schema_reads_an_empty_link_as_none():
    assert _schema(import_consented_at=NOW, import_source_url="  ").import_source_url is None


def _producer_of(db, email: str):
    from app.models import Producer, User

    # The route commits in its own session; drop what this one read before it.
    db.expire_all()
    user = db.query(User).filter(User.email == email).one()
    return db.get(Producer, user.producer_id)


def test_a_new_account_keeps_the_record(client, db):
    ticked = datetime.now(timezone.utc) - timedelta(minutes=5)
    body = valid_producer_register_payload() | {
        "email": "importer@example.com",
        "phone": "0501234567",
        "import_consented_at": ticked.isoformat(),
        "import_source_url": SITE,
    }
    resp = client.post("/auth/register/producer", json=body)
    assert resp.status_code == 200, resp.text
    producer = _producer_of(db, "importer@example.com")
    assert producer.import_consented_at == ticked
    assert producer.import_source_url == SITE


def test_a_signed_in_upgrade_keeps_the_record(client, db):
    user = make_user(db, email="upgrader@example.com", password=SAFE_PASSWORD)
    ticked = datetime.now(timezone.utc) - timedelta(minutes=1)
    body = valid_producer_register_payload() | {
        "phone": "0501234567",
        "import_consented_at": ticked.isoformat(),
    }
    for field in ("email", "name", "password"):
        body.pop(field, None)
    resp = client.post("/auth/register/producer", json=body, headers=auth_header(user))
    assert resp.status_code == 200, resp.text
    producer = _producer_of(db, "upgrader@example.com")
    assert producer.import_consented_at == ticked
    assert producer.import_source_url is None


def test_a_signup_without_an_import_leaves_both_empty(client, db):
    body = valid_producer_register_payload() | {
        "email": "plain@example.com",
        "phone": "0501234567",
    }
    resp = client.post("/auth/register/producer", json=body)
    assert resp.status_code == 200, resp.text
    producer = _producer_of(db, "plain@example.com")
    assert producer.import_consented_at is None
    assert producer.import_source_url is None
