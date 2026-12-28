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
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from app.config import settings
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
    signals_of,
    prepare,
    reasons_for,
)

logger = logging.getLogger(__name__)

REPORTED_KEY = "product_source_scan_reported"
MAX_LINES = 10
_LOCK_KEY = 3977

# A product list in one line names this many, then counts the rest.
MAX_PRODUCTS_NAMED = 3

_HOW = {NAME: "בשם", INSTAGRAM: "באינסטגרם", WEBSITE: "באתר", PHONE: "בטלפון"}


@dataclass
class Case:
    """`seller` seems to sell what `maker` makes. One case per pair, whatever
    showed it: its products, its description, or `maker`'s «נמכר גם דרך»."""

    seller_id: UUID
    seller: str
    maker_id: UUID
    maker: str
    products: list[str] = field(default_factory=list)
    reasons: set[str] = field(default_factory=set)
    in_description: bool = False
    in_partner_list: bool = False

    @property
    def key(self) -> str:
        return f"{self.seller_id}:{self.maker_id}"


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
        Producer.id,
        Producer.name,
        Producer.slug,
        Producer.description,
        Producer.partner_stores,
        Producer.phone,
        Producer.secondary_phone,
        Producer.instagram,
        Producer.website,
    ).filter(Producer.is_test.is_(False))
    return [r for r in rows if r.id not in test_owned]


def _same_business(a: SourceSignals, b: SourceSignals) -> bool:
    """Two pages that share a phone, an Instagram or a website are one
    business to the identity scan (MEH-4089), which reports them; here each
    would name the other in every product that carries its own phone."""
    return bool(
        a.phones & b.phones
        or (a.instagram and a.instagram == b.instagram)
        or (a.website and a.website == b.website)
    )


_Pairs = dict[tuple[UUID, UUID], Case]


def _case(
    cases: _Pairs, own: dict[UUID, SourceSignals], seller: Any, maker: SourceSignals
) -> Case | None:
    """The (seller, maker) case, made on first use; None for a business and
    itself, or for two pages of one business."""
    if seller is None or seller.id == maker.producer_id:
        return None
    if _same_business(own[seller.id], maker):
        return None
    pair = (seller.id, maker.producer_id)
    if pair not in cases:
        cases[pair] = Case(
            seller.id, str(seller.name or ""), maker.producer_id, maker.name
        )
    return cases[pair]


def find_cases(db: Session) -> list[Case]:
    sources = live_sources(db)
    shops: dict[UUID, Any] = {r.id: r for r in _scanned(db)}
    own = {pid: signals_of(r) for pid, r in shops.items()}
    by_id = {s.producer_id: s for s in sources}
    cases: _Pairs = {}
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
        c = _case(cases, own, shops[owner[s.product_id]], by_id[s.source_id])
        if c is not None:
            c.products.append(s.product_name)
            c.reasons.update(s.reasons)
    for shop in sorted(shops.values(), key=lambda r: str(r.id)):
        _page_cases(cases, own, shop, shops, sources)
    return sorted(cases.values(), key=lambda c: c.key)


def _page_cases(
    cases: _Pairs,
    own: dict[UUID, SourceSignals],
    shop: Any,
    shops: dict[UUID, Any],
    sources: list[SourceSignals],
) -> None:
    description = prepare(str(shop.description or ""))
    stores = prepare(" · ".join(shop.partner_stores or []))
    # «נמכר גם דרך» names a store that sells this business's goods: the store
    # is the seller, and only a live maker can be linked to. A partner store
    # is named, never a phone or a handle.
    as_maker = next((s for s in sources if s.producer_id == shop.id), None)
    for source in sources:
        reasons = reasons_for(description, source)
        c = _case(cases, own, shop, source) if reasons else None
        if c is not None:
            c.in_description = True
            c.reasons.update(reasons)
        if as_maker and stores and NAME in reasons_for(stores, source):
            c = _case(cases, own, shops.get(source.producer_id), as_maker)
            if c is not None:
                c.in_partner_list = True


def _digest_name(value: str) -> str:
    # Every name was typed outside Mehamakor: flattened so a crafted value
    # cannot add a line (as identity_nightly_scan._pair_line).
    return _sanitize_wa_param(value) or "ללא שם"


def case_line(c: Case) -> str:
    seller, maker = _digest_name(c.seller), _digest_name(c.maker)
    how = ", ".join(
        _HOW[r] for r in (NAME, INSTAGRAM, WEBSITE, PHONE) if r in c.reasons
    )
    seen: list[str] = []
    if c.products:
        products = sorted(c.products)
        named = ", ".join(f"«{_digest_name(p)}»" for p in products[:MAX_PRODUCTS_NAMED])
        more = len(c.products) - MAX_PRODUCTS_NAMED
        if len(c.products) == 1:
            seen.append(f"המוצר {named} מזכיר את {maker}")
        else:
            rest = f" ועוד {more}" if more > 0 else ""
            seen.append(f"המוצרים {named}{rest} מזכירים את {maker}")
    if c.in_description:
        seen.append(f"התיאור של {seller} מזכיר את {maker}")
    if c.in_partner_list:
        seen.append(f"{maker} כתב ב«נמכר גם דרך» את {seller}")
    evidence = "; ".join(seen) + (f" ({how})" if how and not c.in_partner_list else "")
    return (
        f"כדאי לבדוק אם {seller} מוכר מוצרים של {maker}: {evidence}. "
        f"אם כן, אפשר לקשר אותם בשורה «מבית» בעמוד העריכה של {seller}."
    )


def digest_lines(cases: list[Case]) -> list[str]:
    lines = [case_line(c) for c in cases[:MAX_LINES]]
    extra = len(cases) - MAX_LINES
    if extra > 0:
        lines.append(
            f"ועוד {extra} עסקים שאולי מוכרים מוצרים של עסק אחר באתר. "
            "יופיעו כאן בימים הבאים."
        )
    return lines


def run_product_source_scan(db: Session) -> int:
    """Queue the cases not reported before; returns how many lines named.

    Only the cases named tonight are saved as reported (with the earlier ones
    still current), so the ones counted under «ועוד» are named on the next
    nights. A case that was fixed (linked, edited) drops out and is reported
    again if it comes back. No ADMIN_EMAIL → nothing is queued or saved. A
    second process that finds the lock taken does nothing."""
    with scan_lock(db, _LOCK_KEY) as held:
        if not held:
            logger.info("[MEH-3977] product source scan already running — skipped")
            return 0
        return _scan(db)


def _scan(db: Session) -> int:
    if not settings.admin_email:
        logger.warning("[MEH-3977] ADMIN_EMAIL not set — product source scan skipped")
        return 0
    cases = find_cases(db)
    current = {c.key for c in cases}
    reported = read_reported(db, REPORTED_KEY) & current
    new = [c for c in cases if c.key not in reported]
    for line in digest_lines(new):
        admin_digest.defer_in(db, admin_digest.CHECK, line)
    named = new[:MAX_LINES]
    save_reported(db, REPORTED_KEY, reported | {c.key for c in named})
    if new:
        logger.info(
            "[MEH-3977] product source scan queued %d case(s), %d new in all",
            len(named),
            len(new),
        )
    return len(named)
