"""
Module:   mcp_apps_admin
Purpose:  The MCP Apps card for the ADMIN server's `list_pending_businesses`
          (MEH-4612 item 10): the approval queue as cards in the chat, in a
          host that supports `io.modelcontextprotocol/ui`, instead of JSON.
Touches:  nothing: a constant HTML page (mcp_apps_admin_view.html, read at
          import), filled from the tool's structuredContent over postMessage.
Does NOT: show a phone or an email, carry a button or a form, or fetch; it is
          served only by ADMIN_SERVER (services/mcp_admin_tools.py), never by
          the public, customer or owner server. Add copy: every label is an
          existing he.json value (tests/test_meh4612_admin_queue_card.py).
Related:  services/mcp_apps.py (the customer view, same mime type and serving
          path in services/mcp_sdk.py).
History:  MEH-4612 (16/12/2026).
"""

import json
from pathlib import Path
from typing import Any

from app.services.mcp_apps import APP_MIME_TYPE as APP_MIME_TYPE  # noqa: F401
from app.services.mcp_apps import RESOURCE_META as _PUBLIC_META

QUEUE_URI = "ui://mehamakor/admin-queue.html"

# he.json key -> the value used in the card. Copied, not new copy. Not listed
# (no existing word for it): city, kind, and the owner flag when she has one;
# the card then shows the value alone.
_MISSING = "dashboard.producer.draft.missing"
LABEL_KEYS = {
    "pending_title": "admin.common.items_pending_title",
    "empty": "admin.dashboard.pending_panel.empty",
    "waiting": "admin.producers.table.waiting_badge",
    "duplicate": "admin.producers.table.tags.dedup",
    "no_owner": "admin.producers.form.duplicate.no_owner",
    "organizer": "admin.producers.table.tags.organizer",
    "missing": "admin.producers.table.draft_claim.missing",
    "edit": "admin.producers.table.actions.edit",
    # The submission gate's codes (services/submission_gate.py), as the owner's
    # dashboard words them.
    "missing_image": f"{_MISSING}.image",
    "missing_product": f"{_MISSING}.product",
    "missing_category": f"{_MISSING}.category",
    "missing_location": f"{_MISSING}.location",
    "missing_receiving": f"{_MISSING}.receiving",
    "missing_phone_verified": f"{_MISSING}.phone_verified",
    "missing_email_verified": f"{_MISSING}.email_verified",
    "missing_description": f"{_MISSING}.description",
    "missing_upcoming_event": f"{_MISSING}.upcoming_event",
}
LABELS: dict[str, str] = {
    "pending_title": "{count, plural, one {פריט אחד ממתין לאישור} two {שני פריטים ממתינים לאישור} other {{count} פריטים ממתינים לאישור}}",
    "empty": "אין בקשות ממתינות",
    "waiting": "ממתין {days, plural, one {יום עסקים אחד} two {שני ימי עסקים} other {{days} ימי עסקים}}",
    "duplicate": "כפילות?",
    "no_owner": "בלי בעלים",
    "organizer": "מארגן",
    "missing": "חסר: {items}",
    "edit": "עריכה",
    "missing_image": "תמונה אחת של העסק או המוצרים",
    "missing_product": "מוצר ראשון או סדנה",
    "missing_category": "קטגוריה אחת לפחות",
    "missing_location": "מיקום או אזורי משלוח",
    "missing_receiving": "איך הלקוחות מקבלים מכם: שעות פתיחה, בתיאום מראש, נקודת איסוף או אזורי משלוח",
    "missing_phone_verified": "אימות מספר הוואטסאפ",
    "missing_email_verified": "אישור כתובת המייל",
    "missing_description": "כמה מילים על השוק או האירועים",
    "missing_upcoming_event": "אירוע קרוב אחד לפחות",
}

# The card loads nothing: no images, no map. The sandbox gets no origin.
RESOURCE_META: dict[str, Any] = {
    "ui": {"csp": {"resourceDomains": []}, "prefersBorder": False}
}
assert _PUBLIC_META["ui"]["prefersBorder"] is False  # same look as the public view

TOOL_META: dict[str, Any] = {"ui": {"resourceUri": QUEUE_URI}}

_HTML = Path(__file__).with_name("mcp_apps_admin_view.html").read_text(encoding="utf-8")
QUEUE_HTML = _HTML.replace("__LABELS__", json.dumps(LABELS, ensure_ascii=False))

# uri -> (html, resource _meta). What ADMIN_SERVER.ui_resources holds.
ADMIN_UI_RESOURCES: dict[str, tuple[str, dict[str, Any]]] = {
    QUEUE_URI: (QUEUE_HTML, RESOURCE_META),
}
