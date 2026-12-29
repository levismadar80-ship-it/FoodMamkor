"""MEH-170 — OAuth Step 0 on producer signup.

POST /auth/register/producer/oauth reuses the existing Google / Apple
verification helpers but returns 409 when the authenticated user already
has a producer linked (the UI redirects to /login in that case).

The verify helpers are monkey-patched at the router level; no real
network call is made.
"""
import pytest

from app.config import settings
from app.models import Producer, User
from app.routers import auth as auth_router
import app.routers.auth_register_producer as reg_router  # MEH-3293
from conftest import auth_header, make_user
from app.api_errors import detail_text


GOOGLE_SUB = "google-sub-123"
APPLE_SUB = "apple-sub-456"
EMAIL = "yael@example.com"
NAME = "יעל כהן"


@pytest.fixture
def google_verified(monkeypatch):
    """Stub the Google verifier to return a predictable user_info dict."""
    monkeypatch.setattr(settings, "google_client_id", "dummy-google-id")
    monkeypatch.setattr(
        auth_router,
        "_verify_google_token",
        lambda token: {
            "sub": GOOGLE_SUB,
            "email": EMAIL,
            "name": NAME,
            "picture": "https://lh3.googleusercontent.com/a/yael",
        },
    )
    monkeypatch.setattr(
        reg_router,
        "_verify_google_token",
        lambda token: {
            "sub": GOOGLE_SUB,
            "email": EMAIL,
            "name": NAME,
            "picture": "https://lh3.googleusercontent.com/a/yael",
        },
    )


@pytest.fixture
def apple_verified(monkeypatch):
    monkeypatch.setattr(settings, "apple_client_id", "dummy-apple-id")
    monkeypatch.setattr(
        auth_router,
        "_verify_apple_token",
        lambda token: {"sub": APPLE_SUB, "email": EMAIL},
    )
    monkeypatch.setattr(
        reg_router,
        "_verify_apple_token",
        lambda token: {"sub": APPLE_SUB, "email": EMAIL},
    )


