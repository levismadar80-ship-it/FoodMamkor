"""MEH-4182 — a report can name one item of the business (revision e5b7c3d9a1f4).

Schema behaviour only; the routes that write these rows come in the same card's
route PR. Two halves:

1. Behaviour on the test database (built by `create_all` from the models):
   one report per reporter per kind, the kind/column CHECKs, and SET NULL —
   deleting a reported item must keep the report (the Fable review of 02/12:
   CASCADE let an owner erase open reports by deleting the recipe).
2. Parity: the test database comes from the models, production from the
   migration, and `alembic check` does not compare CHECK constraints or
   partial-index predicates (measured 02/12, alembic 1.20). So the `reports`
   indexes and constraints of a database built by `alembic upgrade head` are
   compared with the test database's. Foreign keys are compared by
   definition only: `resolved_by`'s FK already had a different name in the
   two builds before this card (fk_reports_resolved_by_users vs the default).
"""

from __future__ import annotations

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

from datetime import date

from app.models.models import Event, ProducerRecipe, Report
from conftest import make_producer, make_user
from test_alembic_roundtrip import _alembic, scratch_db  # noqa: F401 — fixture


def _recipe(db, producer):
    recipe = ProducerRecipe(
        producer_id=producer.id,
        title="עוגת שמרים",
        ingredients="קמח",
        instructions="ללוש",
    )
    db.add(recipe)
    db.commit()
    return recipe


def _report(db, reporter, producer, **target):
    row = Report(reporter_id=reporter.id, producer_id=producer.id, reason="r", **target)
    db.add(row)
    db.commit()
    return row


def _refused(db, **kwargs):
    db.add(Report(reason="r", **kwargs))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


class TestOnePerReporterPerKind:
    def test_business_and_item_report_by_the_same_user_are_both_kept(self, db):
        user, producer = make_user(db, email="r1@example.com"), make_producer(db)
        recipe = _recipe(db, producer)
        _report(db, user, producer)
        _report(db, user, producer, target_kind="recipe", recipe_id=recipe.id)
        assert db.query(Report).filter_by(reporter_id=user.id).count() == 2

    def test_a_second_report_on_the_same_item_is_refused(self, db):
        user, producer = make_user(db, email="r2@example.com"), make_producer(db)
        recipe = _recipe(db, producer)
        _report(db, user, producer, target_kind="recipe", recipe_id=recipe.id)
        _refused(
            db,
            reporter_id=user.id,
            producer_id=producer.id,
            target_kind="recipe",
            recipe_id=recipe.id,
        )

    def test_a_second_business_report_is_refused(self, db):
        user, producer = make_user(db, email="r3@example.com"), make_producer(db)
        _report(db, user, producer)
        _refused(db, reporter_id=user.id, producer_id=producer.id)

    def test_two_users_may_report_the_same_item(self, db):
        producer = make_producer(db)
        recipe = _recipe(db, producer)
        for email in ("r4a@example.com", "r4b@example.com"):
            user = make_user(db, email=email)
            _report(db, user, producer, target_kind="recipe", recipe_id=recipe.id)
        assert db.query(Report).filter_by(recipe_id=recipe.id).count() == 2


class TestKindAndColumnAgree:
    def test_an_item_column_on_a_business_report_is_refused(self, db):
        user, producer = make_user(db, email="k1@example.com"), make_producer(db)
        recipe = _recipe(db, producer)
        _refused(db, reporter_id=user.id, producer_id=producer.id, recipe_id=recipe.id)

    def test_a_column_of_another_kind_is_refused(self, db):
        user, producer = make_user(db, email="k2@example.com"), make_producer(db)
        recipe = _recipe(db, producer)
        _refused(
            db,
            reporter_id=user.id,
            producer_id=producer.id,
            target_kind="event",
            recipe_id=recipe.id,
        )

    def test_an_unknown_kind_is_refused(self, db):
        user, producer = make_user(db, email="k3@example.com"), make_producer(db)
        _refused(db, reporter_id=user.id, producer_id=producer.id, target_kind="photo")


class TestDeletingTheItemKeepsTheReport:
    def test_deleting_a_reported_recipe_keeps_the_report_with_its_title(self, db):
        user, producer = make_user(db, email="d1@example.com"), make_producer(db)
        recipe = _recipe(db, producer)
        row = _report(
            db,
            user,
            producer,
            target_kind="recipe",
            recipe_id=recipe.id,
            target_title="עוגת שמרים",
        )
        db.delete(recipe)
        db.commit()
        db.refresh(row)
        assert (row.target_kind, row.recipe_id, row.target_title, row.status) == (
            "recipe",
            None,
            "עוגת שמרים",
            "open",
        )

    def test_a_deleted_event_keeps_its_report_and_frees_no_business_slot(self, db):
        user, producer = make_user(db, email="d2@example.com"), make_producer(db)
        event = Event(
            producer_id=producer.id,
            title="יום פתוח",
            event_date=date(2099, 1, 1),
            city="תל אביב",
            category="שוק",
        )
        db.add(event)
        db.commit()
        _report(db, user, producer)
        _report(db, user, producer, target_kind="event", event_id=event.id)
        db.delete(event)
        db.commit()  # an orphaned item report must not collide with the business one
        assert db.query(Report).filter_by(reporter_id=user.id).count() == 2

    def test_deleting_the_business_still_removes_its_reports(self, db):
        user, producer = make_user(db, email="d3@example.com"), make_producer(db)
        recipe = _recipe(db, producer)
        _report(db, user, producer, target_kind="recipe", recipe_id=recipe.id)
        db.delete(producer)
        db.commit()
        assert db.query(Report).filter_by(reporter_id=user.id).count() == 0


def _reports_schema(url: str) -> set[tuple[str, str]]:
    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            rows = conn.execute(
                text(
                    """
                    SELECT indexname, indexdef FROM pg_indexes
                    WHERE schemaname = 'public' AND tablename = 'reports'
                    UNION ALL
                    SELECT CASE WHEN con.contype = 'f' THEN 'fk' ELSE con.conname END,
                           pg_get_constraintdef(con.oid)
                    FROM pg_constraint con JOIN pg_class rel ON rel.oid = con.conrelid
                    WHERE rel.relname = 'reports'
                    UNION ALL
                    SELECT column_name, concat_ws(' ', data_type,
                           character_maximum_length, is_nullable, column_default)
                    FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'reports'
                    """
                )
            ).all()
    finally:
        engine.dispose()
    return {tuple(r) for r in rows}


@pytest.mark.serial
def test_migration_and_models_build_the_same_reports_table(db, scratch_db):  # noqa: F811
    _alembic(scratch_db, "upgrade", "head")
    from_migration = _reports_schema(scratch_db)
    from_models = _reports_schema(
        db.get_bind().engine.url.render_as_string(hide_password=False)
    )
    # Discriminating: the comparison covers the predicates and CHECKs that
    # `alembic check` cannot see.
    names = {name for name, _ in from_migration}
    assert {"uq_report_business", "ck_report_target_column", "target_kind"} <= names, (
        names
    )
    assert from_migration == from_models, (
        f"only in migration: {sorted(from_migration - from_models)}\n"
        f"only in models: {sorted(from_models - from_migration)}"
    )
