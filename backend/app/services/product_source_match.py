"""
Module:   product_source_match
Purpose:  Find products that look like another business's: the product's
          name, description or ingredients name a live business on the site
          by its name, Instagram, website or phone. Each hit is a suggestion
          for «מבית», never a link made on its own.
Touches:  reads producers and products only.
Does NOT: write anything (the admin links through
          routers/admin_product_organize.py; the nightly scan reports);
          decide who may be a source (services/product_source.py, the same
          live rule is applied here so a suggestion can always be accepted).
Related:  services/business_identity.py:131-210 (the instagram / website /
          phone keys reused here) · services/producer_listing.py:126
          (is_business, the live rule).
History:  MEH-3977 (creation, Sapir 03/12/2026: catch a shop selling another
          business's product in advance, not by chance).
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import Producer, Product
from app.services.business_identity import instagram_key, real_phone, website_key
from app.services.producer_listing import is_business

NAME = "name"
INSTAGRAM = "instagram"
WEBSITE = "website"
PHONE = "phone"

# A part of a business name shorter than this (letters only) is too generic
# to look for in free text: «משק», «חווה», «Bio».
MIN_NAME_LETTERS = 5
# Names are split on these: «משק בורוכוב – אילן הלולן» is looked for as
# «משק בורוכוב» and as «אילן הלולן», since a shop writes one or the other.
_NAME_SPLIT = re.compile(r"\s[-–—|·]\s|[()\[\],/]")
_NON_WORD = re.compile(r"[^\w֐-׿]+")
_LETTER = re.compile(r"[a-zא-ת]")
# An Israeli number as people write it: 0 or +972, then 8-9 digits with an
# optional space, dot or dash between them. It starts at a number's own
# start, so «תבנית 12 050-111-2233» still finds the phone (review, MEH-3977).
_PHONE = re.compile(r"(?<![\d+])(?:\+?972[\s.-]?|0)(?:\d[\s.-]?){7,8}\d(?!\d)")
# Hebrew glues up to two prefix letters to a name: «מאילן הלולן», «ובמשק».
_HE_PREFIX = "[והבכלמש]{0,2}"
# Hebrew geresh / gershayim and their ASCII stand-ins vanish before matching,
# so «ג'השאן» and «גהשאן» meet.
_QUOTES = re.compile("[\"'׳״’”]")


@dataclass(frozen=True)
class SourceSignals:
    """What a live business can be recognised by in someone else's text."""

    producer_id: UUID
    name: str
    slug: str
    phrases: tuple[str, ...]
    instagram: str | None
    website: str | None
    phones: frozenset[str]
    # Compiled once per business: the route runs every product against every
    # live business, and re's own cache holds 512 patterns.
    name_re: re.Pattern[str] | None = None
    instagram_re: re.Pattern[str] | None = None
    website_re: re.Pattern[str] | None = None


@dataclass(frozen=True)
class SourceSuggestion:
    product_id: UUID
    product_name: str
    source_id: UUID
    source_name: str
    source_slug: str
    reasons: tuple[str, ...]


def _flatten_words(text: str) -> str:
    """Lowercase, quotes dropped, every non-word run one space, padded so a
    phrase is found only as whole words."""
    flat = _NON_WORD.sub(" ", _QUOTES.sub("", text.lower())).strip()
    return f" {flat} "


def name_phrases(name: str | None) -> tuple[str, ...]:
    """The parts of a business name worth looking for, normalised."""
    out: list[str] = []
    for part in [name or "", *_NAME_SPLIT.split(name or "")]:
        phrase = _flatten_words(part).strip()
        if len(_LETTER.findall(phrase)) >= MIN_NAME_LETTERS and phrase not in out:
            out.append(phrase)
    return tuple(out)


def _phones_in(text: str) -> set[str]:
    return {k for k in (real_phone(m) for m in _PHONE.findall(text)) if k}


def _name_re(phrases: tuple[str, ...]) -> re.Pattern[str] | None:
    if not phrases:
        return None
    return re.compile(f" {_HE_PREFIX}(?:{'|'.join(re.escape(p) for p in phrases)}) ")


def _instagram_re(handle: str | None) -> re.Pattern[str] | None:
    """A handle counts only as one: «@handle» or «instagram.com/handle». A
    bare word would match every business named «organic» or «eggs»."""
    if not handle:
        return None
    return re.compile(
        rf"(?:(?<![\w.])@|instagram\.com/){re.escape(handle)}(?![\w]|\.\w)"
    )


