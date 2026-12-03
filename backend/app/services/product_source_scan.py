"""
Module:   product_source_scan
Purpose:  Once a night, find where one business on the site seems to sell
          another's products, and put each case not reported before in the
          admin's 08:00 digest («כדאי לבדוק»): a product that names a live
          business, a business description that names one, and a live
          business listed in someone's «נמכר גם דרך».
Touches:  reads producers and products; reads and writes one admin_settings
          row (REPORTED_KEY, through services/nightly_reported.py); queues digest lines in email_outbox through
          admin_digest.defer_in (staging sends nothing, MEH-4146).
Does NOT: link anything (the admin does, with «אולי מבית:» on the edit page,
          services/product_source_match.py); decide what «names a business»
          means (product_source_match.reasons_for is the one rule); hold the
          scheduler (app.startup runs it after the identity scan).
Related:  services/identity_nightly_scan.py (the same job shape: reported
          list, advisory lock, digest lines) · services/admin_digest.py.
History:  MEH-3977 (creation, Sapir 03/12/2026: catch it in advance, not by
          chance).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import Producer, Product, User
from app.services import admin_digest
from app.services.auth_notifications import _sanitize_wa_param
from app.services.nightly_reported import read_reported, save_reported, scan_lock
from app.services.product_source_match import (
    INSTAGRAM,
    NAME,
    PHONE,
    WEBSITE,
    SourceSignals,
    live_sources,
    match_products,
    prepare,
    reasons_for,
)

logger = logging.getLogger(__name__)

REPORTED_KEY = "product_source_scan_reported"
MAX_LINES = 10
_LOCK_KEY = 3977

PRODUCT = "product"
DESCRIPTION = "description"
PARTNER = "partner"

_HOW = {NAME: "בשם", INSTAGRAM: "באינסטגרם", WEBSITE: "באתר", PHONE: "בטלפון"}


@dataclass(frozen=True)
class Hit:
    """`shop` seems to sell something of `source`'s; `kind` says where it showed."""

    kind: str
    subject_id: UUID  # the product (PRODUCT) or the business (DESCRIPTION, PARTNER)
    shop: str
    product: str
    source: str
    reasons: tuple[str, ...]
    source_id: UUID

    @property
    def key(self) -> str:
        return f"{self.kind}:{self.subject_id}:{self.source_id}"


def _scanned(db: Session) -> list[Any]:
    """Every business that is not a test row or owned by a test account,
    any status: a draft is where a page is built."""
    test_owned = {
        pid
        for (pid,) in db.query(User.producer_id).filter(
            User.producer_id.isnot(None), User.is_test.is_(True)
        )
    }
    rows = db.query(
        Producer.id, Producer.name, Producer.description, Producer.partner_stores
    ).filter(Producer.is_test.is_(False))
    return [r for r in rows if r.id not in test_owned]


def find_hits(db: Session) -> list[Hit]:
    sources = live_sources(db)
    by_id = {s.producer_id: s for s in sources}
    shops = {r.id: r for r in _scanned(db)}
    hits: list[Hit] = []
    products = (
        db.query(Product)
        .filter(Product.producer_id.in_(list(shops)))
        .order_by(Product.producer_id, Product.id)
        .all()
        if shops
        else []
    )
    owner: dict[Any, Any] = {p.id: p.producer_id for p in products}
    for s in match_products(products, sources):
        shop = owner[s.product_id]
        hits.append(
            Hit(
                PRODUCT,
                s.product_id,
                str(shops[shop].name or ""),
                s.product_name,
                s.source_name,
                s.reasons,
                s.source_id,
            )
        )
    for shop in sorted(shops.values(), key=lambda r: str(r.id)):
        hits.extend(_shop_hits(shop, sources, by_id))
    return hits


def _shop_hits(
    shop: Any, sources: list[SourceSignals], by_id: dict[UUID, SourceSignals]
) -> list[Hit]:
    out: list[Hit] = []
    description = prepare(str(shop.description or ""))
    stores = prepare(" · ".join(shop.partner_stores or []))
    for source in sources:
        if source.producer_id == shop.id:
            continue
        reasons = reasons_for(description, source)
        if reasons:
            out.append(
                Hit(
                    DESCRIPTION,
                    shop.id,
                    str(shop.name or ""),
                    "",
                    source.name,
                    reasons,
                    source.producer_id,
                )
            )
        # A partner store is named, never a phone or a handle: the name only.
        if stores and NAME in reasons_for(stores, source):
            out.append(
                Hit(
                    PARTNER,
                    shop.id,
                    str(shop.name or ""),
                    "",
                    source.name,
                    (NAME,),
                    source.producer_id,
                )
            )
    return out


def _digest_name(value: str) -> str:
    # Every name was typed outside Mehamakor: flattened so a crafted value
    # cannot add a line (as identity_nightly_scan._pair_line).
    return _sanitize_wa_param(value) or "ללא שם"


def hit_line(h: Hit) -> str:
    how = ", ".join(_HOW.get(r, r) for r in h.reasons)
    shop, source = _digest_name(h.shop), _digest_name(h.source)
    if h.kind == PRODUCT:
        return (
            f"אולי מבית {source}: המוצר «{_digest_name(h.product)}» של {shop} מזכיר "
            f"את {source} ({how}). אפשר לקשר בעמוד העריכה של {shop}."
        )
    if h.kind == DESCRIPTION:
        return (
            f"אולי מבית {source}: התיאור של {shop} מזכיר את {source} ({how}). "
            f"כדאי לבדוק אם {shop} מוכר מוצרים של {source}."
        )
    return (
        f"אולי מבית {shop}: {source} מופיע ב«נמכר גם דרך» של {shop}. "
        f"כדאי לבדוק את המוצרים של {source} בעמוד העריכה שלו."
    )


def digest_lines(hits: list[Hit]) -> list[str]:
    lines = [hit_line(h) for h in hits[:MAX_LINES]]
    extra = len(hits) - MAX_LINES
    if extra > 0:
        lines.append(f"אולי מבית: ועוד {extra} מקרים.")
    return lines


def run_product_source_scan(db: Session) -> int:
    """Queue the cases not reported before; returns how many. The saved list
    becomes tonight's cases, so a case that was fixed (linked, edited) drops
    out and is reported again if it comes back. A second process that finds
    the lock taken does nothing."""
    with scan_lock(db, _LOCK_KEY) as held:
        if not held:
            logger.info("[MEH-3977] product source scan already running — skipped")
            return 0
        return _scan(db)


def _scan(db: Session) -> int:
    hits = find_hits(db)
    current = {h.key for h in hits}
    reported = read_reported(db, REPORTED_KEY)
    new = [h for h in hits if h.key not in reported]
    for line in digest_lines(new):
        admin_digest.defer_in(db, admin_digest.CHECK, line)
    save_reported(db, REPORTED_KEY, current)
    if new:
        logger.info("[MEH-3977] product source scan queued %d case(s)", len(new))
    return len(new)
