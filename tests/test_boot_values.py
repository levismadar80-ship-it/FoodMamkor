"""A missing, empty or blank value never opens anything (MEH-4467)."""

import pytest

from app import config

MISSING = [None, "", "   "]
# Every setting whose name says it is a secret. A new one must be added here,
# next to what the server does when it is empty.
EMPTY_MEANS = {
    "secret_key": "production does not boot",
    "admin_password": "no admin account is seeded",
    "anthropic_api_key": "AI features off",
    "cloudinary_api_key": "image upload off",
    "cloudinary_api_secret": "image upload off",
    "gemini_api_key": "meaning-based search off",
    "google_client_secret": "Google code sign-in answers 503",
    "google_places_api_key": "Google rating hidden",
    "leads_sync_token": "route answers 404",
    "meta_publish_token": "nothing is published",
    "r2_images_access_key_id": "image copy skipped",
    "r2_images_secret_access_key": "image copy skipped",
    "otp_test_code": "no test code is accepted",
    "resend_api_key": "deployed environments do not boot",
    "resend_webhook_secret": "webhook answers 503",
    "vapid_private_key": "push off",
    "vapid_public_key": "push off",
    "whatsapp_access_token": "WhatsApp sending off",
    "whatsapp_app_secret": "webhook answers 403",
    "whatsapp_verify_token": "webhook answers 403",
}


def _boot(monkeypatch, **env):
    base = {
        "ENV": "development",
        "RAILWAY_ENVIRONMENT": "",
        "SECRET_KEY": "x" * 64,
        "JWT_SECRET_KEY": "",
        "SUPER_ADMIN_EMAIL": "owner@example.com",
        "FRONTEND_URL": "https://mehamakor.co.il",
        "DATABASE_URL": "postgresql://plain/db",
        "DATABASE_URL_PRODUCTION": "postgresql://prod/db",
        "DATABASE_URL_STAGING": "postgresql://staging/db",
    }
    # A developer's .env must not fill in for a value the test removed.
    monkeypatch.setitem(config.Settings.model_config, "env_file", None)
    for name, value in {**base, **env}.items():
        if value is None:
            monkeypatch.delenv(name, raising=False)
        else:
            monkeypatch.setenv(name, value)
    return config._load_settings()


@pytest.mark.parametrize("key", MISSING)
@pytest.mark.parametrize(
    "where",
    [
        {"ENV": "production"},
        {"ENV": None, "RAILWAY_ENVIRONMENT": "production"},
        {"ENV": "", "RAILWAY_ENVIRONMENT": "production"},
        {"ENV": "development", "RAILWAY_ENVIRONMENT": "production"},
    ],
)
def test_production_never_boots_without_a_real_sign_in_key(monkeypatch, where, key):
    with pytest.raises(RuntimeError, match="JWT_SECRET_KEY"):
        _boot(monkeypatch, SECRET_KEY=key, **where)


@pytest.mark.parametrize("key", MISSING)
def test_elsewhere_a_missing_sign_in_key_is_random(monkeypatch, key):
    first = _boot(monkeypatch, SECRET_KEY=key).secret_key
    assert len(first) == 64
    assert first != _boot(monkeypatch, SECRET_KEY=key).secret_key


@pytest.mark.parametrize("env", MISSING)
@pytest.mark.parametrize(
    ("railway", "database"),
    [
        ("production", "postgresql://prod/db"),
        ("staging", "postgresql://staging/db"),
    ],
)
def test_a_forgotten_env_is_read_from_railway(monkeypatch, env, railway, database):
    loaded = _boot(monkeypatch, ENV=env, RAILWAY_ENVIRONMENT=railway)
    assert (loaded.env, loaded.database_url) == (railway, database)


def test_an_env_that_is_set_wins_over_railway(monkeypatch):
    loaded = _boot(monkeypatch, ENV="staging", RAILWAY_ENVIRONMENT="production")
    assert loaded.env == "staging"


def test_every_secret_says_what_empty_means():
    words = ("secret", "token", "password", "_code", "_key", "_key_id")
    named = {f for f in config.Settings.model_fields if any(w in f for w in words)}
    named = {f for f in named if not f.endswith(("_minutes", "_days"))}
    assert named <= set(EMPTY_MEANS), sorted(named - set(EMPTY_MEANS))
    assert set(EMPTY_MEANS) <= set(config.Settings.model_fields)


@pytest.mark.parametrize("field", sorted(set(EMPTY_MEANS) - {"secret_key"}))
def test_a_blank_secret_is_empty_and_a_real_one_is_untouched(monkeypatch, field):
    assert getattr(_boot(monkeypatch, **{field.upper(): "   "}), field) == ""
    assert getattr(_boot(monkeypatch, **{field.upper(): " a b "}), field) == " a b "
