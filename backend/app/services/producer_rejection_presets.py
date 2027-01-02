# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   producer_rejection_presets
Purpose:  The ready reasons an admin can pick when a business is not approved.
Does NOT: hold a route; routers/admin_decisions.py does.
Related:  backend/app/routers/admin_decisions.py.
History:  Moved out of routers/admin_decisions.py, unchanged, because other files use it too (MEH-4467).
"""

# MEH-226: the five canonical rejection reasons. This dict is the SINGLE
# source of truth for the labels — the admin UI fetches them from
# GET /admin/producers/rejection-presets rather than carrying its own copy,
# so the string the admin clicks, the string persisted to
# producers.rejection_reason, and the string in the producer's email are the
# same object (workflow.md Smell #1: two owners for one fact).
# Insertion order is the display order.
PRODUCER_REJECTION_PRESETS: dict[str, str] = {
    "missing_docs": "מסמכים חסרים / לא קריאים",
    "missing_image": "תמונה ראשית חסרה",
    "incomplete_info": "מידע עסקי לא מלא (כתובת / טלפון / תיאור)",
    "not_eligible": "עסק לא עומד בתנאי הפלטפורמה",
    "other": "אחר (פירוט חופשי)",
}
