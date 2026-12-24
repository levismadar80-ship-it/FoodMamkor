"""CI's Postgres runs without crash safety, and no other server does
(conftest `_skip_crash_safety`, MEH-4467)."""

import os

import pytest
from sqlalchemy import text

from app.database import engine
from conftest import _skip_crash_safety

SERVER = "postgresql://postgres:postgres@{}:5432/mehamakor_test"


@pytest.mark.skipif(
    os.environ.get("GITHUB_ACTIONS") != "true", reason="the setting is CI-only"
)
def test_ci_does_not_wait_for_the_disk():
    with engine.connect() as conn:
        assert conn.execute(text("SHOW fsync")).scalar() == "off"


def test_a_server_outside_the_runner_is_left_alone(monkeypatch):
    monkeypatch.setenv("GITHUB_ACTIONS", "true")
    assert _skip_crash_safety(SERVER.format("db.example.com")) is False


def test_a_developers_own_server_is_left_alone(monkeypatch):
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
    assert _skip_crash_safety(SERVER.format("localhost")) is False
