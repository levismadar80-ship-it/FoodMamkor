"""
Module:   approved_edit_moderation
Purpose:  MEH-3261 — once a business is approved its public text and photos go
          live with no review. This adds the two missing signals: an AI check on
          changed text (a REJECTED verdict refuses the save with a 422) and an
          admin ping («עסק מאושר עדכן תוכן») — only when the AI FLAGGED the
          text (MEH-3995: one email per save flooded the inbox; a routine
          edit needs no action, and a fail-open is already a Sentry event).
Touches:  Anthropic (fast-tier Haiku, one call per save that changed text),
          WhatsApp + Resend (admin ping, BackgroundTask). No DB writes, no schema.
Does NOT: moderate a PENDING business (the admin reads everything at approval),
          store a verdict (no column — D11 ruled "no new schema"), or ping on the
          MEH-2073 identity/trust fields (that is `_maybe_fire_sensitive_edit`
          in routers/producer_me.py, a separate message).
Related:  routers/producer_me.py update_my_producer / create_my_product /
          update_my_product (the call sites); routers/reviews.py
          `_moderate_text` (the same prompt contract and fail-open);
          services/auth_notifications.py notify_admin_producer_sensitive_edit
          (the ping this one mirrors).
History:  MEH-3261 (creation, grill-retro decision D11); MEH-3995 (ping only
          when FLAGGED).
"""

from __future__ import annotations

import json
import logging
from typing import Any

from fastapi import BackgroundTasks, HTTPException

from app.config import ai_fast_request_kwargs, settings
from app.services.auth_notifications import _sanitize_wa_param, _skip_test_cause
from app.services.moderation_fail_open import classify_failure, report_fail_open
from app.services.moderation_prompt import wrap_submission
from app.services.moderation_schemas import REVIEW_VERDICT_SCHEMA

log = logging.getLogger(__name__)

# The business-level text a visitor reads on the public page.
PRODUCER_TEXT_FIELDS = ("description", "short_description", "owner_bio")
# A product's public text.
# MEH-3444: storage_info is public text too («אחסון ותוקף»).
PRODUCT_TEXT_FIELDS = (
    "name",
    "description",
    "ingredients",
    "storage_info",
    "gluten_detail",
    "nuts_detail",
)
# MEH-4184: an event's and a group buy's public text. Both went live with no
# AI check at all; the same check as a product now runs on them. Every free
# text the public page prints; an event's category is one of four fixed values.
EVENT_TEXT_FIELDS = ("title", "description", "location", "city")
GROUP_BUY_TEXT_FIELDS = (
    "title",
    "description",
    "product_name",
    "unit",
    "city",
    "fulfillment_note",
    "pickup_note",
    "delivery_note",
)
# kind → (fields, Sentry surface, admin-line label key)
ITEM_CHECKS: dict[str, tuple[tuple[str, ...], str, str]] = {
    "event": (EVENT_TEXT_FIELDS, "event_content", "events"),
    "group_buy": (GROUP_BUY_TEXT_FIELDS, "group_buy_content", "group_buys"),
}

# Order here is the order in the admin message.
CONTENT_FIELD_LABELS: dict[str, str] = {
    "description": "תיאור",
    "short_description": "תיאור קצר",
    "owner_bio": "מאחורי העסק",
    "images": "תמונות",
    "products": "מוצרים",
    "events": "אירועים",
    "group_buys": "קבוצות רכישה",
}

# Hebrew in `detail=` is required — backend/app/routers/CLAUDE.md.
REJECTED_DETAIL = "הטקסט אינו עומד בהנחיות הקהילה שלנו. אפשר לנסח מחדש ולשמור שוב."

