"""
Shared pytest fixtures for מהמקור backend tests.

Uses an isolated test database (mehamakor_test). Each test gets a fresh
schema via create_all/drop_all.

Under pytest-xdist every worker provisions its own database
(mehamakor_test_gw0, mehamakor_test_gw1, …) — see MEH-1911 below.
"""

import os
import re
import sys
import uuid
from datetime import datetime, timedelta, timezone

# Point the backend at the test database BEFORE importing app modules.
_BASE_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/mehamakor_test",
)

# MEH-1911: per-worker database isolation, so `pytest -n auto` is safe.
#
# Two autouse fixtures below are hostile to a *shared* database:
# `_bootstrap_schema` (session-scoped drop_all/create_all) and
# `_clean_tables` (per-test TRUNCATE of every table). Pointed at one
# database from N workers they corrupt each other's runs — worker A
# TRUNCATEs rows worker B just committed, and each worker runs its own
# drop_all while the others are mid-test. The fix removes the shared
# resource rather than trying to order access to it: one database per
# worker, so both fixtures keep operating on data only their own worker
# can see, unchanged.
#
# `PYTEST_XDIST_WORKER` is set by xdist inside each worker process before
# conftest is imported ("gw0", "gw1", …). It is absent in a serial run and
# absent in the xdist controller, so the serial path below is the exact
# pre-MEH-1911 line: same database name, same fixtures, no CREATE/DROP.
#
# DO NOT move the provisioning after the `from app.database import …`
# below — `app.database` builds the engine from DATABASE_URL at import
# time, so the worker URL has to be in the environment before that runs.
_XDIST_WORKER = os.environ.get("PYTEST_XDIST_WORKER")

# xdist worker ids are "gw<N>"; anything else is not something we will
# splice into a database identifier.
_WORKER_ID_RE = re.compile(r"^gw\d+$")


def _worker_db_name(base_url, worker: str) -> str:
    """`mehamakor_test` + `gw3` -> `mehamakor_test_gw3`."""
    if not _WORKER_ID_RE.match(worker):
        raise RuntimeError(
            f"PYTEST_XDIST_WORKER={worker!r} is not a recognised xdist worker "
            "id (expected 'gw<N>'); refusing to build a database name from it."
        )
    return f"{base_url.database}_{worker}"


def _maintenance_engine(base_url):
    """Engine on the always-present `postgres` db, in AUTOCOMMIT.

    CREATE/DROP DATABASE cannot run inside a transaction block (hence
    AUTOCOMMIT) nor from inside the database being dropped (hence the
    separate maintenance database).
    """
    from sqlalchemy import create_engine

    return create_engine(
        base_url.set(database="postgres"), isolation_level="AUTOCOMMIT"
    )


def _provision_worker_database(base_url_str: str, worker: str) -> str:
    """Create this worker's own database and return its URL.

    Drops a leftover of the same name first, so a previous run that was
    killed before its teardown cannot leak schema or rows into this one.
    """
    from sqlalchemy import text
    from sqlalchemy.engine import make_url

    url = make_url(base_url_str)
    worker_db = _worker_db_name(url, worker)

    engine = _maintenance_engine(url)
    try:
        with engine.connect() as conn:
            # WITH (FORCE) requires PG13+; CI pins postgres:18, the major
            # version production runs (MEH-2914).
            # rtl-ok — "pr-c" below is a workflow filename, not a CSS class.
            # (.github/workflows/pr-checks.yml, job pytest-shard)
            conn.execute(text(f'DROP DATABASE IF EXISTS "{worker_db}" WITH (FORCE)'))
            conn.execute(text(f'CREATE DATABASE "{worker_db}"'))
    finally:
        engine.dispose()

    # hide_password=False: this string becomes DATABASE_URL and has to stay
    # connectable — SQLAlchemy's default rendering masks the password to "***".
    return url.set(database=worker_db).render_as_string(hide_password=False)


def _drop_worker_database(base_url_str: str, worker: str) -> None:
    """Drop this worker's database at session end."""
    from sqlalchemy import text
    from sqlalchemy.engine import make_url

    url = make_url(base_url_str)
    worker_db = _worker_db_name(url, worker)

    engine = _maintenance_engine(url)
    try:
        with engine.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{worker_db}" WITH (FORCE)'))
    finally:
        engine.dispose()