class TestProducerOAuthSignup:
    # Happy paths ----------------------------------------------------------

    def test_google_happy_path_creates_consumer_and_returns_token(
        self, client, db, google_verified
    ):
        resp = client.post(
            "/auth/register/producer/oauth",
            json={"provider": "google", "id_token": "ignored"},
        )
        assert resp.status_code == 200
        token = resp.json()["access_token"]
        assert token

        user = db.query(User).filter(User.email == EMAIL).one()
        assert user.google_id == GOOGLE_SUB
        assert user.role == "consumer"
        assert user.producer_id is None
        assert user.avatar_url == "https://lh3.googleusercontent.com/a/yael"

    def test_apple_happy_path_creates_consumer_and_returns_token(
        self, client, db, apple_verified
    ):
        resp = client.post(
            "/auth/register/producer/oauth",
            json={"provider": "apple", "id_token": "ignored", "name": NAME},
        )
        assert resp.status_code == 200
        user = db.query(User).filter(User.email == EMAIL).one()
        assert user.apple_id == APPLE_SUB
        assert user.name == NAME
        assert user.role == "consumer"

    # Role upgrade (MEH-143 pattern) --------------------------------------

    def test_existing_consumer_via_same_provider_logs_in(
        self, client, db, google_verified
    ):
        db.add(
            User(
                email=EMAIL,
                name="יעל קיימת",
                google_id=GOOGLE_SUB,
                role="consumer",
            )
        )
        db.commit()

        resp = client.post(
            "/auth/register/producer/oauth",
            json={"provider": "google", "id_token": "ignored"},
        )
        assert resp.status_code == 200
        # Same user — no duplicate row.
        assert db.query(User).filter(User.email == EMAIL).count() == 1

    @pytest.mark.parametrize(
        ("path", "body"),
        [
            ("/auth/google", {"id_token": "ignored"}),
            (
                "/auth/register/producer/oauth",
                {"provider": "google", "id_token": "ignored"},
            ),
        ],
    )
    def test_a_removed_photo_does_not_come_back_at_the_next_sign_in(
        self, client, db, google_verified, path, body
    ):
        """MEH-4856: both routes used to refill an empty photo from Google."""
        first = client.post(path, json=body)
        assert first.status_code == 200, first.text
        user = db.query(User).filter(User.email == EMAIL).one()
        assert user.avatar_url  # taken once, when the account is created

        removed = client.patch(
            "/users/me", json={"avatar_url": None}, headers=auth_header(user)
        )
        assert removed.status_code == 200, removed.text

        again = client.post(path, json=body)
        assert again.status_code == 200, again.text
        db.refresh(user)
        assert user.avatar_url is None

    # MEH-166 email-collision guard ---------------------------------------

    def test_email_collision_with_password_account_returns_409(
        self, client, db, google_verified
    ):
        db.add(
            User(
                email=EMAIL,
                name="יעל",
                password_hash="$argon2id$dummy",
                role="consumer",
            )
        )
        db.commit()

        resp = client.post(
            "/auth/register/producer/oauth",
            json={"provider": "google", "id_token": "ignored"},
        )
        assert resp.status_code == 409
        assert "סיסמה" in detail_text(resp.json()["detail"])

    def test_email_collision_with_different_google_identity_returns_409(
        self, client, db, google_verified
    ):
        """MEH-3272: an account linked to a DIFFERENT Google sub must not be
        signed in just because the email matches (the /auth/google guard was
        fixed in MEH-3104; this third copy still read `not user.google_id`)."""
        db.add(
            User(
                email=EMAIL,
                name="חשבון של מישהו אחר",
                google_id="google-sub-OTHER",
                role="consumer",
            )
        )
        db.commit()

        resp = client.post(
            "/auth/register/producer/oauth",
            json={"provider": "google", "id_token": "ignored"},
        )
        assert resp.status_code == 409
        assert "access_token" not in resp.json()
        user = db.query(User).filter(User.email == EMAIL).one()
        assert user.google_id == "google-sub-OTHER"

    def test_email_collision_with_different_apple_identity_returns_409(
        self, client, db, apple_verified
    ):
        db.add(
            User(
                email=EMAIL,
                name="חשבון של מישהו אחר",
                apple_id="apple-sub-OTHER",
                role="consumer",
            )
        )
        db.commit()

        resp = client.post(
            "/auth/register/producer/oauth",
            json={"provider": "apple", "id_token": "ignored"},
        )
        assert resp.status_code == 409
        assert "access_token" not in resp.json()
        assert resp.json()["detail"]["code"] == "oauth_email_other_identity"

    @pytest.mark.parametrize(
        "url,body",
        [
            ("/auth/register/producer/oauth", {"provider": "google", "id_token": "x"}),
            ("/auth/google", {"id_token": "x"}),
        ],
    )
    def test_the_refusal_names_the_way_that_opens_the_account(
        self, client, db, google_verified, monkeypatch, url, body
    ):
        """MEH-4467: an account made with Apple has no password, so «sign in
        with a password» sent its owner to a dead end."""
        monkeypatch.setattr(settings, "google_client_id", "cid")
        db.add(User(email=EMAIL, name="יעל", apple_id="apple-1", role="consumer"))
        db.commit()
        resp = client.post(url, json=body)
        assert resp.status_code == 409, resp.text
        assert resp.json()["detail"]["code"] == "oauth_email_has_apple"

    @pytest.mark.parametrize(
        "kwargs,tried,code",
        [
            ({"password_hash": "x", "google_id": "g"}, "apple", "has_password"),
            ({"google_id": "g"}, "apple", "has_google"),
            ({"apple_id": "a"}, "google", "has_apple"),
            ({"google_id": "g"}, "google", "other_identity"),
            ({"apple_id": "a"}, "apple", "other_identity"),
        ],
    )
    def test_each_kind_of_account_gets_its_own_way_in(self, kwargs, tried, code):
        from app.services.signup_race import email_taken_error

        error = email_taken_error(User(email=EMAIL, name="יעל", **kwargs), tried)
        assert error.status_code == 409
        assert error.detail["code"] == f"oauth_email_{code}"

    # Already a producer -------------------------------------------------

    def test_existing_producer_returns_409(self, client, db, google_verified):
        producer = Producer(name="העסק של יעל", city="תל אביב", status="approved")
        db.add(producer)
        db.flush()
        db.add(
            User(
                email=EMAIL,
                name="יעל",
                google_id=GOOGLE_SUB,
                role="producer",
                producer_id=producer.id,
                is_producer=True,
            )
        )
        db.commit()

        resp = client.post(
            "/auth/register/producer/oauth",
            json={"provider": "google", "id_token": "ignored"},
        )
        assert resp.status_code == 409
        assert "עסק" in detail_text(resp.json()["detail"])

    # Provider misconfigured ---------------------------------------------

    def test_google_unconfigured_returns_503(self, client, monkeypatch):
        monkeypatch.setattr(settings, "google_client_id", "")
        resp = client.post(
            "/auth/register/producer/oauth",
            json={"provider": "google", "id_token": "whatever"},
        )
        assert resp.status_code == 503
        assert "Google" in detail_text(resp.json()["detail"])

    # Invalid token ------------------------------------------------------

    def test_invalid_google_token_returns_401(self, client, monkeypatch):
        monkeypatch.setattr(settings, "google_client_id", "dummy-google-id")
        monkeypatch.setattr(auth_router, "_verify_google_token", lambda t: None)
        monkeypatch.setattr(reg_router, "_verify_google_token", lambda t: None)
        resp = client.post(
            "/auth/register/producer/oauth",
            json={"provider": "google", "id_token": "bad"},
        )
        assert resp.status_code == 401

    # Schema validation --------------------------------------------------

    def test_unknown_provider_returns_422(self, client):
        resp = client.post(
            "/auth/register/producer/oauth",
            json={"provider": "facebook", "id_token": "x"},
        )
        assert resp.status_code == 422


