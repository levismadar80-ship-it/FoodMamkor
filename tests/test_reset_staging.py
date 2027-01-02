"""MEH-3631: backend/scripts/reset_staging.py — staging data reset.

Runs the REAL script module (loaded by path, never a copy) against the test
database: the guard, the dry run, and one full wipe + seed-chain run.
"""

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

import pytest
from _warm_python import WarmPython
from sqlalchemy import text

from app.database import engine
from app.models import Producer
from app.models.models import AdminSetting, City, StaticPage, User

SCRIPT = (
    Path(__file__).resolve().parents[1] / "backend" / "scripts" / "reset_staging.py"
)


def _load():
    spec = importlib.util.spec_from_file_location("reset_staging", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


reset_staging = _load()

STAGING_URL = "postgresql://u:p@postgres.railway.internal:5432/railway"
LOCAL_URL = "postgresql://postgres:postgres@localhost:5432/mehamakor_test"


# ------------------------------------------------------------------ guard


@pytest.mark.parametrize(
    "url, env, railway_env",
    [
        (LOCAL_URL, "production", ""),  # ENV=production beats a local host
        (STAGING_URL, "development", "production"),
        (STAGING_URL, "Production", "staging"),  # case-insensitive, prod wins
        (STAGING_URL, "development", ""),  # remote host, no staging signal
        (STAGING_URL, "development", "pr-123"),
        ("postgresql://u:p@localhost/x?host=prod.example", "development", ""),
        ("postgresql://u:p@localhost/x?hostaddr=10.0.0.1", "development", "staging"),
    ],
)
def test_guard_refuses(url, env, railway_env):
    assert reset_staging.reset_refusal(url, env, railway_env) is not None


@pytest.mark.parametrize(
    "url, railway_env",
    [
        (LOCAL_URL, ""),
        ("postgresql+psycopg2://postgres@127.0.0.1/x", ""),
        (STAGING_URL, "staging"),
        (STAGING_URL, " Staging "),
    ],
)
def test_guard_allows(url, railway_env):
    assert reset_staging.reset_refusal(url, "development", railway_env) is None


def test_guard_refuses_the_production_database_url():
    prod = "postgresql://u:p@prod-db.railway.internal:5432/railway"
    assert reset_staging.reset_refusal(prod, "development", "staging", prod) is not None
    assert (
        reset_staging.reset_refusal(STAGING_URL, "development", "staging", prod) is None
    )


def test_main_refuses_production_and_writes_nothing(db, monkeypatch):
    from app.config import settings

    db.add(User(email="keep-me@example.com", name="x", role="consumer"))
    db.commit()
    monkeypatch.setattr(settings, "env", "production")

    assert reset_staging.main(["--confirm"]) == 2
    assert db.query(User).count() == 1


# ------------------------------------------------------------- keep list


def test_keep_tables_exist_in_models():
    """A renamed reference table would silently move to the wipe list."""
    from app.database import Base

    model_tables = set(Base.metadata.tables)
    alembic_only = {"alembic_version"}
    assert reset_staging.KEEP_TABLES - alembic_only <= model_tables


def _keys_to_wiped_tables(kept: frozenset[str]) -> list[tuple[str, str]]:
    from app.database import Base

    return [
        (name, fk.target_fullname)
        for name in sorted(kept & set(Base.metadata.tables))
        for fk in Base.metadata.tables[name].foreign_keys
        if fk.column.table.name not in kept
    ]


def test_no_kept_table_points_at_a_wiped_one():
    """TRUNCATE without CASCADE fails on such a key; catch it here, not on staging."""
    # control: no kept table has a foreign key today, so show that one is found
    with_products = reset_staging.KEEP_TABLES | {"products"}
    assert ("products", "producers.id") in _keys_to_wiped_tables(with_products)
    assert _keys_to_wiped_tables(reset_staging.KEEP_TABLES) == []


def test_seed_chain_matches_the_e2e_backend():
    """One recipe for staging and the PR E2E backend (start-local-backend.sh)."""
    sh = (
        Path(__file__).resolve().parents[1]
        / "scripts"
        / "e2e"
        / "start-local-backend.sh"
    ).read_text()
    # Reads a shell script as text: nothing runs it in pytest (testing.md MEH-3531).
    sh_steps = [
        tuple(line.split('"$PY" ', 1)[1].split())
        for line in sh.splitlines()
        if line.startswith('"$PY" ') and "alembic" not in line
    ]
    assert sh_steps == list(reset_staging.SEED_CHAIN)


# ------------------------------------------------------------ dry run / run


def _seed_old_state(db):
    db.add(City(name_he="חיפה"))
    db.add(AdminSetting(key="reset-test", value="נשמר"))
    db.add(StaticPage(slug="about", title="אודות", body="טקסט שנערך בידי האדמין"))
    db.add(User(email="ok+mwq1@example.com", name="e2e leftover", role="consumer"))
    db.add(
        Producer(
            name="בדיקת מטמון", slug="old-cache-test", city="חיפה", status="approved"
        )
    )
    db.commit()


def test_dry_run_changes_nothing(db, capsys):
    _seed_old_state(db)

    assert reset_staging.main([]) == 0

    assert db.query(User).count() == 1
    assert db.query(Producer).count() == 1
    out = capsys.readouterr().out
    assert "dry run" in out
    assert "users" in out and "producers" in out


@pytest.fixture
def demo_env(monkeypatch):
    for var in reset_staging.REQUIRED_ENV:
        monkeypatch.setenv(var, os.environ.get(var) or "Reset-Test-Pass-9!")
    monkeypatch.setenv("ENV", "development")


@pytest.fixture
def alembic_version_row():
    """create_all builds no alembic_version; make one so its survival is checked."""
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS alembic_version (version_num varchar(32) PRIMARY KEY)"
            )
        )
        conn.execute(text("INSERT INTO alembic_version VALUES ('abc123')"))
    yield
    with engine.begin() as conn:
        conn.execute(text("DROP TABLE alembic_version"))