_VALID = {"APPROVED", "FLAGGED", "REJECTED"}
_FIELD_NAMES = {
    "description": "תיאור",
    "short_description": "תיאור קצר",
    "owner_bio": "מאחורי העסק",
    "name": "שם המוצר",
    "ingredients": "רכיבים",
    "storage_info": "אחסון ותוקף",
    "gluten_detail": "איזה דגן",
    "nuts_detail": "איזה אגוז",
    "title": "כותרת",
    "location": "מיקום",
    "city": "עיר",
    "unit": "יחידה",
    "product_name": "שם המוצר",
    "fulfillment_note": "איסוף ומשלוח",
    "pickup_note": "הערת איסוף",
    "delivery_note": "הערת משלוח",
}
_SYSTEM = """אתה מודרטור תוכן לאתר מהמקור — פלטפורמה לאוכל בריא ומקומי בישראל.
בעלת בית עסק מאושר שינתה טקסט שמופיע בעמוד הציבורי של העסק. בדוק את הטקסט ותחזיר JSON בלבד.

{data_rule}

החזר JSON בלבד (ללא ```json):
{{"status": "APPROVED" | "FLAGGED" | "REJECTED", "reason": "..."}}

APPROVED אם: תיאור של העסק, המוצרים, אירוע, סדנה או קבוצת רכישה של העסק, הסיפור האישי של בעלת העסק או דרכי ההזמנה. מותר: פרטי הקשר של העסק עצמו, מבצעים שלו, אזכור ספקים, נקודות מכירה ושיתופי פעולה, אלכוהול (יקב, מבשלה), התאמה תזונתית (ללא גלוטן, מתאים לצליאק, טבעוני, דל סוכר). שם מוצר קצר הוא תקין
FLAGGED אם: טענות בריאות מוגזמות, תוכן שלא קשור לעסק, טקסט לא ברור
REJECTED אם: לשון גסה או מבזה, גזענות, תוכן מיני, טענה שמוצר מרפא או מונע מחלה, פעילות לא חוקית, פרסומת לעסק שאינו קשור לעסק הזה או הפניית לקוחות למתחרה"""

_client: Any = None


def _get_client() -> Any:
    # REUSES: services/experience_moderation.py:_get_client — lazy, fail-open.
    global _client
    if _client is not None:
        return _client
    if not settings.anthropic_api_key:
        return None
    try:
        import anthropic

        _client = anthropic.Anthropic(
            api_key=settings.anthropic_api_key,
            http_client=anthropic.DefaultHttpxClient(),
            max_retries=1,  # the call runs inside the owner's save
        )
        return _client
    except Exception:  # pragma: no cover — defensive
        log.warning("[approved-edit] anthropic client init failed", exc_info=True)
        return None


