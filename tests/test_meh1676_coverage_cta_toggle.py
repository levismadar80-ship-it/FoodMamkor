"""MEH-1676 — the owner can switch the «לשאול בוואטסאפ» CTA on from the dashboard.

`producers.coverage_cta_enabled` exists since MEH-1677 (B1) and the public CTA
already honours it, but `ProducerUpdate` did not accept it, so PUT
/producers/me silently ignored the owner's choice. These pin: the owner can
turn it on and back off (it starts off, Sapir 31/12/2026), the owner payload reflects it, and an explicit null
(the column is NOT NULL) is a 422, not a 500.
"""

import importlib.util
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from conftest import auth_header, make_producer, make_user
from sqlalchemy import text

from app.database import engine

_REV_FILE = (
    Path(__file__).resolve().parents[1]
    / "backend/alembic/versions"
    / "20261231_1430_c5e8a2f7d1b4_meh1676_coverage_cta_opt_in.py"
)


def _run_revision(step):
    """Run the revision's own upgrade() or downgrade() on the test database."""
    spec = importlib.util.spec_from_file_location("rev_c5e8a2f7d1b4", _REV_FILE)
    rev = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(rev)
    with engine.begin() as conn:
        with Operations.context(MigrationContext.configure(conn)):
            getattr(rev, step)()


def _owner(db):
    user = make_user(db, role="producer")
    producer = make_producer(db)
    user.producer_id = producer.id
    db.commit()
    return user, producer


def test_owner_turns_the_coverage_cta_on_and_off(client, db):
    user, producer = _owner(db)
    assert producer.coverage_cta_enabled is False
    resp = client.put(
        "/producers/me", json={"coverage_cta_enabled": True}, headers=auth_header(user)
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.coverage_cta_enabled is True
    assert (
        client.get("/producers/me", headers=auth_header(user)).json()[
            "coverage_cta_enabled"
        ]
        is True
    )
    resp = client.put(
        "/producers/me", json={"coverage_cta_enabled": False}, headers=auth_header(user)
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.coverage_cta_enabled is False


def test_explicit_null_is_rejected(client, db):
    user, producer = _owner(db)
    resp = client.put(
        "/producers/me", json={"coverage_cta_enabled": None}, headers=auth_header(user)
    )
    assert resp.status_code == 422, resp.text
    db.refresh(producer)
    assert producer.coverage_cta_enabled is False


def test_the_revision_turns_every_row_off_and_the_owner_choice_after_it_stays(
    client, db
):
    user, was_on = _owner(db)
    was_off = make_producer(db, name="היה כבוי")
    was_on.coverage_cta_enabled = True
    was_off.coverage_cta_enabled = False
    db.commit()

    _run_revision("downgrade")  # the old default, as before the revision
    _run_revision("upgrade")

    db.refresh(was_on)
    db.refresh(was_off)
    assert was_on.coverage_cta_enabled is False
    assert was_off.coverage_cta_enabled is False
    assert make_producer(db, name="חדש").coverage_cta_enabled is False
    # A writer that skips the ORM gets the column's own default.
    default = db.execute(
        text(
            "SELECT column_default FROM information_schema.columns "
            "WHERE table_name = 'producers' "
            "AND column_name = 'coverage_cta_enabled'"
        )
    ).scalar_one()
    assert default == "false"

    for body in ({"coverage_cta_enabled": True}, {"description": "תיאור חדש"}):
        resp = client.put("/producers/me", json=body, headers=auth_header(user))
        assert resp.status_code == 200, resp.text
    db.refresh(was_on)
    assert was_on.coverage_cta_enabled is True
