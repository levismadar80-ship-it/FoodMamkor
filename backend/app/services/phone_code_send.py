# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   phone_code_send
Purpose:  Sends a phone code by WhatsApp, and says when a test number gets a fixed one instead.
Does NOT: hold a route; routers/producer_me.py does.
Related:  backend/app/routers/producer_me.py.
History:  Moved out of routers/producer_me.py, unchanged, because other files use it too (MEH-4467).
"""

from app.api_errors import api_error_detail
from app.config import settings
from app.database import engine
from app.services.whatsapp import is_configured as whatsapp_is_configured
from app.services.whatsapp import send_template
from app.services.whatsapp_template_bodies import META_BODIES_BY_LANGUAGE
from app.services.whatsapp_templates import OtpCodeV1
from fastapi import HTTPException

OTP_NOT_SENT = api_error_detail(
    "phone_code_not_sent",
    "לא הצלחנו לשלוח את הקוד בוואטסאפ כרגע. נסו שוב בעוד כמה דקות.",
)


# Wrong guesses one phone code survives (same as the user and buyer codes).
OTP_MAX_ATTEMPTS = 5


def _send_whatsapp_otp(
    phone: str, code: str, test_cause: bool = False, language: str | None = None
) -> bool:
    """Send a 6-digit OTP via WhatsApp Cloud API (MEH-508, MEH-754).

    MEH-2122 B: a failed send where WhatsApp IS configured raises 503 — it
    used to answer «קוד נשלח» and the owner waited for nothing. Unconfigured
    (dev / CI) and test rows still return False quietly. The caller
    (issue_claim_code) removes the code that was not sent.

    MEH-754: switched from `send_text` (free-form) to the Meta
    AUTHENTICATION template `producer_otp_v1`. Free-form text is only
    delivered inside Meta's 24h customer-service window, so a brand-new
    producer who never messaged the business number never received the
    code. Templates are delivered unconditionally. send_template owns
    config / HTTP fail-open internally.

    MEH-2952: `test_cause` — a test business (or test owner) gets no
    WhatsApp. Independent of MEH-2231's OTP_TEST_* numbers, which are
    untouched: those decide the CODE, this decides whether anything is sent.
    """
    hebrew = OtpCodeV1(code=code)
    # MEH-4467: `language` is the page's. If Meta refuses that text, the Hebrew
    # one goes with the same code: without a code there is no order.
    texts = [hebrew]
    if hebrew.name in META_BODIES_BY_LANGUAGE.get(language or "", {}):
        texts.insert(0, hebrew.in_language(str(language)))
    sent = any(send_template(phone, text, test_cause=test_cause) for text in texts)
    if not sent and not test_cause and whatsapp_is_configured():
        raise HTTPException(status_code=503, detail=OTP_NOT_SENT)
    return sent


_LOCAL_DB_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})


def _otp_test_mode_allowed(db_host: str, railway_env: str, app_env: str) -> bool:
    """MEH-2231 — may this environment honour the OTP test numbers at all?

    # REUSES: backend/scripts/seed_demo_producers.py:646 — prod-refusal shape
    Same three-way shape as `_assert_not_production`: a local DB host is
    always allowed (dev / CI / tests); a remote host only when
    RAILWAY_ENVIRONMENT == "staging"; anything else is refused. On top of
    that shape, `ENV=production` refuses FIRST and unconditionally — the seed
    script has no such flag to read, this app does (config.py `env`), and a
    production service pointed at a local-looking host by mistake must still
    never hand out a fixed code. Pure function so the refusal is testable
    without faking an engine.

    TCP hosts only, by design: a Unix-socket DB URL has `engine.url.host` of
    None, the caller passes "", and the feature stays OFF — dark, with no
    log line. That is the safe direction for a test-only bypass (the
    reviewer on PR #3393 asked for a third escape hatch; declined — every
    added way to say "allowed" is a way to say it by mistake). Local
    Postgres over TCP, as tests/conftest.py and CI use, is unaffected.
    """
    if app_env.strip().lower() == "production":
        return False
    host = db_host.strip().lower()
    if not host:
        # No host (Unix-socket URL) → OFF, as the docstring promises. Without
        # this line "" fell through to the Railway check and a staging
        # service on a socket would have been allowed (reviewer, PR #3393).
        return False
    if host in _LOCAL_DB_HOSTS:
        return True
    return railway_env.strip().lower() == "staging"


def _otp_test_code_for(phone: str) -> str | None:
    """MEH-2231 — the fixed code for a TEST phone number, or None.

    None means "take the normal path": the number is not on the allow-list,
    the config is empty or malformed (a code that is not exactly 6 digits
    turns the whole feature off rather than half-on), or the environment
    refuses. The caller treats None as byte-identical to today's behaviour.
    # DO NOT widen the phone match (prefix, normalisation, wildcard) — an
    #        exact string on `producer.phone` is the only shape that cannot
    #        accidentally cover a real customer's number.
    """
    numbers = {n.strip() for n in settings.otp_test_numbers.split(",") if n.strip()}
    code = settings.otp_test_code.strip()
    if not numbers or len(code) != 6 or not code.isdigit():
        return None
    if phone not in numbers:
        return None
    if not _otp_test_mode_allowed(
        engine.url.host or "",
        settings.railway_environment,
        settings.env,
    ):
        return None
    return code
