"""MEH-4467 — the migration that brings the approval checklist up to date
changes only items still worded as seeded, and deletes none."""

import importlib.util
import io
from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations

from app.database import engine
from app.models.models import AdminChecklistItem

_VERSIONS = Path(__file__).parent.parent / "backend" / "alembic" / "versions"


def _load(name):
    spec = importlib.util.spec_from_file_location(
        name, next(_VERSIONS.glob(f"*{name}*.py"))
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


REV = _load("c2e7a4d9f1b6")
SEED = _load("d4a9c31e6f82")._SEED_ITEMS


def _run(step):
    with engine.begin() as conn, Operations.context(MigrationContext.configure(conn)):
        getattr(REV, step)()


def _rows(db):
    db.expire_all()
    rows = db.query(AdminChecklistItem).order_by(AdminChecklistItem.position).all()
    return [(r.label, r.hint, r.active) for r in rows]


@pytest.fixture
def seeded(db):
    db.query(AdminChecklistItem).delete()
    for position, label, hint in SEED:
        db.add(AdminChecklistItem(position=position, label=label, hint=hint))
    db.commit()
    return db


def test_the_seeded_list_gets_todays_wording(seeded):
    _run("upgrade")
    rows = _rows(seeded)
    active = [label for label, _, on in rows if on]
    assert len(rows) == len(SEED) + 1  # nothing deleted
    assert "רישיון נבדק (אם יש מספר)" in active
    assert "שיחה קצרה עם בית העסק (אם משהו לא ברור)" in active
    assert active[-1] == "מייצרים או מגדלים בעצמם"
    assert ("החלטה מנומקת: אישור / השלמה / דחייה", None, False) in rows


def test_an_item_someone_edited_keeps_its_wording(seeded):
    licence = seeded.query(AdminChecklistItem).filter_by(position=30).one()
    licence.hint = "ניסוח שלי"
    seeded.commit()
    _run("upgrade")
    assert ("רישיון הוצלב מול מאגר משרד הבריאות", "ניסוח שלי", True) in _rows(seeded)


def test_running_it_twice_changes_nothing_more(seeded):
    _run("upgrade")
    once = _rows(seeded)
    _run("upgrade")
    assert _rows(seeded) == once


def test_downgrade_puts_the_seeded_wording_back(seeded):
    before = _rows(seeded)
    _run("upgrade")
    _run("downgrade")
    after = _rows(seeded)
    assert after[: len(before)] == before
    assert after[-1][2] is False  # the added item is retired, not deleted


def test_a_retired_item_with_an_edited_hint_is_left_alone(seeded):
    item = seeded.query(AdminChecklistItem).filter_by(
        label="החלטה מנומקת: אישור / השלמה / דחייה"
    )
    item.one().hint = "ניסוח שלי"
    seeded.commit()
    _run("upgrade")
    seeded.expire_all()
    assert item.one().active is True


def test_an_empty_list_gets_the_new_item(seeded):
    seeded.query(AdminChecklistItem).delete()
    seeded.commit()
    _run("upgrade")
    assert [label for label, _, _ in _rows(seeded)] == ["מייצרים או מגדלים בעצמם"]


def test_both_steps_render_offline():
    # scripts/ci/squawk-new-revisions.sh renders every new revision with --sql.
    out = io.StringIO()
    ctx = MigrationContext.configure(
        dialect_name="postgresql",
        opts={"as_sql": True, "output_buffer": out, "literal_binds": True},
    )
    with Operations.context(ctx):
        REV.upgrade()
        REV.downgrade()
    assert "INSERT INTO admin_checklist_items" in out.getvalue()
