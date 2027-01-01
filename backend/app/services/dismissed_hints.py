"""Dashboard tips an owner marked «לא רלוונטי לעסק שלנו» (MEH-4463).

Stored on Producer.dismissed_hints as keys. Only the keys below can be
stored: a tip that blocks publishing (submission gate) is never dismissible,
and an unknown key is refused so the list stays small (DB CHECK caps it too).

Read by: services/customer_questions.py (card + monthly email), the
«לשפר את העמוד» checklist (frontend/components/ProfileCompletenessCard.jsx,
recommended items only) and the suggestion rows of «מה ממתין לטיפול»
(frontend/components/producer/OwnerAttentionCard.jsx, MEH-4467: the menu,
allergens, photos and contradiction rows, never orders or reviews), «הצעות
בשבילכם» (frontend/components/producer/SuggestionsCard.jsx, MEH-4821), the topics the chat could not
answer (producer/dashboard/edit/cards/UnansweredTopics.jsx, MEH-3506), the
offers after saving the description (dashboard/TextOffers.jsx, MEH-2572) and the
updates-group row (frontend/components/producer/CommunityRow.jsx).
"""

from __future__ import annotations

import re
from typing import Any

from app.services.customer_questions import QUESTION_IDS, hint_key
from app.services.unanswered_topics import TOPICS

# Recommended checklist items that are not true of every business: a market
# stand or a by-appointment workshop has no fixed hours; some owners keep
# their face off the page. The required items are not here on purpose.
CHECKLIST_HINTS: tuple[str, ...] = ("checklist:hours", "checklist:owner_photo")

# MEH-4467: suggestion rows of «מה ממתין לטיפול». The allergens row is kept
# with the count it had when hidden («attention:allergens:3»): it comes back
# when more products are left unmarked than that. The photos row (MEH-4823,
# products with no photo) works the same way. Orders, reviews and the other
# rows are someone waiting for an answer, so they are never here.
ATTENTION_HINTS: tuple[str, ...] = ("attention:menu",)
_COUNTED_RE = re.compile(r"^(attention:(?:allergens|photos):)[1-9][0-9]{0,4}$")
# MEH-4467: «אין כאן טעות» on a row that says the page contradicts itself
# (services/page_contradictions.py makes the key). The last part is made of
# the words and numbers, so the row returns when one of them changes.
_CHECK_RE = re.compile(
    r"^(attention:check:(?:price|delivery_on|delivery_off|pickup):)[0-9a-f]{8}$"
)

# MEH-4821: a suggestion of «הצעות בשבילכם» on the insights page, with the
# number that brought it up when hidden. It returns once that number doubled
# (frontend/lib/insight-suggestions.js holds the ids and the rule).
_INSIGHT_RE = re.compile(
    r"^(insight:(?:no_contacts|search_few_clicks|ai_not_opened|share_link|ask_reviews):)"
    r"[1-9][0-9]{0,6}$"
)

# MEH-3506: a topic the chat could not answer, in the card where the answers
# are written (FaqCard.jsx).
TOPIC_HINTS: tuple[str, ...] = tuple(f"chat_topic:{key}" for key in TOPICS)

# The home's «קבוצת העדכונים» row, hidden with «כבר הצטרפתי» (Sapir 23/12).
# WhatsApp never tells the site who joined, so the owner says it herself.
COMMUNITY_HINT = "community:joined"

# MEH-2572: an offer under «תיאור העסק» to move a fact of the text into its
# field (frontend/lib/text-offers.js OFFER_TARGET). «about:kashrut» is not here
# on purpose: the sentence stays hidden from customers, so the line that says so
# stays too.
ABOUT_HINTS: tuple[str, ...] = tuple(
    f"about:{code}"
    for code in (
        "payment",
        "pickup",
        "delivery_days",
        "delivery_fee",
        "lead_time",
        "cutoff",
        "order_days",
        "year",
        "experience",
        "price",
        "promo",
        "link",
    )
)

ALLOWED_HINTS: frozenset[str] = frozenset(
    [
        *(hint_key(q) for q in QUESTION_IDS),
        *CHECKLIST_HINTS,
        *ATTENTION_HINTS,
        *TOPIC_HINTS,
        *ABOUT_HINTS,
        COMMUNITY_HINT,
    ]
)


def is_allowed_hint(key: str) -> bool:
    """A key from the closed list, a counted row with its count, or a
    contradiction row with its values."""
    return key in ALLOWED_HINTS or _one_at_a_time(key) is not None


def _one_at_a_time(key: str) -> str | None:
    """The prefix of a key whose newest hide replaces the older one."""
    row = (
        _COUNTED_RE.fullmatch(key) or _CHECK_RE.match(key) or _INSIGHT_RE.fullmatch(key)
    )
    return row[1] if row else None


# Held by the DB CHECK producers_dismissed_hints_cap (same number).
MAX_DISMISSED = 40


def set_dismissed(producer: Any, key: str, dismissed: bool) -> list[str]:
    """Add or remove one key. Returns the new list, sorted. Idempotent."""
    if not is_allowed_hint(key):
        raise ValueError(key)
    current = set(getattr(producer, "dismissed_hints", None) or [])
    # Drop any stored key that is no longer allowed (a retired tip).
    current = {k for k in current if is_allowed_hint(k)}
    if dismissed:
        prefix = _one_at_a_time(key)
        if prefix:
            current = {k for k in current if not k.startswith(prefix)}
        # Full list: an older hidden insight gives way. It is advice that comes
        # back by itself, and past the cap the DB refuses the save.
        for old in sorted(k for k in current if _INSIGHT_RE.fullmatch(k)):
            if len(current) >= MAX_DISMISSED:
                current.discard(old)
        current.add(key)
    else:
        current.discard(key)
    value = sorted(current)
    producer.dismissed_hints = value
    return value
