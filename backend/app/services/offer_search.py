"""
Module:   offer_search
Purpose:  The offers a general search also finds: upcoming events, listed
          experiences, open group buys and surprise bags. The general search
          (GET /search) knew businesses, products, towns and categories only,
          so «סדנה» or a market's name found nothing (Sapir 22/12/2026).
Does NOT: define what is public. Each kind starts from the ONE query its own
          public list uses, so search never shows an offer that list hides:
            - events: public_event_feed_query
            - experiences: listed_experiences_query
            - group buys: group_buy_tab_query(db, "open", None)
            - bags: rescue_reads.public_offers_query (off outside the pilot)
          tests/test_offer_search.py pins each kind against its list.
Related:  services/product_search.py token_conditions (the same Hebrew word
          matching)
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from sqlalchemy import or_
from sqlalchemy.orm import Query, Session, contains_eager

from app.models.models import (
    Event,
    Experience,
    GroupBuy,
    Producer,
    ProducerLocation,
    RescueOffer,
)
from app.schemas.schemas import OfferHit
from app.services.kashrut_claim_words import public_offer_name  # MEH-2572
from app.services.offer_supply import (
    group_buy_tab_query,
    listed_experiences_query,
    public_event_feed_query,
)
from app.services.rescue_reads import (
    public_offers_query,
    rescue_bags_enabled,
    rescue_cities,
)
from app.services.product_search import token_conditions
from app.utils.clock import israel_today
from app.utils.hebrew_search import strip_hebrew_prefix, tokenize

# Rows of one kind: a mention in the list, not the list itself.
PER_KIND = 3

# The kind's own name is no column of its row: «סל הפתעה» names every bag,
# «קבוצת רכישה» every group buy. Such a word is true of the whole kind, and
# the other words still have to match.
KIND_WORDS = {
    "event": frozenset({"אירוע", "אירועים"}),
    "experience": frozenset({"חוויה", "חוויות", "סדנה", "סדנת", "סדנאות"}),
    "group_buy": frozenset({"קבוצה", "קבוצת", "קבוצות", "רכישה"}),
    "rescue": frozenset({"סל", "סלי", "סלים", "הפתעה"}),
}


def _ranked(query: Query[Any], kind: str, tokens: list[str], columns: list[Any]) -> Any:
    """Every word matches some column or names the kind; a match in the title
    (the first column) comes first."""
    words = _content_words(kind, tokens)
    if not words:
        return query
    in_title = or_(*token_conditions(words, columns[:1]))
    return query.filter(*token_conditions(words, columns)).order_by(
        in_title.desc().nulls_last()
    )


def _content_words(kind: str, tokens: list[str]) -> list[str]:
    """The words that have to be in a row: not the kind's own name."""
    return [
        token
        for token in tokens
        if token not in KIND_WORDS[kind]
        and strip_hebrew_prefix(token) not in KIND_WORDS[kind]
    ]


def word_conditions(kind: str, text: str, columns: list[Any]) -> list[Any]:
    """One condition per word of `text`, as the general search reads it: every
    word in some column, in any of its Hebrew forms."""
    return token_conditions(_content_words(kind, tokenize(text)), columns)


def _events(db: Session, tokens: list[str]) -> list[OfferHit]:
    rows = (
        _ranked(
            public_event_feed_query(db).options(contains_eager(Event.producer)),
            "event",
            tokens,
            [Event.title, Event.category, Event.city, Event.location, Producer.name],
        )
        .order_by(Event.event_date, Event.event_time, Event.id)
        .limit(PER_KIND)
        .all()
    )
    return [
        OfferHit(
            kind="event",
            id=row.id,
            title=row.title,
            producer_name=row.producer.name,
            city=row.city,
            date=row.event_date,
        )
        for row in rows
    ]


def _experiences(db: Session, tokens: list[str]) -> list[OfferHit]:
    rows = (
        _ranked(
            listed_experiences_query(db).add_columns(Producer.name),
            "experience",
            tokens,
            [Experience.title, Experience.category, Experience.city, Producer.name],
        )
        .order_by(Experience.by_arrangement, Experience.event_date, Experience.id)
        .limit(PER_KIND)
        .all()
    )
    return [
        OfferHit(
            kind="experience",
            id=row.id,
            title=row.title,
            producer_name=name,
            city=row.city,
            # A placeholder date (by arrangement) or a first occasion
            # (recurring) is not when it happens: say no date.
            date=None if row.by_arrangement or row.is_recurring else row.event_date,
        )
        for row, name in rows
    ]


def _group_buys(db: Session, tokens: list[str]) -> list[OfferHit]:
    rows = (
        _ranked(
            group_buy_tab_query(db, "open", None).add_columns(Producer.name),
            "group_buy",
            tokens,
            [GroupBuy.title, GroupBuy.product_name, GroupBuy.city, Producer.name],
        )
        .order_by(GroupBuy.deadline, GroupBuy.id)
        .limit(PER_KIND)
        .all()
    )
    return [
        OfferHit(
            kind="group_buy",
            id=row.id,
            title=row.title,
            producer_name=name,
            city=row.city,
        )
        for row, name in rows
    ]


def _rescue_bags(db: Session, tokens: list[str]) -> list[OfferHit]:
    query = (
        public_offers_query(db, today=israel_today(), pilot=rescue_cities())
        if rescue_bags_enabled()
        else None
    )
    if query is None:
        return []
    rows = (
        _ranked(
            query.add_columns(Producer.name, ProducerLocation.city),
            "rescue",
            tokens,
            [RescueOffer.item_name, Producer.name, ProducerLocation.city],
        )
        .order_by(RescueOffer.pickup_start, RescueOffer.id)
        .limit(PER_KIND)
        .all()
    )
    return [
        # No title: a bag without a named item is «סל הפתעה», the site's word.
        OfferHit(
            kind="rescue",
            id=row.id,
            title=public_offer_name(row),  # MEH-2572
            producer_name=name,
            city=city,
            date=row.date,
        )
        for row, name, city in rows
    ]


_KINDS: tuple[Callable[[Session, list[str]], list[OfferHit]], ...] = (
    _events,
    _experiences,
    _group_buys,
    _rescue_bags,
)


def matching_offers(db: Session, tokens: list[str], limit: int) -> list[OfferHit]:
    """Up to PER_KIND offers of each kind, `limit` in all, taken in turns so
    many events never push out the one group buy."""
    if not tokens:
        return []
    groups = [find(db, tokens) for find in _KINDS]
    turns = [group[i] for i in range(PER_KIND) for group in groups if i < len(group)]
    return turns[:limit]
