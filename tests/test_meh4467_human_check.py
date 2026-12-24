"""MEH-4467 — the hidden Cloudflare Turnstile check on the public forms.

Off without TURNSTILE_SECRET_KEY. With it, a form that sends a message or
writes a row refuses a request without a good token, before it does either.
Cloudflare being down never blocks a person: the rate limits still hold.
"""

import httpx
import pytest

from app.models.models import ContactMessage, OutreachLead, User
from app.models.product_orders import ProductOrderPhoneCode
from app.rate_limit import limiter
from app.services import human_check
from tests.conftest import (
    auth_header,
    make_user,
    valid_producer_register_payload,
    valid_user_register_payload,
)
from tests._test_meh3263_order_route__common import (  # noqa: F401
    PHONE,
    Shop,
    flag_on,
    sent,
)

GOOD = "good-token"
CONTACT = {
    "name": "דנה לוי",
    "email": "dana@example.com",
    "message": "שלום, יש לי שאלה",
}
SUGGESTION = {
    "name": "מאפיית השדה",
    "city": "חדרה",
    "phone": "0501234567",
    "reason": "לחם מעולה",
}
KINDS = ["contact", "business_suggestion", "order_phone_code"]


@pytest.fixture(autouse=True)
def _fresh_limits():
    limiter.reset()


@pytest.fixture
def cloudflare(monkeypatch):
    """The secret set, and a stand-in for Cloudflare's siteverify.

    By default GOOD passes, made for `answer["action"]`; `json`, `status` and
    `raises` steer the reply. `calls` keeps what we sent."""
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "secret-for-tests")
    answer = {"json": None, "raises": None, "status": 200, "action": "contact"}
    calls: list[dict] = []

    def fake_post(url, *, data, timeout):
        calls.append({"url": url, "data": data, "timeout": timeout})
        if answer["raises"]:
            raise answer["raises"]
        body = answer["json"]
        if body is None:
            ok = data["response"] == GOOD
            body = {
                "success": ok,
                "action": answer["action"],
                "error-codes": [] if ok else ["invalid-input-response"],
            }
        return httpx.Response(
            answer["status"], json=body, request=httpx.Request("POST", url)
        )

    monkeypatch.setattr(human_check.httpx, "post", fake_post)
    answer["calls"] = calls
    return answer


def _headers(token=GOOD):
    return {} if token is None else {human_check.HEADER: token}


def _send(client, db, kind, headers):
    """Send one valid form of `kind`; returns (response, rows it wrote)."""
    if kind == "contact":
        res = client.post("/contact", json=CONTACT, headers=headers)
        return res, db.query(ContactMessage).count()
    if kind == "business_suggestion":
        res = client.post("/business-suggestions", json=SUGGESTION, headers=headers)
        return res, db.query(OutreachLead).count()
    res = client.post(
        "/product-orders/phone-code",
        json={"producer_id": Shop(db).id, "phone": PHONE},
        headers=headers,
    )
    return res, db.query(ProductOrderPhoneCode).count()


@pytest.mark.parametrize("kind", KINDS)
def test_without_a_secret_nothing_changes(
    client,
    db,
    monkeypatch,
    flag_on,  # noqa: F811
    sent,  # noqa: F811
    kind,
):
    monkeypatch.delenv("TURNSTILE_SECRET_KEY", raising=False)

    def boom(*a, **k):
        raise AssertionError("Cloudflare was called with the check off")

    monkeypatch.setattr(human_check.httpx, "post", boom)
    res, rows = _send(client, db, kind, {})
    assert res.status_code in (200, 201), res.text
    assert rows == 1


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("token", [None, "", "bad-token", "x" * 5000, b"\xe9\xe9"])
def test_a_missing_or_bad_token_writes_and_sends_nothing(
    client,
    db,
    cloudflare,
    flag_on,  # noqa: F811
    sent,  # noqa: F811
    kind,
    token,
):
    cloudflare["action"] = kind
    res, rows = _send(client, db, kind, _headers(token))
    assert res.status_code == 403, res.text
    assert res.json()["detail"]["code"] == "human_check_failed"
    assert rows == 0
    assert sent == []
    # Only a token of a plausible size is worth a call to Cloudflare.
    assert len(cloudflare["calls"]) == (1 if token == "bad-token" else 0)


@pytest.mark.parametrize("kind", KINDS)
def test_a_good_token_passes(
    client,
    db,
    cloudflare,
    flag_on,  # noqa: F811
    sent,  # noqa: F811
    kind,
):
    cloudflare["action"] = kind
    res, rows = _send(client, db, kind, _headers())
    assert res.status_code in (200, 201), res.text
    assert rows == 1
    (call,) = cloudflare["calls"]
    # The token and our secret go out; the visitor's address does not.
    assert set(call["data"]) == {"secret", "response"}


