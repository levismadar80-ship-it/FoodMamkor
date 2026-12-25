"""CI's Postgres runs without crash safety, and no other server does
(conftest `_skip_crash_safety`, MEH-4467)."""

import os

import pytest
from sqlalchemy import text

from app.database import engine
from conftest import _skip_crash_safety


@pytest.mark.skipif(
    os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted", reason="MEH-4467: CI only"
)
def test_ci_does_not_wait_for_the_disk():
    with engine.connect() as conn:
        assert conn.execute(text("SHOW fsync")).scalar() == "off"


def test_a_server_outside_the_runner_is_left_alone(monkeypatch):
    monkeypatch.setenv("RUNNER_ENVIRONMENT", "github-hosted")
    assert _skip_crash_safety("postgresql://db.example.com/x") is False


@pytest.mark.parametrize("runner", ["", "self-hosted"])
def test_a_developers_own_server_is_left_alone(monkeypatch, runner):
    monkeypatch.setenv("RUNNER_ENVIRONMENT", runner)
    assert _skip_crash_safety("postgresql://localhost/x") is False