def _norm(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def changed_texts(
    obj: object, payload: dict[str, Any], fields: tuple[str, ...]
) -> dict[str, str]:
    """The fields of `payload` whose text differs from `obj` after strip.

    A form that re-posts an unchanged description is not an edit, and a field
    cleared to empty has nothing to check."""
    return {
        f: _norm(payload[f])
        for f in fields
        if f in payload
        and _norm(payload[f])
        and _norm(payload[f]) != _norm(getattr(obj, f, None))
    }


def moderate(texts: dict[str, str], surface: str) -> str | None:
    """'APPROVED' | 'FLAGGED' | 'REJECTED', or None on fail-open (the save goes
    through exactly as for APPROVED; the miss is reported to Sentry)."""
    if not texts:
        return "APPROVED"
    client = _get_client()
    if client is None:
        report_fail_open(surface, "no_client")
        return None
    data_rule, user_content = wrap_submission(
        surface, {_FIELD_NAMES.get(k, k): v for k, v in texts.items()}
    )
    truncated = False
    try:
        msg = client.messages.create(
            **ai_fast_request_kwargs(json_schema=REVIEW_VERDICT_SCHEMA),
            max_tokens=300,  # same headroom as reviews (MEH-2335)
            # MEH-3261: the call runs inside the owner PUT, under the business's
            # advisory lock — a slow AI must not hold it. A timeout fails open.
            timeout=10.0,
            system=_SYSTEM.format(data_rule=data_rule),
            messages=[{"role": "user", "content": user_content}],
        )
        if getattr(msg, "stop_reason", None) == "refusal":
            return "FLAGGED"  # a classifier decline is a signal about the text
        truncated = getattr(msg, "stop_reason", None) == "max_tokens"
        raw = next(
            (b.text for b in msg.content if getattr(b, "type", None) == "text"), ""
        )
        start, end = raw.find("{"), raw.rfind("}")
        parsed = json.loads(raw[start : end + 1]) if 0 <= start < end else None
        status = (
            str(parsed.get("status", "")).upper() if isinstance(parsed, dict) else ""
        )
        if status in _VALID:
            return status
        report_fail_open(surface, "truncated" if truncated else "bad_status")
        return None
    except Exception as exc:  # noqa: BLE001 — moderation fails open
        log.warning("[approved-edit] AI check failed (%s)", surface, exc_info=True)
        report_fail_open(surface, classify_failure(exc, truncated=truncated))
        return None


def check_or_reject(texts: dict[str, str], surface: str) -> str | None:
    """Run `moderate`; a REJECTED verdict refuses the whole save with a 422,
    raised before any attribute is written. No changed text → no AI call."""
    if not texts:
        return None
    status = moderate(texts, surface)
    if status == "REJECTED":
        raise HTTPException(status_code=422, detail=REJECTED_DETAIL)
    return status


def check_producer(producer: Any, payload: dict[str, Any]) -> str | None:
    """Owner PUT: an APPROVED business's changed description / short / bio.
    A pending business is skipped — the admin reads everything at approval."""
    if producer.status != "approved":
        return None
    return check_or_reject(
        changed_texts(producer, payload, PRODUCER_TEXT_FIELDS), "producer_content"
    )


def snapshot_content(producer: object) -> dict[str, Any]:
    """The pinged fields as they stand BEFORE the setattr loop."""
    snap: dict[str, Any] = {
        f: _norm(getattr(producer, f, None)) for f in PRODUCER_TEXT_FIELDS
    }
    # A set: reordering photos is not new content and pings nobody.
    snap["images"] = frozenset(getattr(producer, "images", None) or [])
    return snap


def changed_content(before: dict[str, Any], producer: object) -> list[str]:
    after = snapshot_content(producer)
    return [f for f in CONTENT_FIELD_LABELS if f in before and before[f] != after[f]]


def fire_content_edit(
    background_tasks: BackgroundTasks,
    producer: Any,
    changed: list[str],
    flagged: bool,
    test_cause: bool,
) -> None:
    """One ping per save, only for an APPROVED business whose changed text the
    AI FLAGGED. MEH-3995: an unflagged save (photos, routine text, fail-open)
    sends nothing — an alert is for what needs the admin to act."""
    if producer.status != "approved" or not changed or not flagged:
        return
    background_tasks.add_task(
        _content_edit_task, str(producer.name), changed, flagged, test_cause=test_cause
    )


def _content_edit_task(
    name: str, changed: list[str], flagged: bool, test_cause: bool
) -> None:
    # Fail-open boundary: a BackgroundTask that raises surfaces after the 200
    # (see producer_me._sensitive_edit_task for the incident).
    try:
        notify_admin_content_edit(name, changed, flagged, test_cause=test_cause)
    except Exception:  # noqa: BLE001 — fire-and-forget
        log.exception("[NOTIFY] content-edit ping failed for '%s'", name)


def check_product(
    background_tasks: BackgroundTasks,
    producer: Any,
    product: object | None,
    payload: dict[str, Any],
    test_cause: bool,
) -> None:
    """Product create/update of an APPROVED business: REJECTED → 422, FLAGGED →
    one «מוצרים (סומן ע״י AI)» ping. An approved product edit is routine, so
    nothing pings without a flag. Queued before the commit on purpose — if
    the commit raises, Starlette never runs the task."""
    if producer is None or producer.status != "approved":
        return
    texts = changed_texts(product, payload, PRODUCT_TEXT_FIELDS)
    if check_or_reject(texts, "product_content") == "FLAGGED":
        fire_content_edit(background_tasks, producer, ["products"], True, test_cause)


def check_item(  # noqa: PLR0913 — the five of check_product + the kind
    background_tasks: BackgroundTasks,
    producer: Any,
    item: object | None,
    payload: dict[str, Any],
    kind: str,
    test_cause: bool,
) -> None:
    """MEH-4184: the owner's event create/edit and group-buy create, same
    contract as `check_product`: REJECTED → 422 before anything is written,
    FLAGGED → one admin line, a pending business is skipped. The admin's own
    on-behalf routes do not call this — she wrote the text herself."""
    if producer is None or producer.status != "approved":
        return
    fields, surface, label = ITEM_CHECKS[kind]
    texts = changed_texts(item, payload, fields)
    if check_or_reject(texts, surface) == "FLAGGED":
        fire_content_edit(background_tasks, producer, [label], True, test_cause)


def notify_admin_content_edit(
    name: str, changed: list[str], flagged: bool, test_cause: bool = False
) -> None:
    # REUSES: auth_notifications.notify_admin_producer_sensitive_edit — same
    # channel: email only (MEH-3589).
    if test_cause:  # MEH-2952
        return _skip_test_cause("notify_admin_content_edit", None)
    # MEH-4148 (Sapir 02/12): a line in the morning digest, not an email.
    from app.services import admin_digest

    try:
        admin_digest.defer(
            admin_digest.APPROVE,
            f"{_sanitize_wa_param(name)} עדכן תוכן"
            + (" (סומן ע״י AI)" if flagged else ""),
        )
    except Exception:  # noqa: BLE001
        log.exception("[NOTIFY] content-edit digest line failed for '%s'", name)