def _skip_crash_safety(base_url_str: str) -> bool:
    """Tell CI's throwaway Postgres not to wait for the disk (MEH-4467).

    `_clean_tables` gives every table a new file before every test, and
    Postgres waits for each one to reach the disk, so that a crash loses
    nothing. A database that lives for one CI job has nothing to lose.
    Measured 25/12/2026 on 1,279 tests: 218 s with the wait, 135 s without.
    The settings are the ones in postgresql.org/docs/current/non-durability.html.

    They apply to the whole server, so this runs only on a machine GitHub
    hosts and only against a server on it: never on a developer's computer,
    also when that computer is a self-hosted runner.
    """
    from sqlalchemy import text
    from sqlalchemy.engine import make_url

    url = make_url(base_url_str)
    if os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        return False
    if url.host not in ("localhost", "127.0.0.1"):
        return False

    engine = _maintenance_engine(url)
    try:
        with engine.connect() as conn:
            for setting in ("fsync", "synchronous_commit", "full_page_writes"):
                conn.execute(text(f"ALTER SYSTEM SET {setting} = off"))
            conn.execute(text("SELECT pg_reload_conf()"))
    finally:
        engine.dispose()
    return True


os.environ["DATABASE_URL"] = (
    _provision_worker_database(_BASE_DATABASE_URL, _XDIST_WORKER)
    if _XDIST_WORKER
    else _BASE_DATABASE_URL
)

# Make `backend/` importable as the package root.
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_BACKEND = os.path.join(ROOT, "backend")
# MEH-558: when running under mutmut, the mutated `app/auth.py` lives in
# `backend/mutants/app/auth.py` and mutmut inserts `backend/mutants/` at
# sys.path[0] before pytest collection. We need the real `backend/` on
# the path too (so `app.database`, `app.main`, etc. resolve), but it
# must come AFTER the mutmut entry — otherwise the unmutated auth.py
# wins and the trampoline never fires. Use append, not insert, when
# mutmut is active; otherwise keep the historical insert-at-0 behaviour.
if "MUTANT_UNDER_TEST" in os.environ:
    if _BACKEND not in sys.path:
        sys.path.append(_BACKEND)
else:
    sys.path.insert(0, _BACKEND)

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.auth import create_access_token, hash_password  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models.models import (  # noqa: E402
    Category,
    DeliveryArea,
    Producer,
    ProducerCategory,
    ProducerLocation,
    Product,
    User,
)
from app.utils.clock import ISRAEL_TZ, israel_now  # noqa: E402
from _fake_r2 import people_r2  # noqa: E402,F401  (fixture, MEH-4837)

# MEH-4715: fail any DB statement run on the event loop's thread (an
# `async def` route doing sync DB work). Bare import, like ci_shard below.
import _db_loop_guard  # noqa: E402

_db_loop_guard.install(engine)


@pytest.fixture(autouse=True)
def _no_db_on_event_loop():
    """Fail a test whose route ran SQL on the event loop, even when the route
    caught the guard's error in a broad except (MEH-4715)."""
    _db_loop_guard.take_violations()
    yield
    seen = _db_loop_guard.take_violations()
    if seen:
        pytest.fail(
            "Database statements ran on the event loop's thread: "
            + ", ".join(sorted(set(seen)))
            + " (tests/_db_loop_guard.py)"
        )


# MEH-4467: no test reaches a server outside this machine.
import _net_guard  # noqa: E402
from _net_guard import _no_outside_network  # noqa: E402, F401  # used by name: autouse

_net_guard.install()


def pytest_configure(config):
    # MEH-214: register the `fuzz` marker so `pytest -m fuzz` / `-m "not fuzz"`
    # work and unregistered-marker warnings stay clean. The schemathesis
    # property-based suite (tests/test_fuzz_schemathesis.py) carries it.
    config.addinivalue_line(
        "markers", "fuzz: schemathesis property-based API fuzz tests (slow)"
    )
    # MEH-1911: tests whose ASSERTION is about wall-clock time. Per-worker
    # database isolation makes the suite safe to parallelise, but it cannot
    # make a latency measurement meaningful on a machine where N-1 other
    # workers are saturating the CPU. These run in their own serial pass —
    # see docs/ci/meh-1911-pytest-parallel.patch.md.
    config.addinivalue_line(
        "markers",
        "serial: must not run under pytest-xdist — asserts on measured "
        "wall-clock timing, which parallel CPU contention invalidates",
    )


