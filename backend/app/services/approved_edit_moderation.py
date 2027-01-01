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
          when FLAGGED); MEH-4242 (pickup points, variants, product groups and
          the rescue bag's «בדרך כלל» — public text that had no check;
          declared in app/content_checks.py); MEH-1872 (30/12/2026: a new
          business name, `name_reads_as_same_business`).
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from fastapi import BackgroundTasks, HTTPException

from app.config import ai_fast_request_kwargs
from app.services.ai_client import build_client
from app.services.auth_notifications import _sanitize_wa_param, _skip_test_cause
from app.services.moderation_fail_open import classify_failure, report_fail_open
from app.services.moderation_prompt import SITE_ROLE, wrap_submission
from app.services.moderation_schemas import REVIEW_VERDICT_SCHEMA

log = logging.getLogger(__name__)

# The business-level text a visitor reads on the public page.
# MEH-4242: the three short owner-typed labels the page also prints joined
# (the second phone's label, the top product, the price line).
PRODUCER_TEXT_FIELDS = (
    "description",
    "short_description",
    "owner_bio",
    "secondary_phone_label",
    "top_product_name",
    "price_range",
)
# MEH-4242: owner-typed lists on the public page / the order form. field →
# the name each new entry gets in the prompt.
PRODUCER_LIST_FIELDS = {
    "partner_stores": "חנות שמוכרת את המוצרים",
    "custom_questions": "שאלה בטופס ההזמנה",
}
OFFER_HEADLINE = "כותרת המבצע"
# A product's public text.
# MEH-3444: storage_info is public text too («אחסון ותוקף»).
PRODUCT_TEXT_FIELDS = (
    "name",
    "description",
    "ingredients",
    "storage_info",
    "gluten_detail",
    "nuts_detail",
    # MEH-4242: the legacy price line still prints on the card
    # (frontend/components/ProductsSection.jsx `priceLabelText`).
    "price_range",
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
# MEH-4242: a pickup point's public text (the map tooltip, the business page
# «איפה קונים»). City is picked from a list; label/address/hours are typed.
LOCATION_TEXT_FIELDS = ("label", "address", "opening_hours", "pickup_note")
RESCUE_ITEM_TEXT_FIELDS = ("item_name", "item_description")  # MEH-4421
POST_TEXT_FIELDS = ("body",)  # MEH-4569: an update on the business page
PUNCH_CARD_TEXT_FIELDS = ("reward",)  # «כרטיסייה ללקוחות»: read on order pages
SELLER_TEXT_FIELDS = ("seller_address",)  # «פרטי המוכר» and the email after a sale
FAQ_TEXT_FIELDS = ("question", "answer")  # MEH-3506: always checked as a pair
ITEM_CHECKS: dict[str, tuple[tuple[str, ...], str, str]] = {
    "event": (EVENT_TEXT_FIELDS, "event_content", "events"),
    "group_buy": (GROUP_BUY_TEXT_FIELDS, "group_buy_content", "group_buys"),
    "location": (LOCATION_TEXT_FIELDS, "location_content", "locations"),
    "rescue_item": (RESCUE_ITEM_TEXT_FIELDS, "rescue_item_content", "rescue_items"),
    "post": (POST_TEXT_FIELDS, "post_content", "posts"),
    "faq": (FAQ_TEXT_FIELDS, "faq_content", "faqs"),
    "punch_card": (PUNCH_CARD_TEXT_FIELDS, "punch_card_content", "punch_card"),
    "seller": (SELLER_TEXT_FIELDS, "seller_address_content", "seller_address"),
}
# MEH-4242: public text that arrives as a LIST of short names. kind → (the
# name each entry gets in the AI prompt, Sentry surface, admin-line label key).
LIST_CHECKS: dict[str, tuple[str, str, str]] = {
    "variants": ("וריאציה", "variant_content", "variants"),
    # MEH-4572: an add-on group or option name on a business's dishes.
    "option_groups": ("תוספת", "option_content", "option_groups"),
    "product_groups": ("קבוצת מוצרים", "product_group_content", "product_groups"),
    "rescue_items": ("בדרך כלל בשקית", "rescue_items_content", "rescue_items"),
}

# Order here is the order in the admin message.
CONTENT_FIELD_LABELS: dict[str, str] = {
    "description": "תיאור",
    "short_description": "תיאור קצר",
    "owner_bio": "מאחורי העסק",
    "secondary_phone_label": "שם הטלפון השני",
    "top_product_name": "המוצר המוביל",
    "price_range": "טווח מחירים",
    "images": "תמונות",
    "products": "מוצרים",
    "events": "אירועים",
    "group_buys": "קבוצות רכישה",
    "locations": "נקודות איסוף",
    "variants": "וריאציות",
    "option_groups": "קבוצות תוספות",
    "product_groups": "קבוצות מוצרים",
    "rescue_items": "שקית הצלה",
    "posts": "עדכונים",
    "faqs": "שאלות ותשובות",
    "punch_card": "כרטיסייה ללקוחות",
    "seller_address": "כתובת לפרטי המוכר",
}

# Hebrew in `detail=` is required — backend/app/routers/CLAUDE.md.
REJECTED_DETAIL = "הטקסט אינו עומד בהנחיות הקהילה שלנו. אפשר לנסח מחדש ולשמור שוב."

_VALID = {"APPROVED", "FLAGGED", "REJECTED"}
_FIELD_NAMES = {
    "current_name": "השם הנוכחי",  # MEH-1872
    "requested_name": "השם החדש",
    "body": "עדכון מבית העסק",  # MEH-4569
    "question": "שאלה שלקוחות שואלים",  # MEH-3506
    "answer": "התשובה של בית העסק",
    "description": "תיאור",
    "short_description": "תיאור קצר",
    "owner_bio": "מאחורי העסק",
    "secondary_phone_label": "שם הטלפון השני",
    "top_product_name": "המוצר המוביל",
    "price_range": "טווח מחירים",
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
    "label": "שם נקודת האיסוף",
    "address": "כתובת",
    "opening_hours": "שעות פתיחה",
    "reward": "הטבה ללקוחות חוזרים",
    "seller_address": "כתובת לפרטי המוכר",
}
_SYSTEM = """אתה מודרטור תוכן לאתר מהמקור — {site_role}.
בעלת בית עסק מאושר שינתה טקסט שמופיע בעמוד הציבורי של העסק. בדוק את הטקסט ותחזיר JSON בלבד.

{data_rule}

החזר JSON בלבד (ללא ```json):
{{"status": "APPROVED" | "FLAGGED" | "REJECTED", "reason": "..."}}

APPROVED אם: תיאור של העסק, המוצרים, אירוע, סדנה או קבוצת רכישה של העסק, הסיפור האישי של בעלת העסק או דרכי ההזמנה. מותר: פרטי הקשר של העסק עצמו, מבצעים שלו, אזכור ספקים, נקודות מכירה ושיתופי פעולה, אלכוהול (יקב, מבשלה), התאמה תזונתית (ללא גלוטן, מתאים לצליאק, טבעוני, דל סוכר). שם מוצר קצר הוא תקין
FLAGGED אם: טענות בריאות מוגזמות, תוכן שלא קשור לעסק, טקסט לא ברור
REJECTED אם: לשון גסה או מבזה, גזענות, תוכן מיני, טענה שמוצר מרפא או מונע מחלה, פעילות לא חוקית, פרסומת לעסק שאינו קשור לעסק הזה או הפניית לקוחות למתחרה"""

# The call runs inside the owner PUT, under the business's advisory lock
# (MEH-3261): a slow AI must not hold it, so a short wait and no retry
# (MEH-4717). A timeout fails open.
_LOCKED_SAVE_TIMEOUT_S = 10.0
# Far above one save of a full page of text.
_MAX_CHECKED_CHARS = 60_000

_client: Any = None


# MEH-1872 (Sapir 30/12/2026): a name the AI approves is on the site at once, so
# the question here is wider than bad language: is it still the same business?
_NAME_SYSTEM = """אתה בודק שמות של בתי עסק לאתר מהמקור — {site_role}.
בית עסק מאושר ביקש להחליף את השם שמוצג באתר. בדוק את השם החדש ותחזיר JSON בלבד.

{data_rule}

החזר JSON בלבד (ללא ```json):
{{"status": "APPROVED" | "FLAGGED" | "REJECTED", "reason": "..."}}

APPROVED אם זה שם סביר של אותו בית עסק: תיקון כתיב, קיצור, תוספת, שם מותג או שם חדש לגמרי שמתאים למה שהעסק מוכר. שם פרטי, שם באנגלית ושם בלי מילה על אוכל תקינים
FLAGGED אם: השם מתאר סוג אחר של עסק ממה שכתוב בתיאור, נשמע כמו רשת או מותג מוכר של מישהו אחר, כולל תואר או אישור ("כשר", "מאומת", "רשמי", "מספר 1"), טענת בריאות, טלפון, כתובת אתר, מחיר או משפט פרסומת, או שלא ברור
REJECTED אם: לשון גסה או מבזה, גזענות, תוכן מיני, פעילות לא חוקית"""


def _get_client() -> Any:
    global _client
    if _client is None:
        _client = build_client(
            "[approved-edit]", timeout_s=_LOCKED_SAVE_TIMEOUT_S, max_retries=0
        )
    return _client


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


def _verdict(raw: str) -> str:
    start, end = raw.find("{"), raw.rfind("}")
    parsed = json.loads(raw[start : end + 1]) if 0 <= start < end else None
    return str(parsed.get("status", "")).upper() if isinstance(parsed, dict) else ""


def _cut_verdict(raw: str) -> str:
    """An answer cut before it closed: the verdict comes first in it, so read
    it there. With none, a person looks (MEH-4900)."""
    cut = re.search(r'"status"\s*:\s*"(APPROVED|FLAGGED|REJECTED)"', raw)
    return cut.group(1) if cut else "FLAGGED"


def moderate(texts: dict[str, str], surface: str, system: str = _SYSTEM) -> str | None:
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
            timeout=_LOCKED_SAVE_TIMEOUT_S,
            system=system.format(site_role=SITE_ROLE, data_rule=data_rule),
            messages=[{"role": "user", "content": user_content}],
        )
        if getattr(msg, "stop_reason", None) == "refusal":
            return "FLAGGED"  # a classifier decline is a signal about the text
        truncated = getattr(msg, "stop_reason", None) == "max_tokens"
        raw = next(
            (b.text for b in msg.content if getattr(b, "type", None) == "text"), ""
        )
        status = _cut_verdict(raw) if truncated else _verdict(raw)
        if status in _VALID:
            return status
        report_fail_open(surface, "bad_status")
        return None
    except Exception as exc:  # noqa: BLE001 — moderation fails open
        log.warning("[approved-edit] AI check failed (%s)", surface, exc_info=True)
        report_fail_open(surface, classify_failure(exc, truncated=truncated))
        return None


