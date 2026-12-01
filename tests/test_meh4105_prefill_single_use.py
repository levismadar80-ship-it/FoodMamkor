"""MEH-4105: a lead's prefill link is single-use.

Before this, the token kept working for its whole 30-day life after the
business signed up through it: the public lookup still returned the lead's
name, phone, Instagram, website and city to anyone holding the link, and the
link still pre-filled a second signup (a duplicate-business path). The model
already called it single-use; nothing burned it.
"""

from datetime import timedelta

from app.models.admin_ops import OutreachLead
from app.utils.clock import utc_now
from conftest import auth_header, make_user, valid_producer_register_payload
from test_meh4104_signup_race import EMAIL as RACE_EMAIL
from test_meh4104_signup_race import competing_signup  # noqa: F401 (fixture)

TOKEN = "p" * 43  # the shape secrets.token_urlsafe(32) produces


def _lead(db, *, expires_in=timedelta(days=5), status="contacted"):
    lead = OutreachLead(
        name="משק החד-פעמי",
        phone="0529876543",
        status=status,
        prefill_token=TOKEN,
        prefill_token_expires_at=utc_now() + expires_in,
    )
    db.add(lead)
    db.commit()
    return lead.id


def _payload(email="single-use-4105@example.com", **extra):
    payload = valid_producer_register_payload()
    payload["email"] = email
    payload["phone"] = "0521234567"
    payload["terms_accepted"] = True
    return {**payload, **extra}


def _lead_row(db, lead_id):
    db.expire_all()
    return db.get(OutreachLead, lead_id)


def test_the_lookup_is_gone_after_signing_up_with_the_link(client, db):
    lead_id = _lead(db)
    assert client.get(f"/register/producer/prefill/{TOKEN}").status_code == 200
    resp = client.post("/auth/register/producer", json=_payload(prefill_token=TOKEN))
    assert resp.status_code == 200, resp.text
    lead = _lead_row(db, lead_id)
    assert lead.status == "registered"
    assert lead.prefill_token is None
    assert lead.prefill_token_expires_at is None
    assert client.get(f"/register/producer/prefill/{TOKEN}").status_code == 404


def test_a_lead_already_marked_registered_still_has_its_link_burned(client, db):
    """The admin may have set «registered» by hand; the link still dies."""
    lead_id = _lead(db, status="registered")
    resp = client.post("/auth/register/producer", json=_payload(prefill_token=TOKEN))
    assert resp.status_code == 200, resp.text
    assert _lead_row(db, lead_id).prefill_token is None


def test_a_signup_without_the_link_leaves_it_working(client, db):
    lead_id = _lead(db)
    resp = client.post("/auth/register/producer", json=_payload())
    assert resp.status_code == 200, resp.text
    assert _lead_row(db, lead_id).prefill_token == TOKEN
    assert client.get(f"/register/producer/prefill/{TOKEN}").status_code == 200


def test_an_expired_link_is_not_touched(client, db):
    lead_id = _lead(db, expires_in=timedelta(days=-1))
    resp = client.post("/auth/register/producer", json=_payload(prefill_token=TOKEN))
    assert resp.status_code == 200, resp.text
    lead = _lead_row(db, lead_id)
    assert lead.prefill_token == TOKEN
    assert lead.status == "contacted"


def test_a_signup_that_fails_keeps_the_link(client, db):
    """A taken email creates nothing, so the owner can still use her link."""
    make_user(db, email="taken-4105@example.com")
    lead_id = _lead(db)
    resp = client.post(
        "/auth/register/producer",
        json=_payload(email="taken-4105@example.com", prefill_token=TOKEN),
    )
    assert resp.status_code == 200, resp.text  # MEH-328: the same ack
    lead = _lead_row(db, lead_id)
    assert lead.prefill_token == TOKEN
    assert lead.status == "contacted"


def test_a_logged_in_upgrade_with_the_link_burns_it(client, db):
    """The other caller: a signed-in consumer opening a business."""
    user = make_user(db, email="upgrade-4105@example.com")
    lead_id = _lead(db)
    payload = valid_producer_register_payload() | {
        "phone": "0501234567",
        "prefill_token": TOKEN,
    }
    for field in ("email", "name", "password"):
        payload.pop(field, None)
    resp = client.post("/auth/register/producer", json=payload, headers=auth_header(user))
    assert resp.status_code == 200, resp.text
    lead = _lead_row(db, lead_id)
    assert lead.status == "registered"
    assert lead.prefill_token is None


def test_a_signup_that_loses_the_email_race_keeps_the_link(
    client, db, competing_signup  # noqa: F811
):
    """MEH-4104 rollback: the burn is undone together with the signup."""
    lead_id = _lead(db)
    resp = client.post(
        "/auth/register/producer",
        json=_payload(email=RACE_EMAIL, prefill_token=TOKEN),
    )
    assert competing_signup["done"], "the race hook never ran: test proves nothing"
    assert resp.status_code == 200, resp.text
    lead = _lead_row(db, lead_id)
    assert lead.prefill_token == TOKEN
    assert lead.status == "contacted"