@pytest.hookimpl(trylast=True)
def pytest_collection_modifyitems(config, items):
    # Reading the test files must not start the app. Its jobs then run on their
    # own thread, and coverage, which empties sys.modules of what was imported
    # since it last looked, took away a test file another thread was importing:
    # «KeyError» while collecting (30/12/2026).
    if getattr(app.state, "followup_scheduler", None) and not os.environ.get("RUN_FUZZ"):
        raise pytest.UsageError(
            "a test file starts the app when it is only read: move its client into a fixture"
        )
    # MEH-2779: CI splits the suite across parallel jobs (PYTEST_SHARD=i/n).
    # Unset locally, so this is a no-op outside CI. See tests/ci_shard.py.
    # trylast: split what `-m`/`-k` left, so each shard's count is what it RUNS.
    # Bare import: pytest's default `prepend` import mode puts tests/ on
    # sys.path for this conftest (tests/ has no __init__.py).
    import ci_shard

    ci_shard.apply(config, items)


def pytest_sessionfinish(session, exitstatus):
    """MEH-1911: drop this xdist worker's database.

    Runs in each worker process (every worker has its own session), after
    all fixtures — including `_bootstrap_schema`'s drop_all — have torn
    down. No-op in a serial run and in the xdist controller, neither of
    which provisioned a database.

    The engine is disposed first: DROP DATABASE fails while a connection
    to it is open, and the pool holds some until told otherwise.
    """
    if not _XDIST_WORKER:
        return
    from app.database import engine as _engine

    _engine.dispose()
    _drop_worker_database(_BASE_DATABASE_URL, _XDIST_WORKER)


def _require_hebrew_letters(db_engine) -> None:
    """Stop at once on a database that does not know Hebrew letters (MEH-4467).

    With the «C» character type Postgres takes no Hebrew character for a
    letter, pg_trgm finds no part of a Hebrew word, and the spelling tests fail
    as if the code were wrong. CI's image and production read Hebrew."""
    with db_engine.connect() as conn:
        knows = conn.execute(text("SELECT 'ב' ~ '[[:alpha:]]'")).scalar_one()
    if not knows:
        pytest.exit(
            f"The test database \"{db_engine.url.database}\" does not know Hebrew "
            "letters (its character type is \"C\"), so search tests would fail for "
            "no fault of the code. Make it again: createdb --template=template0 "
            "--locale=C.UTF-8 <name>",
            returncode=4,
        )


@pytest.fixture(scope="session", autouse=True)
def _bootstrap_schema():
    """Build a clean schema once per test session."""
    # Here and not at import: a collect-only run may have no database at all.
    _skip_crash_safety(_BASE_DATABASE_URL)
    _require_hebrew_letters(engine)
    # Drop everything (including admin_settings/static_pages) and recreate.
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture(autouse=True)
def _reset_rate_limiter():
    """Reset slowapi in-memory counters before each test.

    SlowAPIMiddleware checks limits before Pydantic validation, so every
    request (including future 422s) burns from the quota. Without this
    reset, the 12 POST /contact tests exhaust the 5/hour limit by test 6.
    """
    from app.rate_limit import limiter

    limiter._storage.reset()
    yield


@pytest.fixture(autouse=True)
def _no_send_before_this_test():
    """MEH-4467: what email.py keeps about the thread's last send (the quota
    was used up) belongs to one test. Left over, the next test with a stand-in
    provider saw its email held for the quota instead of retried."""
    from app.services import email

    vars(email._last_send).clear()
    yield


@pytest.fixture(autouse=True)
def _count_from_long_ago(monkeypatch):
    """MEH-4467: views and clicks are counted from one real day on, and the
    tests seed rows at dates of their own. test_meh4467_count_start.py sets
    the day itself."""
    from datetime import date

    from app.services import count_start

    monkeypatch.setattr(count_start, "COUNT_SINCE", date(2020, 1, 1))


@pytest.fixture(autouse=True)
def _listing_cache_off():
    """MEH-3625: a kept GET /producers page would outlive the test's rows
    (_clean_tables truncates in raw SQL). A test of the cache turns it on."""
    from app.services import listing_cache

    listing_cache.set_enabled(False)
    yield
    listing_cache.set_enabled(False)


