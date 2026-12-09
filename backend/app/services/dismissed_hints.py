"""Dashboard tips an owner marked «לא רלוונטי לעסק שלנו» (MEH-4463).

Stored on Producer.dismissed_hints as keys. Only the keys below can be
stored: a tip that blocks publishing (submission gate) is never dismissible,
and an unknown key is refused so the list stays small (DB CHECK caps it too).

Read by: services/customer_questions.py (card + monthly email) and the
«לשפר את העמוד» checklist (frontend/components/ProfileCompletenessCard.jsx,
recommended items only).
"""

from __future__ import annotations

from typing import Any

from app.services.customer_questions import QUESTION_IDS, hint_key

# Recommended checklist items that are not true of every business: a market
# stand or a by-appointment workshop has no fixed hours; some owners keep
# their face off the page. The required items are not here on purpose.
CHECKLIST_HINTS: tuple[str, ...] = ("checklist:hours", "checklist:owner_photo")

ALLOWED_HINTS: frozenset[str] = frozenset(
    [hint_key(q) for q in QUESTION_IDS] + list(CHECKLIST_HINTS)
)

# Held by the DB CHECK producers_dismissed_hints_cap (same number).
MAX_DISMISSED = 40


def set_dismissed(producer: Any, key: str, dismissed: bool) -> list[str]:
    """Add or remove one key. Returns the new list, sorted. Idempotent."""
    if key not in ALLOWED_HINTS:
        raise ValueError(key)
    current = set(getattr(producer, "dismissed_hints", None) or [])
    # Drop any stored key that is no longer allowed (a retired tip).
    current &= ALLOWED_HINTS
    if dismissed:
        current.add(key)
    else:
        current.discard(key)
    value = sorted(current)
    producer.dismissed_hints = value
    return value