class TestPlainOAuthTakeoverGuard:
    """MEH-1624 gap 2 — the MEH-166 takeover guard on the PLAIN OAuth login
    endpoints (auth.py:767-771 for Google, :1098-1102 for Apple).

    Only the step-0 twin (`/auth/register/producer/oauth`, pinned above at
    test_email_collision_with_password_account_returns_409) had coverage. The
    guard on `/auth/google` and `/auth/apple` is the one that stops a silent
    account takeover on the ordinary login path: without it, anyone able to
    mint an id_token for an address that is already a password account would
    be linked straight into it.

    These reuse this module's verifier fixtures — `_verify_google_token` /
    `_verify_apple_token` are shared by all three endpoints, so the same stub
    drives them.
    """

    def test_google_login_into_password_account_returns_409(
        self, client, db, google_verified
    ):
        make_user(db, email=EMAIL, name="Yael")
        resp = client.post("/auth/google", json={"id_token": "whatever"})
        assert resp.status_code == 409
        # And no silent link happened.
        db.expire_all()
        user = db.query(User).filter(User.email == EMAIL).one()
        assert user.google_id is None

    def test_apple_login_into_password_account_returns_409(
        self, client, db, apple_verified
    ):
        make_user(db, email=EMAIL, name="Yael")
        resp = client.post("/auth/apple", json={"id_token": "whatever"})
        assert resp.status_code == 409
        db.expire_all()
        user = db.query(User).filter(User.email == EMAIL).one()
        assert user.apple_id is None

    def test_google_login_into_apple_account_returns_409(
        self, client, db, google_verified
    ):
        """Cross-provider arm: the guard is `not user.google_id`, so an
        Apple-only account must be refused a Google link too."""
        db.add(
            User(
                email=EMAIL,
                name="Yael",
                apple_id="apple-sub-existing",
                role="consumer",
                email_verified=True,
            )
        )
        db.commit()
        resp = client.post("/auth/google", json={"id_token": "whatever"})
        assert resp.status_code == 409

    def test_google_login_relinks_own_account(self, client, db, google_verified):
        """Control: a returning Google user is NOT blocked by the guard."""
        db.add(
            User(
                email=EMAIL,
                name="Yael",
                google_id=GOOGLE_SUB,
                role="consumer",
                email_verified=True,
            )
        )
        db.commit()
        resp = client.post("/auth/google", json={"id_token": "whatever"})
        assert resp.status_code == 200
        assert resp.json()["access_token"]

    def test_apple_login_relinks_own_account(self, client, db, apple_verified):
        """Control for the Apple arm. Added in review: the blocking case alone
        would also pass against a guard that rejected EVERY Apple login, so the
        success path is what proves the 409 above is selective."""
        db.add(
            User(
                email=EMAIL,
                name="Yael",
                apple_id=APPLE_SUB,
                role="consumer",
                email_verified=True,
            )
        )
        db.commit()
        resp = client.post("/auth/apple", json={"id_token": "whatever"})
        assert resp.status_code == 200
        assert resp.json()["access_token"]