@pytest.fixture(autouse=True)
def _mcp_fields_documented(monkeypatch):
    """08/12 (MEH-2109): every field an MCP tool returns, in any test, has a
    line in services/mcp_output_docs.py (owner tools:
    mcp_output_docs_owner.py). An assistant read a field by its name
    alone (sells_on_site as "takes orders"); a new field without a
    description fails the test that first returns it."""
    from app.services import mcp_output_docs, mcp_sdk
    from app.services.mcp_protocol import MAX_RESULT_BYTES

    missing: list[str] = []
    real = mcp_sdk.call_tool

    def checked(server, ctx, name, arguments):
        result = real(server, ctx, name, arguments)
        if isinstance(result, dict) and not result.get("isError"):
            content = result.get("structuredContent")
            if content is not None:
                gaps = mcp_output_docs.undocumented(name, content)
                missing.extend(f"{name}: {path}" for path in gaps)
            # Topaz 19/12/2026: every answer stays under the size budget.
            size = len(result["content"][0]["text"].encode())
            if size > MAX_RESULT_BYTES:
                missing.append(f"{name}: answer is {size} bytes, over the budget")
        return result

    monkeypatch.setattr(mcp_sdk, "call_tool", checked)
    yield
    assert not missing, (
        "MCP fields with no description in services/mcp_output_docs.py "
        "or mcp_output_docs_owner.py, "
        "or answers over MAX_RESULT_BYTES (services/mcp_protocol.py): "
        + ", ".join(sorted(set(missing)))
    )


@pytest.fixture(autouse=True)
def _outbound_guard_as_production(monkeypatch, request):
    """MEH-3402: the suite runs with ENV=development, where the outbound guard
    redirects mail and drops WhatsApp/push/newsletter sends. Every existing
    test of a sender asserts the PRODUCTION behaviour, so the guard reads
    "production" here by default.

    Skipped for tests/test_meh3402_outbound_guard.py, which tests the guard
    itself in both environments and sets the environment per test.
    """
    if request.node.fspath.basename == "test_meh3402_outbound_guard.py":
        yield
        return
    from app.services import outbound_guard

    monkeypatch.setattr(outbound_guard, "is_production", lambda: True)
    yield


@pytest.fixture(autouse=True)
def _reminders_run_on_a_weekday(monkeypatch):
    """Notifications audit 10/12: the onboarding tips and the signup reminders
    send nothing on Shabbat or a festival (services/owner_email_prefs.py
    rest_day_today). Their tests assert what a weekday run sends, so the
    Israel date those jobs read is pinned to an ordinary Tuesday; without it
    they go red whenever CI runs on a Saturday. A test about the rest-day
    skip patches it again."""
    from datetime import date

    from app.services import owner_email_prefs

    monkeypatch.setattr(owner_email_prefs, "israel_today", lambda: date(2026, 12, 15))
    yield


@pytest.fixture
def noon_in_israel(monkeypatch):
    """Today's real date at 12:00, everywhere the app reads the Israel clock.

    MEH-4467: a test that says «today at 23:59 is still ahead» fails in the
    last minute of the day (a queue run that passed midnight, 31/12/2026).
    `israel_today` reads `clock.israel_now`, so the two always agree."""
    from app.utils import clock

    real = clock.israel_now
    noon = real().replace(hour=12, minute=0, second=0, microsecond=0)
    for name, module in list(sys.modules.items()):
        if name.startswith("app.") and getattr(module, "israel_now", None) is real:
            monkeypatch.setattr(module, "israel_now", lambda: noon)


@pytest.fixture(autouse=True)
def _mock_hibp_clean(monkeypatch, request):
    """MEH-306: stub HIBP to "no match" by default for tests that exercise
    validate_password through the API surface (test_api.py + test_auth.py).

    Skipped for tests/test_password_policy.py — that file unit-tests the
    service directly and manages its own HIBP patching per test (some
    intentionally exercise the real _check_hibp via httpx.AsyncClient
    mocks). A blanket _check_hibp stub here would shadow those surgical
    patches and break test_hibp_blocks_known_breach.
    """
    if request.node.fspath.basename == "test_password_policy.py":
        yield
        return
    from unittest.mock import AsyncMock

    from app.services import password_policy

    monkeypatch.setattr(password_policy, "_check_hibp", AsyncMock(return_value=False))
    yield


