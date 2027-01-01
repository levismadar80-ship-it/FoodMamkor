"""Schemathesis property-based API fuzz suite — MEH-214.

Drives Hypothesis-generated requests through the FastAPI app's own
`openapi.json` (in-process ASGI — no network, no live server) and asserts
each response against the schema's default checks (no 5xx, status-code /
content-type / response-schema conformance). Two passes:

  * `test_fuzz_unauthenticated` — no credentials; **destructive admin
    DELETE endpoints are excluded** so a fuzzed call can never wipe
    real-looking rows. (The test DB is per-session-bootstrapped +
    truncated per test by conftest, so this is belt-and-suspenders.)
  * `test_fuzz_authenticated` — an admin JWT on every request. Admin
    DELETEs *are* fuzzed here, but only ever against random path-param
    ids (→ 404), against the isolated test DB.

Marked `@pytest.mark.fuzz` so it can be excluded locally
(`pytest -m "not fuzz"`); `max_examples` is env-tunable
(`FUZZ_MAX_EXAMPLES`, default 15) to keep the per-PR runtime bounded.

This suite is **a finder, not a fixer** (MEH-214): a failure here is a
FUZZ-NNN finding for morning triage, not a green-gate to silence — do NOT
weaken a check to make it pass.

Schemathesis is an opt-in dev dependency (see the PR body's Sapir-terminal
step). Until it lands in `uv.lock`, `importorskip` skips this whole module
so the default `pytest tests/` job stays green.
"""

import os

import pytest

schemathesis = pytest.importorskip("schemathesis")

# MEH-780: opt-in even once schemathesis lands in the env (MEH-214). The
# default `pytest tests/` job must NOT run this finder suite — it would red
# the required pytest gate for every PR (first run: 297 failures, mostly
# spec-completeness + the FUZZ-001..004 ledger in docs/audits/). Run it on
# demand / nightly with RUN_FUZZ=1. The importorskip above still skips when
# the dep is absent.
pytestmark = pytest.mark.skipif(
    not os.environ.get("RUN_FUZZ"),
    reason="MEH-780: opt-in property-based fuzz; run with RUN_FUZZ=1",
)
# The mark alone skips the tests and still reads the rest of this file, where
# `from_asgi` starts the app: its scheduler and database set-up ran in every
# ordinary run, beside the test files still being read (30/12/2026).
if not os.environ.get("RUN_FUZZ"):
    pytest.skip("MEH-780: RUN_FUZZ is not set", allow_module_level=True)

import httpx  # noqa: E402
from hypothesis import HealthCheck, settings  # noqa: E402

import app.routers.auth as auth_router  # noqa: E402
import app.routers.auth_register_producer as reg_router  # MEH-3293
from app import startup  # noqa: E402
from app.config import settings as app_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.rate_limit import limiter  # noqa: E402
from app.services import outside_fetch  # noqa: E402
from tests.conftest import auth_header, make_user  # noqa: E402

# Keep per-PR runtime controllable; override via FUZZ_MAX_EXAMPLES in CI.
FUZZ_MAX_EXAMPLES = int(os.environ.get("FUZZ_MAX_EXAMPLES", "15"))


def _no_crash(ctx, response, case):
    """Fail on a 500 only. A 502 or 503 here is a route saying that an outside
    service or a feature is off in the test environment, not a crash. An
    exception that escapes the app reaches the test by itself."""
    if response.status_code == 500:
        raise AssertionError(f"500 on {case.method} {case.formatted_path}")


# The weekly run (scripts/ops/api_fuzz.sh, FUZZ_CRASHES_ONLY=1) asks one
# question: does any generated request crash the server? The default checks
# mostly report statuses that openapi.json does not list (475 of 511 findings
# on 25/12/2026), so a crash would drown in them. Without the variable every
# check still runs.
_CHECKS = {"checks": [_no_crash]} if os.environ.get("FUZZ_CRASHES_ONLY") else {}

# Build the schema once from the live app object (in-process ASGI).
schema = schemathesis.openapi.from_asgi("/openapi.json", app)

# Unauthenticated pass drops destructive admin DELETEs (AND-combined filter:
# method == DELETE AND path starts with /admin).
unauth_schema = schema.exclude(method="DELETE", path_regex="^/admin")

_fuzz_settings = settings(
    max_examples=FUZZ_MAX_EXAMPLES,
    deadline=None,
    # Under CI Hypothesis repeats the same examples every run. The weekly run
    # passes its own seed instead (api_fuzz.sh), so each week tries new ones.
    derandomize=False,
    # Function-scoped DB/admin fixtures are intentionally reused across
    # generated examples (table setup, not per-example state); and the ASGI
    # round-trip can be slow under coverage instrumentation.
    suppress_health_check=[
        HealthCheck.function_scoped_fixture,
        HealthCheck.too_slow,
    ],
)


def _no_network():
    return httpx.Client(
        transport=httpx.MockTransport(lambda _request: httpx.Response(404))
    )


@pytest.fixture(autouse=True)
def seeded_before_the_requests(monkeypatch, _clean_tables):
    """The example data, written before the requests and not beside them.

    Each request starts the app, whose startup seeds the database in a thread.
    That thread deadlocked with the next test's TRUNCATE (60 of 1,128 tests on
    25/12/2026), which looks like a failure of a route."""
    startup._run_db_init_sync()
    monkeypatch.setattr(startup, "_run_db_init_sync", lambda: None)
    # One test sends many requests: past the route's limit they would all get a
    # 429, which is no crash, and the route's own code would never run.
    monkeypatch.setattr(limiter, "enabled", False)
    # This client ignores the closed proxy of api_fuzz.sh on purpose, and a
    # generated address must not be fetched.
    monkeypatch.setattr(outside_fetch, "_default_client", _no_network)


@pytest.fixture
def admin_headers(db):
    """A committed admin user's `Bearer` header — the app's request session
    sees it because conftest binds every session to the same test DB."""
    user = make_user(db, role="admin", email="fuzz-admin@example.com")
    return auth_header(user)


@pytest.fixture
def oauth_configured(monkeypatch):
    """MEH-786: make the fuzz env exercise the real 401 path, not the MEH-253
    unconfigured-503 branch (see tests/test_oauth_verify_4xx.py for the why)."""
    # client_ids set -> skip the "provider not configured" 503 guard;
    # verifiers stubbed to None -> handler's own 401, no live Google/Apple call.
    monkeypatch.setattr(app_settings, "google_client_id", "fuzz-google-client-id")
    monkeypatch.setattr(app_settings, "apple_client_id", "fuzz-apple-client-id")
    monkeypatch.setattr(auth_router, "_verify_google_token", lambda _id_token: None)
    monkeypatch.setattr(reg_router, "_verify_google_token", lambda _id_token: None)
    monkeypatch.setattr(auth_router, "_verify_apple_token", lambda _id_token: None)
    monkeypatch.setattr(reg_router, "_verify_apple_token", lambda _id_token: None)


@pytest.mark.fuzz
@unauth_schema.parametrize()
@_fuzz_settings
def test_fuzz_unauthenticated(case, db, oauth_configured):
    # no-assert: call_and_validate raises on any failed schemathesis check.
    case.call_and_validate(**_CHECKS)


@pytest.mark.fuzz
@schema.parametrize()
@_fuzz_settings
def test_fuzz_authenticated(case, db, admin_headers, oauth_configured):
    # no-assert: call_and_validate raises on any failed schemathesis check.
    case.call_and_validate(headers=admin_headers, **_CHECKS)