def test_wipe_list_excludes_every_kept_table(alembic_version_row):
    with engine.connect() as conn:
        wiped = set(reset_staging.tables_to_wipe(conn))
    assert "users" in wiped and "producers" in wiped
    assert not wiped & reset_staging.KEEP_TABLES


def test_missing_demo_password_refuses_before_wiping(db, demo_env, monkeypatch):
    monkeypatch.delenv("DEMO_ADMIN_PASSWORD")
    _seed_old_state(db)

    assert reset_staging.main(["--confirm"]) == 2
    assert db.query(User).count() == 1


def test_seed_failure_after_wipe_says_so(db, demo_env, monkeypatch, capsys):
    monkeypatch.setattr(
        reset_staging, "SEED_CHAIN", (("-c", "import sys; sys.exit(3)"),)
    )
    _seed_old_state(db)

    assert reset_staging.main(["--confirm"]) == 1
    assert "WIPED and only partly seeded" in capsys.readouterr().err


@pytest.fixture
def warm_python(monkeypatch):
    warm = WarmPython(reset_staging.ROOT)
    # The script's own name for the module, so nobody else's is replaced.
    monkeypatch.setattr(reset_staging, "subprocess", warm)
    yield warm
    warm.close()


@pytest.mark.parametrize("step", sorted({s[0] for s in reset_staging.SEED_CHAIN}))
def test_each_step_finds_the_app_by_itself(step):
    # The warm process has the app imported, so it cannot show this.
    path = SCRIPT.parents[1] / step
    in_backend = path.parent == SCRIPT.parents[1]  # Python adds a script's folder
    assert in_backend or "sys.path.insert(" in path.read_text(encoding="utf-8")


def test_a_step_that_fails_is_not_taken_for_a_pass(tmp_path, warm_python):
    for body, code in (("raise SystemExit(3)", 3), ("1 / 0", 1), ("pass", 0)):
        script = tmp_path / f"step{code}.py"
        script.write_text(body, encoding="utf-8")
        assert warm_python.run([sys.executable, str(script)]).returncode == code
    with pytest.raises(subprocess.CalledProcessError):
        warm_python.run([sys.executable, str(tmp_path / "step3.py")], check=True)


def test_confirm_wipes_then_reseeds(db, demo_env, alembic_version_row, warm_python):
    _seed_old_state(db)

    assert reset_staging.main(["--confirm"]) == 0
    assert warm_python.ran == list(reset_staging.SEED_CHAIN)
    db.expire_all()

    # wiped
    assert db.query(User).filter(User.email == "ok+mwq1@example.com").count() == 0
    assert db.query(Producer).filter(Producer.slug == "old-cache-test").count() == 0
    # kept, untouched
    page = db.query(StaticPage).filter(StaticPage.slug == "about").one()
    assert page.body == "טקסט שנערך בידי האדמין"
    assert db.query(City).filter(City.name_he == "חיפה").count() == 1
    assert db.get(AdminSetting, "reset-test").value == "נשמר"
    with engine.connect() as conn:
        assert (
            conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            == "abc123"
        )
    # re-seeded by the chain
    assert db.query(Producer).filter(Producer.slug == "ruach-hasadeh").count() == 1
    emails = {e for (e,) in db.query(User.email)}
    assert {
        "demo-owner@example.com",
        "demo-consumer@example.com",
        "demo-admin@example.com",
    } <= emails
    with engine.connect() as conn:
        golden = conn.execute(
            text("SELECT count(*) FROM producers WHERE slug LIKE 'golden-%'")
        ).scalar_one()
    assert golden >= 5