def _website_re(site: str | None) -> re.Pattern[str] | None:
    """The host (or platform path) as a whole: «milan-eggs.co.il» and
    «mypips.app/sandraperot» are not «ilan-eggs.co.il» or «mypips.app/sandra»."""
    if not site:
        return None
    return re.compile(rf"(?<![\w.-])(?:www\.)?{re.escape(site)}(?![\w-]|\.\w)")


def signals_of(row: Any) -> SourceSignals:
    phones = {real_phone(row.phone), real_phone(getattr(row, "secondary_phone", None))}
    phrases = name_phrases(row.name)
    instagram = instagram_key(row.instagram)
    website = website_key(row.website)
    return SourceSignals(
        producer_id=row.id,
        name=str(row.name or ""),
        slug=str(row.slug or ""),
        phrases=phrases,
        instagram=instagram,
        website=website,
        phones=frozenset(p for p in phones if p),
        name_re=_name_re(phrases),
        instagram_re=_instagram_re(instagram),
        website_re=_website_re(website),
    )


@dataclass(frozen=True)
class PreparedText:
    """A text read once (flattened, lowercased, its phones found), then held
    against every live business: the scan runs every product of every
    business against all of them (MEH-3977, measured 97 s unprepared at
    5,000 products × 1,000 businesses)."""

    normed: str
    raw: str
    phones: frozenset[str]


def prepare(text: str) -> PreparedText | None:
    if not text.strip():
        return None
    return PreparedText(_flatten_words(text), text.lower(), frozenset(_phones_in(text)))


def reasons_for(
    prepared: PreparedText | None, source: SourceSignals
) -> tuple[str, ...]:
    """Why a prepared text seems to name `source` (empty: it does not)."""
    if prepared is None:
        return ()
    normed, raw = prepared.normed, prepared.raw
    reasons: list[str] = []
    # A substring test first: most businesses are not in most texts.
    if source.name_re and any(p in normed for p in source.phrases):
        if source.name_re.search(normed):
            reasons.append(NAME)
    if source.instagram_re and source.instagram and source.instagram in raw:
        if source.instagram_re.search(raw):
            reasons.append(INSTAGRAM)
    if source.website_re and source.website and source.website in raw:
        if source.website_re.search(raw):
            reasons.append(WEBSITE)
    if source.phones & prepared.phones:
        reasons.append(PHONE)
    return tuple(reasons)


def reasons_in(text: str, source: SourceSignals) -> tuple[str, ...]:
    """Why `text` seems to name `source` (empty: it does not)."""
    return reasons_for(prepare(text), source)


def product_text(product: Any) -> str:
    return "\n".join(
        str(v or "") for v in (product.name, product.description, product.ingredients)
    )


def live_sources(db: Session) -> list[SourceSignals]:
    """Every business a product may link to (the rule of product_source)."""
    rows = (
        db.query(
            Producer.id,
            Producer.name,
            Producer.slug,
            Producer.phone,
            Producer.secondary_phone,
            Producer.instagram,
            Producer.website,
        )
        .filter(is_business())
        .filter(Producer.slug.isnot(None), Producer.slug != "")
    )
    return [signals_of(r) for r in rows]


def match_products(
    products: Iterable[Any], sources: list[SourceSignals]
) -> list[SourceSuggestion]:
    """Unlinked products that name a live business other than their own."""
    out: list[SourceSuggestion] = []
    for product in products:
        if product.source_producer_id is not None:
            continue
        prepared = prepare(product_text(product))
        if prepared is None:
            continue
        for source in sources:
            if source.producer_id == product.producer_id:
                continue
            reasons = reasons_for(prepared, source)
            if reasons:
                out.append(
                    SourceSuggestion(
                        product_id=product.id,
                        product_name=str(product.name or ""),
                        source_id=source.producer_id,
                        source_name=source.name,
                        source_slug=source.slug,
                        reasons=reasons,
                    )
                )
    return out


def suggestions_for(db: Session, producer_id: UUID) -> list[SourceSuggestion]:
    """One business's products, drafts included (a draft is where a page is
    built), against every live business."""
    products = db.query(Product).filter(Product.producer_id == producer_id).all()
    return match_products(products, live_sources(db))