@pytest.fixture(autouse=True)
def _clean_tables():
    """Truncate all tables between tests for isolation."""
    with engine.connect() as conn:
        # Disable triggers, truncate, re-enable.
        tables = [t.name for t in reversed(Base.metadata.sorted_tables)]
        if tables:
            conn.execute(
                text(f"TRUNCATE TABLE {', '.join(tables)} RESTART IDENTITY CASCADE")
            )
            conn.commit()
    yield


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def client():
    return TestClient(app)


# ---------- factory helpers ----------


def make_user(
    db,
    *,
    email: str | None = None,
    name: str = "Test User",
    role: str = "consumer",
    # MEH-306: 12-char default so this string also flows through PasswordField
    # cleanly when a test re-uses it as a JSON payload. make_user itself only
    # hashes, so even short legacy passwords still work — but the schema-bound
    # tests need this longer default by default.
    password: str = "Zx7Yp9Mq2Lr4",
    is_blocked: bool = False,
    email_verified: bool = True,
) -> User:
    user = User(
        email=email or f"u{uuid.uuid4().hex[:8]}@test.com",
        name=name,
        password_hash=hash_password(password),
        role=role,
        is_blocked=is_blocked,
        email_verified=email_verified,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def verify_phone(user: User) -> User:
    """MEH-3302: WhatsApp alerts go only to a verified phone with consent.
    Stamps both, as a successful OTP confirm does. Caller commits."""
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc)
    user.phone_verified_at = now
    user.whatsapp_consent_at = now
    return user


def make_producer(
    db,
    *,
    name: str = "חוות הניסוי",
    city: str = "תל אביב",
    status: str = "approved",
    delivery_cities: list[str] | None = None,
    category: Category | None = None,
    images: list[str] | None = None,
    phone_verified: bool = False,
    by_arrangement: bool | None = None,
) -> Producer:
    producer = Producer(
        name=name,
        description="Test producer",
        city=city,
        lat=32.0853,
        lng=34.7818,
        status=status,
        # MEH-799: approve gate requires >=1 image; default stays imageless
        # so the gate's own tests exercise the 422 path explicitly.
        images=images or [],
        # MEH-2121: the approve gate also requires a verified WhatsApp number.
        # The default stays False — the COLUMN's default (models.py:340) — for
        # the same reason `images` stays empty: a factory that quietly satisfied
        # the gates would let a gate test pass without exercising anything, and
        # several suites (submission_gate, pending_nudge) depend on an
        # unverified row to produce the `phone_verified` missing-item at all.
        # Tests whose subject is "approval succeeds" opt in explicitly.
        phone_verified=phone_verified,
        # MEH-4467: the approve gate also asks how customers receive the goods.
        # A test that asks for a photo wants a page that can go live, so it
        # gets an answer; by_arrangement=False takes it away.
        by_arrangement=bool(images) if by_arrangement is None else by_arrangement,
        # MEH-1848: asking this factory for delivery areas means "a business
        # that delivers to these cities", so it must also declare that it
        # delivers. Without this the factory minted a self-contradictory row —
        # delivery_areas rows sitting on offers_delivery=False — which is the
        # exact state the delivery filters now (correctly) exclude. Five tests
        # across three modules were asserting that contradictory producer came
        # back from a delivery filter. Producers created WITHOUT delivery_cities
        # keep the column default (False), so no other fixture shifts.
        offers_delivery=bool(delivery_cities),
    )
    db.add(producer)
    db.flush()
    if category is not None:
        db.add(ProducerCategory(producer_id=producer.id, category_id=category.id))
    for dc in delivery_cities or []:
        db.add(
            DeliveryArea(
                producer_id=producer.id,
                city=dc,
                min_order=100,
                delivery_day="ראשון",
            )
        )
    db.commit()
    db.refresh(producer)
    return producer


def add_main_address(db, producer: Producer, *, commit: bool = True):
    """MEH-4561: the primary location a pickup slot with no point is picked up
    at, as registration writes it (producer_queries.create_primary_branch_location).
    make_producer leaves it out on purpose (map and location counts); a test
    whose business takes pickup orders without a pickup point adds it here."""
    from app.models.catalog import ProducerLocation

    loc = ProducerLocation(
        producer_id=producer.id,
        kind="branch",
        is_primary=True,
        city=producer.city,
        lat=producer.lat,
        lng=producer.lng,
        location_precision="approximate",
    )
    db.add(loc)
    if commit:
        db.commit()
    return loc


