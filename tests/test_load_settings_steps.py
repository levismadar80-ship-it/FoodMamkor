"""The database-address and sign-in-secret steps of the settings loader.

The owner-email and site-address steps have their own files
(test_meh2890_super_admin_env.py, test_meh3388_frontend_url_guard.py); these
two had no test when the loader was split into steps (MEH-4467).
"""

import pytest

from app import config


def _boot(monkeypatch, **env):
    """Every var is SET (possibly to ""), never deleted, so a developer's
    local .env cannot leak into the test."""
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
    for name, value in {**base, **env}.items():
        monkeypatch.setenv(name, value)
    return config._load_settings()


@pytest.mark.parametrize(
    ("env", "expected"),
    [
        ("production", "postgresql://prod/db"),
        ("staging", "postgresql://staging/db"),
        ("Staging", "postgresql://staging/db"),
        ("development", "postgresql://plain/db"),
    ],
)
def test_each_environment_reads_its_own_database(monkeypatch, env, expected):
    assert _boot(monkeypatch, ENV=env).database_url == expected


def test_a_missing_staging_address_falls_back_and_says_so(monkeypatch, caplog):
    loaded = _boot(monkeypatch, ENV="staging", DATABASE_URL_STAGING="")
    assert loaded.database_url == "postgresql://plain/db"
    assert "DATABASE_URL_STAGING not set" in caplog.text


def test_production_refuses_to_boot_without_a_sign_in_secret(monkeypatch):
    with pytest.raises(RuntimeError, match="JWT_SECRET_KEY"):
        _boot(
            monkeypatch,
            ENV="production",
            SECRET_KEY=config._DEV_SECRET_SENTINEL,
        )


def test_outside_production_a_missing_secret_is_random(monkeypatch):
    first = _boot(monkeypatch, SECRET_KEY=config._DEV_SECRET_SENTINEL).secret_key
    second = _boot(monkeypatch, SECRET_KEY=config._DEV_SECRET_SENTINEL).secret_key
    assert first != second
    assert config._DEV_SECRET_SENTINEL not in (first, second)


def test_jwt_secret_key_is_read_when_secret_key_is_empty(monkeypatch):
    loaded = _boot(monkeypatch, SECRET_KEY="", JWT_SECRET_KEY="j" * 64)
    assert loaded.secret_key == "j" * 64
