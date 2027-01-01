"""Email delivery via Resend HTTP API.

Resend uses HTTPS (port 443) — works on Railway without any egress
firewall exceptions. The previous smtplib path failed silently on Railway
because ports 25/465/587 are blocked (Network is unreachable, errno 101).

Fail-open contract (UNCHANGED by MEH-1613 — returns None on every path,
never raises, and no caller inspects the result):
  - If RESEND_API_KEY is not configured → no send.
  - If Resend raises → no exception propagates.
  - Empty `to` address → no send.

MEH-1613: fail-open is not the same as invisible. Every path above was
silent or near-silent — the key-missing case logged at DEBUG and the
Resend failure at WARNING, so an expired key meant zero emails, zero
alerts, and users waiting for verification links that never arrived.
Each swallow point now reports to Sentry and logs at ERROR.

What did NOT change: the signature, the return type, and all 20 call
sites (16 direct + 4 via experience_notifications._send_email). None of
them inspected the return value before this change and none does now —
verified by AST walk, not grep. Making a caller REACT to a failure is a
separate product decision (MEH-1613 §7), deliberately not taken here.

MEH-3587: a send with no `html` is no longer text-only. _deliver builds the
branded HTML part from the text (services/email_layout.py); the text part
goes out unchanged. A caller that passes its own html keeps it.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from html import escape
from typing import Any, Literal

from sqlalchemy.orm import Session

from app.config import settings
from app.market import MARKET
from app.sentry import capture_background_exception
from app.services.email_branding import MUTED, PAGE_BG
from app.services.email_layout import text_to_html
from app.services.email_log import record_send
from app.services.outbound_guard import (
    REDIRECT_BODY_PREFIX,
    route_email,
    scheduled_send_blocked,
)
from app.services.hour_ranges import text_ranges_ltr  # MEH-4467
from app.services.latin_prefix import hyphen_before_latin
from app.services.resend_client import configure_resend
from app.utils.pii import mask_email_for_log

logger = logging.getLogger(__name__)

# MEH-1613: Sentry task tag for every event this module reports, so email
# delivery failures are one filterable stream (`background_task:email_send`).
_SENTRY_TASK = "email_send"

# MEH-3839: every email carries a `kind` tag that Resend echoes back on its
# delivery events (app/routers/resend_webhook.py), so bounces and clicks can be
# counted per kind of email. Resend accepts ASCII letters, digits, `_` and `-`;
# anything else would make the send fail, so it goes out as "other" instead.
DEFAULT_KIND = "other"
KIND_RE = re.compile(r"^[a-z0-9_-]{1,40}$")

# MEH-2113: the address the site promises publicly: the contact page renders it
# (frontend/messages/he.json "item_email") and the dashboard's support window
# offers it. Its test reads he.json, so the two cannot drift. Not an env var:
# it is already hardcoded on the surfaces it mirrors (regression rule 8).
SUPPORT_REPLY_TO = f"contact@{MARKET.site_domain}"


# Resend's error names when the plan's emails for the day or month are used up
# (resend.com/docs/api-reference/errors). Free plan: 100 a day.
_QUOTA_ERRORS = frozenset({"daily_quota_exceeded", "monthly_quota_exceeded"})
# Per thread: a queue asks about the send it has just made itself.
_last_send = threading.local()

# A queue row's own name for its email, set while that row is sent (see
# idempotent_send). Resend keeps an Idempotency-Key for 24 hours and answers
# a second send with the same key and the same payload with the first email,
# so a retry after a timeout that Resend in fact delivered sends nothing new.
_send_key: ContextVar[str | None] = ContextVar("email_send_key", default=None)


@contextmanager
def idempotent_send(key: str) -> Iterator[None]:
    """Every email sent inside the block carries an Idempotency-Key made of
    `key` and the payload's own hash. Whoever sends again after a failure
    within a day (the three queues, the cart reminder) wraps the
    send in it: one that timed out on our side may have left. The
    hash keeps a changed email (an order that moved since the first try)
    from being refused as a reused key: a different payload is a new key."""
    token = _send_key.set(key)
    try:
        yield
    finally:
        _send_key.reset(token)


def _idempotency_key(base: str, params: dict[str, Any]) -> str:
    """`base` + 16 hex of the payload's hash, within Resend's 256 characters."""
    payload = json.dumps(params, sort_keys=True, ensure_ascii=False, default=str)
    digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]
    return f"{base[:200]}/{digest}"


def _call_resend(resend: Any, params: dict[str, Any]) -> Any:
    """The one call that sends, with the key when a queue set one."""
    base = _send_key.get()
    if not base:
        return resend.Emails.send(params)
    return resend.Emails.send(
        params, {"idempotency_key": _idempotency_key(base, params)}
    )


def quota_was_reached() -> bool:
    """Was this thread's last send refused because the plan's quota is used up?

    A queue asks after a "failed": the quota comes back hours later, so
    retries minutes apart would all be spent before it does."""
    return bool(getattr(_last_send, "quota_reached", False))


def _resend_id(response: Any) -> str | None:
    return response.get("id") if isinstance(response, dict) else None


def last_email_id() -> str | None:
    """Resend's id for this thread's last email, or None when it did not leave.
    email_events names an email by it, so a sender that has to know later
    whether its email arrived keeps it (services/billing_mail.py)."""
    return getattr(_last_send, "email_id", None)


def _is_passing(exc: BaseException) -> bool:
    """A failure that a second try minutes later may get past: too many sends
    at once (429), Resend down (5xx), the network. A refused address or key
    (any other 4xx) fails the same way again."""
    code = str(getattr(exc, "code", "") or "")
    return code == "429" or not code.startswith("4")


def _kind_tag(kind: str | None) -> list[dict[str, str]]:
    value = kind if kind and KIND_RE.fullmatch(kind) else DEFAULT_KIND
    return [{"name": "kind", "value": value}]


# MEH-1613: the missing-key condition is STATIC config, not a per-send event —
# it is either configured for the whole process or it is not. Reporting it on
# every send would emit one Sentry event per email and drown the signal in the
# exact outage it exists to surface. This latch reports it ONCE per process;
# the ERROR log below still fires every time, so nothing becomes invisible.
_missing_key_reported = False


_mask = mask_email_for_log


_RESERVED_DOMAINS = frozenset({"example.com", "example.net", "example.org"})
_RESERVED_TLDS = frozenset({"example", "test", "invalid", "localhost"})


def _is_reserved_domain(to: str) -> bool:
    """True for an address on a domain reserved for testing (RFC 2606 / 6761).

    Subdomains count (`a@mail.example.com`). Case-insensitive; a trailing dot
    is ignored.
    """
    domain = to.rpartition("@")[2].strip().rstrip(".").lower()
    if not domain:
        return False
    if domain.rsplit(".", 1)[-1] in _RESERVED_TLDS:
        return True
    return any(domain == d or domain.endswith("." + d) for d in _RESERVED_DOMAINS)


class _EmailNotSent(RuntimeError):
    """Sentry payload for a non-exception swallow point. NEVER RAISED.

    `capture_background_exception` (sentry.py:73) takes a BaseException, and
    two of the three swallow points here are config states rather than
    exceptions. Constructing one gives those states a typed, filterable
    Sentry event without inventing a second reporting mechanism.

    DO NOT raise this — send_email is fail-open and every caller relies on
    that. It is constructed and handed to the reporter, never propagated.
    """


def _report(exc: BaseException, *, to: str | None, subject: str, stage: str) -> None:
    """Report a swallowed send failure. Must never raise.

    Sentry capture goes BEFORE the log line: sentry.py:91-93 documents that
    a capture FOLLOWING a logging call can be dropped by event deduplication
    (getsentry/sentry-python#1468).

    `capture_background_exception` is already fail-open and non-raising by
    construction (sentry.py:100-103 swallows an absent SDK, :121-122 swallows
    everything else). The extra try/except here is not redundant defence of
    that helper — it also covers the logging call and this function's own
    string formatting. A reporting path that raised would convert a silent
    failure into a loud outage, which is strictly worse than the bug.
    """
    try:
        # MEH-2114: THIS call is the report that carries the stack trace
        # (Sentry group MEHAMAKOR-BACKEND-N, 670 events, culprit /auth/register).
        capture_background_exception(exc, task=_SENTRY_TASK)
        # MEH-2114 — DO NOT remove this log line to fix the double-report.
        # sentry-sdk's default LoggingIntegration captures stdlib `logging`
        # records at ERROR as events, so this line was ALSO reaching Sentry as a
        # second, stack-trace-less copy of the same failure (group
        # MEHAMAKOR-BACKEND-M, 670 events — an exact twin of the count above).
        # The twin is now dropped in `sentry.py:_drop_reason` ("duplicate-log-twin"),
        # which keeps the trace-bearing report and removes the copy. It requires
        # ALL THREE of: logger name `app.services.email`, no exception payload on
        # the event, AND a message starting with "[EMAIL] NOT SENT". That third
        # condition is deliberate — see `_DUPLICATE_LOG_PREFIXES` — so a future
        # `logger.error` here with a different message is NOT suppressed. If you
        # add one that duplicates an explicit capture, give it this prefix or
        # extend that mapping; otherwise it reports to Sentry on its own.
        # The line below is untouched on purpose: it is the ONLY record of the
        # failure in Railway stdout, and MEH-1613 exists because this module used
        # to be silent there.
        logger.error(
            "[EMAIL] NOT SENT (%s) to %s — subject=%r — %s: %s",
            stage,
            _mask(to),
            subject[:80],
            type(exc).__name__,
            exc,
        )
    except Exception as broken:  # noqa: BLE001 — reporting must never break the caller
        # Not the "[EMAIL] NOT SENT" prefix: sentry.py drops that one as a twin.
        logger.warning(
            "[EMAIL] the report of a failed send broke: %s", type(broken).__name__
        )


def _route_outside_production(
    to: str, subject: str, reply_to: str | None, body: str, html: str | None
) -> tuple[str, str, str | None, str, str | None] | None:
    """MEH-3402: decided by the environment, not by `is_test` on a row. A staff
    address (or its +alias) goes through; any other recipient is redirected to
    ADMIN_EMAIL, the masked recipient in the subject and the full one in the
    body. Production unchanged.
    None = not sent (outside production with no ADMIN_EMAIL, or the guard
    itself failed — fail CLOSED, and never raise: send_email is fail-open)."""
    try:
        route = route_email(to, subject, reply_to)
    except Exception as exc:  # noqa: BLE001 — never raise out of send_email
        _report(exc, to=to, subject=subject, stage="outbound-guard")
        return None
    if not route.redirected:
        return to, subject, reply_to, body, html
    if not route.to:
        logger.warning(
            "[EMAIL] NOT SENT outside production: %s is not a staff address "
            "and ADMIN_EMAIL is unset (subject=%r)",
            _mask(to),
            subject[:80],
        )
        return None
    logger.info("[EMAIL] Redirected outside production: %s → ADMIN_EMAIL", _mask(to))
    # The full original recipient goes in the BODY only (never logged).
    note = REDIRECT_BODY_PREFIX.format(to=route.original_to)
    if html:
        # Small and muted, so the test banner does not crowd the email itself
        # (email-structure doc 13/12). Production never shows it.
        html = (
            '<p dir="rtl" style="margin:0;padding:6px 12px;font-size:12px;'
            f'color:{MUTED};background:{PAGE_BG};font-family:Arial,sans-serif;">'
            f"{escape(note.strip())}</p>{html}"
        )
    return route.to, route.subject, route.reply_to, note + body, html


def _branded_html(to: str, subject: str, body: str) -> str | None:
    """text_to_html, fail-open: a converter bug must never cost the email."""
    try:
        return text_to_html(subject, body)
    except Exception as exc:  # noqa: BLE001 — send_email never raises
        _report(exc, to=to, subject=subject, stage="text-to-html")
        return None


def _skipped_in_scheduled_job(to: str, subject: str) -> bool:
    """MEH-4146: outside production a scheduled job sends nothing, staff
    addresses included. Checked before _deliver: a cron digest on staging is
    never an error to report, whatever the recipient or key."""
    job = scheduled_send_blocked()
    if job:
        logger.info(
            "[EMAIL] NOT SENT outside production: scheduled job %s (to=%s, subject=%r)",
            job,
            _mask(to),
            subject[:80],
        )
    return job is not None


_owed_in: ContextVar[Session | None] = ContextVar("email_owed_in", default=None)


@contextmanager
def emails_owed_in(db: Session) -> Iterator[None]:
    """MEH-4467: inside, `send_email` writes a row of the queue in the caller's
    transaction instead of sending. A job that stamps a person as told keeps
    the stamp and the email together: both are saved or neither, so a restart
    between them cannot leave her stamped and not told."""
    token = _owed_in.set(db)
    try:
        yield
    finally:
        _owed_in.reset(token)


def send_email(  # noqa: PLR0913 — +test_cause, the MEH-2952 send-layer switch
    to: str,
    subject: str,
    body: str,
    html: str | None = None,
    reply_to: str | None = None,
    test_cause: bool = False,
    headers: dict[str, str] | None = None,
    kind: str | None = None,
    about: str | None = None,
) -> None:
    """Send a plain-text + HTML email via Resend. Always fail-open.

    MEH-4467: a passing failure (Resend down, too many at once, the day's
    quota) hands the email to the queue, which tries again
    (email_quota_wait.keep_for_later says which kinds).

    MEH-3587: `html` defaults to the branded frame built from `body`.

    MEH-2112, MEH-4467: an answer to any email reaches SUPPORT_REPLY_TO
    unless `reply_to` names someone else (the visitor who wrote to us). The
    sender is a `noreply@` address, and until 24/12/2026 each email had to ask
    for a reply address itself: one did, while about ten others said «אפשר
    להשיב למייל הזה» and their answers went nowhere.

    MEH-2952: `test_cause=True` means the send was caused by a test business
    or a test user (`producers.is_test` / `users.is_test`). Nothing is sent —
    staging and production alike — and one INFO line records
    the drop. Checked FIRST, before the recipient/key checks and before any
    API call. Defaults to False so every caller that does not pass it is
    unchanged.

    MEH-3212: `headers` adds extra MIME headers (List-Unsubscribe). Omitted
    from the payload when unset.

    MEH-3839: `kind` names the email ("order_new", "weekly_summary") and is
    sent as a Resend tag; omitted or invalid → "other".

    MEH-4467: `about` names what the email is about («registration:<id>»), so
    one that waits in the queue is checked again before it goes out.

    MEH-3402 is a SEPARATE, environment-level layer: outside production a
    recipient that is not a staff address is redirected to ADMIN_EMAIL
    (services/outbound_guard.py), whatever `test_cause` says.

    MEH-4146: outside production, a send made inside a scheduled job
    (outbound_guard.scheduled_job) is dropped, staff addresses included.
    """
    if test_cause:
        logger.info(
            "[EMAIL] skipped: caused by a test row (to=%s, subject=%r)",
            _mask(to),
            subject[:80],
        )
        return
    if _skipped_in_scheduled_job(to, subject):
        return
    owed_in = _owed_in.get()
    if owed_in is not None:
        # Lazy: email_outbox imports this module.
        from app.services.email_outbox import enqueue_email

        enqueue_email(
            owed_in,
            kind or DEFAULT_KIND,
            to,
            subject,
            body,
            html,
            reply_to,
            about=about,
        )
        return

    outcome = _deliver(to, subject, body, html, reply_to, headers, kind)
    if outcome == "failed" and getattr(_last_send, "passing", False):
        # MEH-4467: one failed try used to be the end of it.
        # Lazy: email_quota_wait imports this module.
        from app.services.email_quota_wait import keep_for_later

        keep_for_later(kind, to, subject, body, html, reply_to, about)


def send_email_result(  # noqa: PLR0913 — the same arguments as send_email
    to: str,
    subject: str,
    body: str,
    html: str | None = None,
    reply_to: str | None = None,
    test_cause: bool = False,
    kind: str | None = None,
    headers: dict[str, str] | None = None,
    sender: str | None = None,
) -> str:
    """MEH-3296: `send_email`, answering what happened, for a caller that
    retries (the order outbox): "sent", "failed" (worth another try),
    "skipped_test", "unconfigured", "no_address" or "skipped" (a reserved
    test domain). Same fail-open contract: it never raises.

    MEH-4210: `headers` as in send_email (the holiday campaign's
    List-Unsubscribe), so a bulk sender can count what really left.

    Refs MEH-4467: `sender` replaces the "from" address for this one email
    (bulk mail has its own domain); unset → `settings.email_from_address`."""
    if test_cause:
        logger.info(
            "[EMAIL] skipped: caused by a test row (to=%s, subject=%r)",
            _mask(to),
            subject[:80],
        )
        return "skipped_test"
    if _skipped_in_scheduled_job(to, subject):
        return "skipped"
    return _deliver(
        to, subject, body, html, reply_to, headers, kind=kind, sender=sender
    )


def _deliver(  # noqa: PLR0913 — +headers (MEH-3212)
    to: str,
    subject: str,
    body: str,
    html: str | None,
    reply_to: str | None,
    headers: dict[str, str] | None = None,
    kind: str | None = None,
    sender: str | None = None,
) -> str:
    _last_send.quota_reached = _last_send.passing = False
    _last_send.email_id = None
    # MEH-4443: text a business or customer typed (a business name, a
    # customer's name, an event title) reaches ~20 subjects, and only some
    # callers flattened it. One place for all: a line break or tab in a
    # subject becomes one space, as Django refuses multi-line headers.
    subject = hyphen_before_latin(" ".join(subject.split()))
    # MEH-1613 swallow point 1/3 — empty recipient. Was a bare `return` with
    # ZERO logging: a caller passing an unset settings.admin_email produced no
    # trace anywhere. Almost always a config or caller bug, so it is reported
    # every time (it is rare by nature — no flood risk).
    if not to:
        _report(
            _EmailNotSent("empty recipient address"),
            to=to,
            subject=subject,
            stage="empty-recipient",
        )
        return "no_address"

    # MEH-1613 swallow point 2/3 — no API key. THE headline outage: this was
    # logger.debug, invisible at the INFO default, so an unset/rotated key
    # meant every email silently vanished. ERROR every time; Sentry once per
    # process (see _missing_key_reported).
    if not settings.resend_api_key:
        global _missing_key_reported
        if not _missing_key_reported:
            _missing_key_reported = True
            _report(
                _EmailNotSent("RESEND_API_KEY not configured"),
                to=to,
                subject=subject,
                stage="no-api-key",
            )
        else:
            logger.error(
                "[EMAIL] NOT SENT (no-api-key) to %s — subject=%r "
                "(Sentry already notified once this process)",
                _mask(to),
                subject[:80],
            )
        return "unconfigured"

    # MEH-2550: a reserved test domain (RFC 2606 / 6761) can never receive
    # mail, and Resend rejects it with a ValidationError that swallow point 3
    # below reported to Sentry on every E2E signup — 1,955 events that buried
    # real delivery failures. Skipped before the API call, logged at INFO.
    if _is_reserved_domain(to):
        logger.info("[EMAIL] Skipped reserved test domain %s", _mask(to))
        return "skipped"

    # MEH-3587: every email goes out in the one branded frame. A caller that
    # wrote only text gets it built from the text (links become buttons);
    # the text part keeps its words. DO NOT make this opt-in per
    # caller — 49 of 73 call sites were text-only when this landed.
    html = html or _branded_html(to, subject, body)
    # MEH-4467: «10:00–11:00» in reading order, «ב-Hill Bakery» with its hyphen
    body = text_ranges_ltr(hyphen_before_latin(body))

    # MEH-3402: outside production a real person never receives mail.
    # DO NOT move this below the Resend call or make it opt-in per caller.
    routed = _route_outside_production(
        to, subject, reply_to or SUPPORT_REPLY_TO, body, html
    )
    if routed is None:
        return "skipped"
    # MEH-3404: the log names whom the email was for, not the redirect target.
    meant_for = to
    sent_outcome: Literal["sent", "redirected"] = (
        "sent" if routed[0] == to else "redirected"
    )
    to, subject, reply_to, body, html = routed
    tags = _kind_tag(kind)
    try:
        # MEH-2886 chunk 4: key + 10 s HTTP timeout (the SDK default is 30 s).
        resend = configure_resend(settings.resend_api_key)
        params: dict[str, Any] = {
            "from": sender or settings.email_from_address,
            "to": to,
            "subject": subject,
            "text": body,
            "tags": tags,
        }
        # Empty only outside production, where the guard above dropped it.
        if reply_to:
            params["reply_to"] = reply_to
        if html:
            params["html"] = html
            # MEH-331 attempt #2: ask Resend's MTA to use base64 (not the
            # default quoted-printable) for the HTML part. QP wraps lines
            # at 76 chars by inserting "=\r\n", which truncates URLs in
            # href values mid-token. PR #347 (HTML <a href> body) didn't
            # fix it — QP encoding happens AFTER our HTML construction,
            # at the MTA layer. Untested whether Resend honors a
            # top-level CTE header for the HTML part; if not, fall back
            # to a short-code redirect (Option 1).
            params["headers"] = {"Content-Transfer-Encoding": "base64"}
        # MEH-3212: caller headers merge on top; absent → payload unchanged.
        if headers:
            params["headers"] = {**params.get("headers", {}), **headers}
        response = _call_resend(resend, params)
        # MEH-1613: was `to.split("@")[0] + "***"` — that masks the DOMAIN and
        # prints the local part, the wrong half. _mask does the inverse.
        logger.info("[EMAIL] Sent to %s", _mask(to))
    except Exception as e:  # noqa: BLE001 — fail-open by design
        # MEH-1613 swallow point 3/3 — the real delivery failure (expired key,
        # Resend 5xx, network). Was logger.warning WITH THE FULL ADDRESS and no
        # Sentry event. Reported every time: it fires only on actual failures,
        # so there is no flood to latch against.
        _last_send.quota_reached = getattr(e, "error_type", None) in _QUOTA_ERRORS
        _last_send.passing = _is_passing(e)
        _report(e, to=to, subject=subject, stage="send-failed")
        record_send(meant_for, tags[0]["value"], "failed", error=type(e).__name__)
        return "failed"
    # Outside the try: the email has left, so nothing here may read as a failure.
    _last_send.email_id = _resend_id(response)
    record_send(meant_for, tags[0]["value"], sent_outcome, response=response)
    return "sent"