def name_reads_as_same_business(producer: Any, requested: str) -> bool:
    """MEH-1872: True only when the AI really answered APPROVED for this name.
    A doubt, a no or no answer at all (no key, a timeout) is False, and the
    request waits for the admin: DO NOT treat the fail-open None as a yes."""
    texts = {
        "current_name": _norm(producer.name),
        "requested_name": requested,
        "description": _norm(producer.description) or _norm(producer.short_description),
    }
    return moderate(texts, "business_name", _NAME_SYSTEM) == "APPROVED"


# A list is read this many entries at a time, and a part that is not approved
# whole is halved: enough calls to find a few bad rows in a full catalog
# (MAX_PRODUCTS), and a bad list never runs for minutes.
_LIST_PART = 25
_MAX_LIST_CALLS = 24


def approved_entries(texts: dict[str, str], surface: str) -> tuple[set[str], set[str]]:
    """(yes, no): the keys of `texts` the AI really answered APPROVED for, and
    the ones it read alone and did not approve (Sapir 30/12/2026: products from
    a sheet go live after the check). A part with a doubt in it is split in
    half and read again, so one bad row does not hold the others. No answer at
    all (no key, a timeout) ends the reading, and a key in neither set was not
    decided: DO NOT treat the fail-open None as a yes."""
    yes: set[str] = set()
    no: set[str] = set()
    every = list(texts)
    waiting = [every[i : i + _LIST_PART] for i in range(0, len(every), _LIST_PART)]
    for _ in range(_MAX_LIST_CALLS):
        if not waiting:
            break
        keys = waiting.pop(0)
        if sum(len(texts[k]) for k in keys) > _MAX_CHECKED_CHARS:
            status: str | None = "FLAGGED"
        else:
            status = moderate(
                {f"פריט {i}": texts[k] for i, k in enumerate(keys, 1)}, surface
            )
        if status is None:
            break
        if status == "APPROVED":
            yes.update(keys)
        elif len(keys) > 1:
            half = len(keys) // 2
            waiting += [keys[:half], keys[half:]]
        else:
            no.update(keys)
    return yes, no