@pytest.mark.parametrize("action", ["newsletter", "", None])
def test_a_token_made_for_another_form_is_refused(client, db, cloudflare, action):
    cloudflare["action"] = action
    res, rows = _send(client, db, "contact", _headers())
    assert res.status_code == 403
    assert rows == 0


@pytest.mark.parametrize(
    "broken",
    [
        {"raises": httpx.ConnectTimeout("down")},
        {"status": 502, "json": {}},
        {"json": {"success": False, "error-codes": ["internal-error"]}},
        {"json": ["not", "an", "object"]},
    ],
)
def test_cloudflare_down_lets_people_through(client, db, cloudflare, broken):
    cloudflare.update(broken)
    res, rows = _send(client, db, "contact", _headers())
    assert res.status_code == 200, res.text
    assert rows == 1


def test_a_wrong_secret_lets_people_through_and_shouts(client, db, cloudflare, caplog):
    cloudflare["json"] = {"success": False, "error-codes": ["invalid-input-secret"]}
    with caplog.at_level("ERROR"):
        res, _ = _send(client, db, "contact", _headers())
    assert res.status_code == 200, res.text
    assert "TURNSTILE_SECRET_KEY" in caplog.text


def test_newsletter_needs_a_token(client, db, cloudflare):
    cloudflare["action"] = "newsletter"
    body = {"email": "dana@example.com"}
    assert client.post("/newsletter", json=body).status_code == 403
    ok = client.post("/newsletter", json=body, headers=_headers())
    assert ok.status_code == 201, ok.text


def test_the_honeypot_answer_stays_the_same(client, db, cloudflare):
    """A bot in the trap still hears «ok», so it learns nothing."""
    res = client.post("/business-suggestions", json={**SUGGESTION, "company": "bot"})
    assert res.status_code == 201
    assert cloudflare["calls"] == []


def test_the_rate_limit_is_counted_before_cloudflare_is_called(client, db, cloudflare):
    """Junk tokens cannot make us call Cloudflare without bound."""
    for _ in range(8):
        last = client.post("/contact", json=CONTACT, headers=_headers("bad-token"))
    assert last.status_code == 429
    assert len(cloudflare["calls"]) == 5


# ---------- accounts: sign up, open a business, forgot password ----------


def _business_payload():
    # The handler asks for the phone of the default contact method first (422).
    return {**valid_producer_register_payload(), "phone": "0521234567"}


@pytest.mark.parametrize(
    ("path", "action", "payload"),
    [
        ("/auth/register", "signup", valid_user_register_payload),
        ("/auth/register/producer", "business_signup", _business_payload),
    ],
)
def test_an_account_opens_only_with_a_token_for_that_form(
    client, db, cloudflare, path, action, payload
):
    body = payload()
    refused = client.post(path, json=body)
    assert refused.status_code == 403, refused.text
    assert refused.json()["detail"]["code"] == "human_check_failed"
    assert db.query(User).count() == 0

    wrong = client.post(path, json=body, headers=_headers())  # made for "contact"
    assert wrong.status_code == 403
    assert db.query(User).count() == 0

    cloudflare["action"] = action
    ok = client.post(path, json=body, headers=_headers())
    assert ok.status_code == 200, ok.text
    assert db.query(User).count() == 1


def test_a_signed_in_person_opening_a_business_is_not_asked(client, db, cloudflare):
    user = make_user(db, email="buyer@example.com")
    payload = _business_payload()
    for field in ("email", "password", "name"):  # the account has them already
        payload.pop(field)
    res = client.post(
        "/auth/register/producer", json=payload, headers=auth_header(user)
    )
    assert res.status_code == 200, res.text
    assert cloudflare["calls"] == []


@pytest.mark.parametrize("address", ["known@example.com", "nobody@example.com"])
def test_forgot_password_refuses_the_same_way_for_any_address(
    client, db, cloudflare, monkeypatch, address
):
    """A refusal comes before the lookup, so it does not say who has an account."""
    mails = []
    monkeypatch.setattr(
        "app.routers.auth._send_reset_email", lambda *a, **k: mails.append(a)
    )
    user = make_user(db, email="known@example.com")
    res = client.post("/auth/forgot-password", json={"email": address})
    assert res.status_code == 403
    assert res.json()["detail"]["code"] == "human_check_failed"
    db.refresh(user)
    assert (mails, user.reset_token) == ([], None)

    cloudflare["action"] = "forgot_password"
    ok = client.post(
        "/auth/forgot-password", json={"email": address}, headers=_headers()
    )
    assert ok.status_code == 200
    assert len(mails) == (1 if address == "known@example.com" else 0)
