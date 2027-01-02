"""
Module:    producer_me_analytics
Purpose:   The owner's own traffic numbers under /producers/me/analytics:
           views, WhatsApp clicks and favourites per window, measured on the
           Israel calendar day.
Does NOT:  Record events (routers/producers.py and services/analytics.py do)
           or serve admin-wide numbers (routers/admin_extra.py).
Split out of producer_me.py (MEH-3266); the code is moved verbatim.
"""

import logging
from typing import Any

from app.auth import require_producer
from app.database import get_db
from app.models import (
    User,
)
from app.services.business_analytics import business_analytics
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

log = logging.getLogger(__name__)

router = APIRouter(prefix="/producers/me", tags=["producer-management"])


# ============================================================
# GET /producers/me/analytics — feature/producer-analytics
# ============================================================


# MEH-3079: WindowFilter / _count_in_window moved to
# app/services/producer_insights.py (count_in_window) so the weekly summary
# email counts the same numbers the dashboard shows.


@router.get("/analytics", response_model=None)
def producer_analytics(
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Rich analytics for the producer dashboard.

    Returns:
      - profile_views / search_appearances / whatsapp_clicks as {last_7d, last_30d, total}
      - share_visits (MEH-3331): visits through a link the owner shared, same shape
      - group_buy_joins_30d: {people, units} joined to this business's group buys, 30 days
      - traffic_sources (MEH-4609): {last_7d, last_30d: [{key, count}]} unique
        views by where they came from (producer_insights.SOURCE_KEYS order)
      - agent_appearances (MEH-4610): {last_7d, last_30d: {shown, opened,
        assistants: [{name, shown, opened}]}} how often AI assistants showed
        the business in their search results and opened its card
      - search_terms (MEH-4613): {this_month, last_month: [{term, shown,
        clicked, contacted} | {term, rare: true}]} what site searches showed
        the business, and how many of those went on to open and contact it
      - agent_gaps (MEH-4616): [key] questions an AI assistant gets about the
        business that its card leaves empty (agent_gaps.GAP_KEYS order)
      - page_payoffs (MEH-4617): [{key, with_per_100, without_per_100,
        missing_count, total}] (the last two for product photos only) what
        the page is missing (gallery, product photos, owner photo) and the
        site-wide WhatsApp taps per 100 views with and without it, numbers
        null unless the sample is large and the difference clear
      - busy_times (MEH-4621): {days: [{weekday, views, contacts}] Sunday
        first, top_weekday, top_from_hour, top_to_hour} last 28 Israel days,
        Israel time; null under 50 views
      - ai_visibility (AI-visibility test): the newest finished test of how
        Gemini and Claude answer customer questions about the business, or
        None (ai_visibility_runner.latest_summary)
      - item_interest (MEH-4623): {products: [{id, name, clicks}], photos:
        [{url, clicks}]} the most-opened products and gallery photos on the
        business page, last 30 days, top 5 each
      - counted_since (MEH-4467): the day views and clicks are counted from;
        null 30 days after it, and for a business with none before it
      - previous_windows (MEH-4036): {metric: {last_7d, last_30d}} for the four
        headline metrics — the same length immediately before each window
      - follower_count + new_followers_this_week
      - average_rating + total_reviews (from the producers.avg_rating aggregate)
      - views_by_day: 30-entry zero-filled daily series for the line chart
      - top_cities: top 5 cities the views come from (NULL excluded)
      - pickup_hosts: [{email, city}] waitlist visitors who offered to host a
        pickup point for THIS business (MEH-2673), newest first, max 50
    """
    return business_analytics(user=user, db=db)