def check_or_reject(texts: dict[str, str], surface: str) -> str | None:
    """Run `moderate`; a REJECTED verdict refuses the whole save with a 422,
    raised before any attribute is written. No changed text → no AI call."""
    if not texts:
        return None
    if sum(map(len, texts.values())) > _MAX_CHECKED_CHARS:
        return "FLAGGED"  # too much to check in one call: a person looks (MEH-4891)
    status = moderate(texts, surface)
    if status == "REJECTED":
        raise HTTPException(status_code=422, detail=REJECTED_DETAIL)
    return status


def _is_checked(producer: Any) -> bool:
    """Whose text the AI reads on a save: a live business, and a paused one,
    since un-pausing puts the page back up with no reading of its text
    (MEH-4900). Before the first approval the admin reads it all."""
    return producer is not None and producer.status in ("approved", "inactive")


def _json_notes(src: Any, base: Any = None) -> list[str]:
    """MEH-4242: the free-text notes inside two JSON columns the page prints —
    `payment_info.note` and each date's `special_hours[...].note`. With `base`,
    a key absent from the payload (`src`, a dict) falls back to the row, so an
    untouched column is never read as new text."""

    def get(key: str) -> Any:
        if isinstance(src, dict):
            return src[key] if key in src else getattr(base, key, None)
        return getattr(src, key, None)

    notes = [(get("payment_info") or {}).get("note")]
    special = get("special_hours") or {}
    notes += [d.get("note") for d in special.values() if isinstance(d, dict)]
    return [n for n in notes if isinstance(n, str)]


