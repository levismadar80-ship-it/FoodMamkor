"""Refs MEH-4259 PR 3 (09/12/2026) — a bounce is visible for every account, not
only a business owner's: the admin users list carries `email_undeliverable`
per row, from the same derived rule as GET /users/me/email-status.

Sapir approved «מאשרת תתקן את הכל» on 09/12 (PR 3 of the plan).
"""

from __future__ import annotations

from app.services.email_failure_digest import (
    email_undeliverable,
    undeliverable_addresses,
)
from conftest import auth_header, make_user
from test_meh4259_owner_email_banner import _add

USERS = "/admin/users"


def _row(client, admin, email):
    rows = client.get(USERS, headers=auth_header(admin)).json()
    return next(r for r in rows if r["email"] == email)


def test_a_customer_bounce_is_flagged_in_the_admin_users_list(client, db):
    admin = make_user(db, email="boss@example.com", role="admin")
    customer = make_user(db, email="buyer@example.com")
    _add(db, customer, "email.bounced")
    assert _row(client, admin, "buyer@example.com")["email_undeliverable"] is True


def test_a_clean_account_is_not_flagged(client, db):
    admin = make_user(db, email="boss@example.com", role="admin")
    make_user(db, email="fine@example.com")
    assert _row(client, admin, "fine@example.com")["email_undeliverable"] is False


def test_a_delivery_after_the_bounce_clears_the_flag(client, db):
    admin = make_user(db, email="boss@example.com", role="admin")
    customer = make_user(db, email="buyer@example.com")
    _add(db, customer, "email.bounced", minutes_ago=10)
    _add(db, customer, "email.delivered", minutes_ago=1)
    assert _row(client, admin, "buyer@example.com")["email_undeliverable"] is False


def test_a_bounce_older_than_30_days_is_not_flagged(client, db):
    admin = make_user(db, email="boss@example.com", role="admin")
    customer = make_user(db, email="buyer@example.com")
    _add(db, customer, "email.bounced", minutes_ago=31 * 24 * 60)
    assert _row(client, admin, "buyer@example.com")["email_undeliverable"] is False


def test_the_batch_answer_matches_the_single_answer(db):
    """The admin list (one grouped read) and the banner (one account) must never
    disagree: same rows, both answers, every case above."""
    users = {
        "bounced": make_user(db, email="a@example.com"),
        "cleared": make_user(db, email="b@example.com"),
        "old": make_user(db, email="c@example.com"),
        "complained": make_user(db, email="d@example.com"),
        "none": make_user(db, email="e@example.com"),
    }
    _add(db, users["bounced"], "email.bounced")
    _add(db, users["cleared"], "email.bounced", minutes_ago=10)
    _add(db, users["cleared"], "email.delivered", minutes_ago=1)
    _add(db, users["old"], "email.suppressed", minutes_ago=31 * 24 * 60)
    _add(db, users["complained"], "email.complained")
    bad = undeliverable_addresses(db)
    for user in users.values():
        assert (user.email.lower() in bad) is email_undeliverable(db, user.id), user.email
    assert bad == {"a@example.com", "d@example.com"}