def make_category(
    db,
    name: str = "ירקות אורגניים",
    emoji: str = "🥬",
    requires_license: bool | None = None,
) -> Category:
    # MEH-3255 (D10 contract): the licence rule reads the column. A test that
    # names a seeded licensed category gets the seed's answer unless it says
    # otherwise, the same way seed_categories writes it.
    if requires_license is None:
        from app.constants import LICENSE_REQUIRED_CATEGORIES

        requires_license = name in LICENSE_REQUIRED_CATEGORIES
    cat = Category(name=name, emoji=emoji, requires_license=requires_license)
    db.add(cat)
    db.commit()
    db.refresh(cat)
    return cat


# MEH-2100 image placeholder — any non-empty images list satisfies the photo
# requirement, so the URL only has to be well-formed.
SUBMIT_READY_IMAGE = "https://res.cloudinary.com/demo/image/upload/x.jpg"


def make_submit_ready_producer(
    db, *, status: str = "draft", name: str = "חוות הניסוי"
) -> tuple[Producer, User]:
    """A producer satisfying every submission requirement, plus its owner.

    The baseline each submit-gate case degrades by exactly one field: image,
    product, category, location, receiving and phone_verified.

    MEH-1938 chunk 5a: "location" is a `producer_locations` ROW, not the
    lat/lng columns. The submit gate lost its fallback to those columns when
    the Contract phase removed it, so a baseline carrying only coordinates
    stopped being submit-ready — correctly, because no write path produces
    that shape any more (registration MEH-1939, admin MEH-2059, import
    MEH-2140, both seeds MEH-2056 all create the row). The columns stay set
    here because every one of those paths still writes them too; they are
    dropped in chunk 5b, not this one.

    Lives in conftest rather than in one test module because three suites now
    need it — the MEH-2100 state machine, MEH-2112's confirmation email, and
    MEH-2120's request-review gate. It began as a `_`-prefixed private helper
    imported across test files, which the CI reviewer correctly flagged on
    #3004 as fragile coupling; shared factories belong here with make_user /
    make_producer / make_category.
    """
    producer = Producer(
        name=name,
        description="Test producer",
        city="תל אביב",
        lat=32.0853,
        lng=34.7818,
        status=status,
        images=[SUBMIT_READY_IMAGE],
        phone_verified=True,
    )
    db.add(producer)
    db.flush()

    # The primary branch row registration creates — this is what satisfies the
    # location requirement now. Mirrors producer_queries.create_primary_branch_location.
    db.add(
        ProducerLocation(
            producer_id=producer.id,
            kind="branch",
            is_primary=True,
            city="תל אביב",
            lat=32.0853,
            lng=34.7818,
            location_precision="exact",
            # MEH-4467: an address alone does not say how customers buy.
            opening_hours="א׳-ה׳ 09:00-18:00",
        )
    )

    category = Category(name=f"קטגוריה {uuid.uuid4().hex[:6]}", emoji="🥬")
    db.add(category)
    db.flush()
    db.add(ProducerCategory(producer_id=producer.id, category_id=category.id))
    db.add(Product(producer_id=producer.id, name="מוצר ניסוי"))

    user = User(
        email=f"{uuid.uuid4().hex[:8]}@example.com",
        name="ספיר ניסוי",
        password_hash="$2b$12$placeholder",
        role="producer",
        producer_id=producer.id,
        is_producer=True,
        email_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(producer)
    db.refresh(user)
    return producer, user


def israel_days_ago(days: int, *, now: datetime | None = None) -> datetime:
    """A UTC timestamp exactly `days` ISRAEL calendar days before `now` (MEH-2380).

    `datetime.now(timezone.utc) - timedelta(days=N)` is N × 24 h, which is N
    Israel calendar days only while the UTC offset is the same at both ends.
    In the week after a DST switch, between 21:00 and 22:00 UTC, the two ends
    sit on different Israel weekdays, and any count the code takes in Israel
    days (`business_days_waiting`, an `israel_today()` window) is off by one —
    `test_admin_get_producer_returns_admin_shape` went red that way on 26/10
    at 21:16 UTC with no code change.

    Subtracting from an Asia/Jerusalem-aware datetime is wall-clock
    arithmetic — Python keeps the tzinfo and re-derives the offset for the new
    wall time — so both ends share a weekday whatever the offset did in
    between. Returned in UTC, the form the `DateTime(timezone=True)` columns
    store. `now` is injectable so the trap can be pinned in a unit test
    (tests/test_admin_queue_sla_aging.py).
    """
    base = (now if now is not None else israel_now()).astimezone(ISRAEL_TZ)
    return (base - timedelta(days=days)).astimezone(timezone.utc)


def own_cert_url(user: User) -> str:
    """A certificate photo in the user's own folder, as POST
    /upload/kashrut-cert returns it (services/image_ownership.py)."""
    from app.config import settings
    from app.services.image_ownership import owner_key

    cloud = settings.cloudinary_cloud_name or "demo"
    return (
        f"https://res.cloudinary.com/{cloud}/image/upload/v1/"
        f"mehamakor/kashrut/u/{owner_key(user.id)}/cert.jpg"
    )


def auth_header(user: User) -> dict:
    token = create_access_token(user.id)
    return {"Authorization": f"Bearer {token}"}


# ---------- valid payload fixtures (MEH-241) ----------
# Guard tests (401/403/409) must use these so schema changes don't silently
# invalidate security coverage.  Pattern: valid_*_payload() | {"field": bad}


def valid_review_payload() -> dict:
    """Passes ReviewCreateNested: stars (1-5), body (min 10 chars)."""
    return {"stars": 5, "body": "מוצר נהדר, ממליצה בחום!"}


def valid_user_register_payload() -> dict:
    """Passes UserRegister: email, name, password (all required).

    MEH-306: 12-char password to satisfy PasswordField. Same value as
    test_password_policy.SAFE_PASSWORD — vetted not in deny_list_10k
    and not in HIBP corpus at PR time.
    """
    return {
        "email": "valid@example.com",
        "name": "משתמשת בדיקה",
        "password": "Zx7Yp9Mq2Lr4",
        "terms_accepted": True,  # MEH-2080: mandatory on the consumer path too
    }


def valid_producer_register_payload() -> dict:
    """Passes ProducerRegister for a new (unauthenticated) registration.

    Producer.password is still a plain `str | None` field with the
    pre-MEH-306 8-char floor (PasswordField swap-in tracked separately —
    see PR description). The 12-char default is conservative against a
    future tightening.

    MEH-1153: ProducerRegister now enforces ≥1 category server-side, so this
    shared helper (relied on by guard tests — Regression rule 6) must carry a
    real category, not `[]`. It seeds a NON-license-required category via its
    own committed session so the row is visible to the endpoint under test —
    keeping the signature argument-free so no call site has to thread `db`.
    A unique name avoids the `Category.name` UNIQUE collision when a single
    test builds two payloads. `_clean_tables` (TRUNCATE … RESTART IDENTITY)
    cleans it up between tests.

    MEH-2015 chunk B: `city` is now required too (MEH-951's visual-only
    exception was revoked), so this helper carries one for the same reason
    it carries a category — every guard test built on it would otherwise 422
    on a field the test isn't exercising.
    """
    seed_session = SessionLocal()
    try:
        cat = make_category(seed_session, name=f"קטגוריית-בדיקה-{uuid.uuid4().hex[:8]}")
        cat_id = cat.id
    finally:
        seed_session.close()
    return {
        "email": "producer@example.com",
        "name": "יצרנית בדיקה",
        "password": "Zx7Yp9Mq2Lr4",
        "producer_name": "חוות הבדיקה",
        "city": "תל אביב",
        "category_ids": [cat_id],
        "primary_contact_method": "whatsapp",
        # MEH-759 (ADR-022 gate 2): binding declaration is mandatory for a
        # successful registration; the handler 422s when falsy.
        "declaration_accepted": True,
        # MEH-2080: the terms checkbox is mandatory on both producer paths; a
        # schema-valid payload must carry it (workflow.md regression rule 6).
        "terms_accepted": True,
    }


# Make helpers importable from tests
@pytest.fixture
def factories():
    return {
        "user": make_user,
        "producer": make_producer,
        "category": make_category,
        "auth_header": auth_header,
    }