def check_producer(
    producer: Any,
    payload: dict[str, Any],
    offer: dict[str, Any] | None = None,
    headline_before: str | None = None,
    zones: list[Any] | None = None,
) -> str | None:
    """Owner PUT: an APPROVED business's changed public text — the fields of
    PRODUCER_TEXT_FIELDS, new entries of PRODUCER_LIST_FIELDS and, since
    MEH-4242, a new offer headline (`offer` is the popped `active_offer`),
    new delivery-zone names and the notes in payment_info / special_hours.
    A pending business is skipped — the admin reads everything at approval."""
    if not _is_checked(producer):
        return None
    texts = changed_texts(producer, payload, PRODUCER_TEXT_FIELDS)
    for field, entry in PRODUCER_LIST_FIELDS.items():
        if field in payload:
            texts |= _new_entries(
                getattr(producer, field, None) or [], payload[field] or [], entry
            )
    texts |= _new_entries(
        _json_notes(producer), _json_notes(payload, base=producer), "הערה בשעות/תשלום"
    )
    if zones is not None:  # MEH-4242: a zone's name prints in the order form
        texts |= _new_entries(
            [z.get("name") for z in (producer.delivery_zones or [])],
            [getattr(z, "name", None) for z in zones],
            "אזור משלוח",
        )
    headline = _norm((offer or {}).get("headline"))
    if headline and headline != _norm(headline_before):
        texts[OFFER_HEADLINE] = headline
    return check_or_reject(texts, "producer_content")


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
    """One ping per save, for a business whose changed text the AI read and
    FLAGGED. MEH-3995: an unflagged save (photos, routine text, fail-open)
    sends nothing — an alert is for what needs the admin to act."""
    if not changed or not flagged:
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
    if not _is_checked(producer):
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
    if not _is_checked(producer):
        return
    fields, surface, label = ITEM_CHECKS[kind]
    texts = changed_texts(item, payload, fields)
    if check_or_reject(texts, surface) == "FLAGGED":
        fire_content_edit(background_tasks, producer, [label], True, test_cause)


def new_list_texts(before: list[str], after: list[str], kind: str) -> dict[str, str]:
    """The entries of `after` that `before` did not hold (after strip), keyed
    for the prompt. Reordering or deleting is not new text; an unchanged list
    costs no AI call."""
    return _new_entries(before, after, LIST_CHECKS[kind][0])


def _new_entries(before: list[Any], after: list[Any], entry: str) -> dict[str, str]:
    old = {_norm(v) for v in before}
    fresh = [_norm(v) for v in after if _norm(v) and _norm(v) not in old]
    return {f"{entry} {i}": v for i, v in enumerate(dict.fromkeys(fresh), 1)}


def check_list(  # noqa: PLR0913 — check_item's five, with two lists for one item
    background_tasks: BackgroundTasks,
    producer: Any,
    before: list[str],
    after: list[str],
    kind: str,
    test_cause: bool,
) -> None:
    """MEH-4242: the same contract as `check_item` for public names that arrive
    as a list (variants, product groups, the rescue bag's «בדרך כלל»): a new
    name the AI REJECTS refuses the save (422) before anything is written,
    FLAGGED → one admin line, a pending business is skipped. Called before any
    row lock, so a slow AI holds nothing (menu_import.py does the same)."""
    # MEH-4900: a bag's usual items are not on the page the admin approves, so
    # they are read whatever the status.
    if producer is None or not (kind == "rescue_items" or _is_checked(producer)):
        return
    _entry, surface, label = LIST_CHECKS[kind]
    texts = new_list_texts(before, after, kind)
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
    except Exception:
        log.exception("[NOTIFY] content-edit digest line failed for '%s'", name)
