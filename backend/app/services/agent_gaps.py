"""
Module:   agent_gaps (service)
Purpose:  MEH-4616 — «שאלות שעוזרי AI לא מוצאים להן תשובה»: the questions
          people most often put to an AI assistant about a food business
          (when are you open, do you deliver, what does it cost…) that the
          business's own card leaves empty. Read from the exact card the MCP
          server hands an assistant (mcp_directory.business_card), so what
          the owner sees is what the assistant gets.
Does NOT: record the assistants' questions (the MCP tools carry no question
          text), count anything (agent_usage does, read here for one line),
          or judge the answers that are there.
Related:  services/mcp_directory.py (business_card) · services/producer_insights
          (agent_appearances, the «opened» count) · routers/producer_me_analytics
          (`agent_gaps`) · frontend components/producer/AiGapsCard.jsx.
History:  MEH-4616 (creation, 11/12/2026); MEH-4467 (workshop hosts).
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import Producer
from app.services.analytics import skip_insight

# In the order the card lists them: what decides a visit first.
GAP_KEYS: tuple[str, ...] = (
    "hours",
    "delivery",
    "products",
    "prices",
    "kashrut",
    "story",
)
# A description shorter than this tells an assistant little about the business.
SHORT_STORY = 80


def _card_has_hours(card: dict[str, Any]) -> bool:
    if card.get("opening_hours") or card.get("order_hours"):
        return True
    return any(place.get("opening_hours") for place in card.get("places") or [])


def _gets_food_to_people(card: dict[str, Any]) -> bool:
    delivery = card.get("delivery") or {}
    return bool(
        delivery.get("delivers")
        or delivery.get("offers_pickup")
        or delivery.get("walk_in_store")
        or card.get("places")
        or card.get("sold_in_stores")
    )


def gaps_in_card(card: dict[str, Any], *, has_workshops: bool = False) -> list[str]:
    """The GAP_KEYS the card leaves unanswered, in GAP_KEYS order.

    MEH-4467: a host who sells workshops has no products to list, so «אילו
    מוצרים יש לכם?» is not a gap on her page (the submit gate agrees)."""
    products = card.get("products") or []
    missing = {
        "hours": not _card_has_hours(card),
        "delivery": not _gets_food_to_people(card),
        "products": not products and not has_workshops,
        "prices": bool(products) and not any(p.get("price") for p in products),
        "kashrut": card.get("kashrut_certificate") == "unknown",
        "story": not card.get("story")
        and len(card.get("description") or "") < SHORT_STORY,
    }
    return [key for key in GAP_KEYS if missing[key]]


def agent_gaps(db: Session, producer_id: UUID) -> list[str]:
    """The unanswered questions for one business, from its current card."""
    # Imported here: mcp_directory pulls in the MCP tool layer, which the
    # analytics router does not otherwise need at import time.
    from app.services.mcp_directory import business_card
    from app.services.submission_gate import owner_experiences_count

    producer = db.get(Producer, producer_id)
    if producer is None:
        return []
    try:
        return gaps_in_card(
            business_card(db, producer),
            has_workshops=owner_experiences_count(producer) > 0,
        )
    except Exception as exc:  # noqa: BLE001 — an insights extra never breaks the page
        skip_insight(db, exc, "agent_gaps")
        return []
