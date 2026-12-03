# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3977 PR)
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
# Digits written with spaces or dashes between them are one number.
_DIGIT_GAP = re.compile(r"(?<=\d)[\s.-](?=\d)")
_DIGIT_RUN = re.compile(r"\+?\d{8,14}")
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
    joined = _DIGIT_GAP.sub("", text)
    return {k for k in (real_phone(m) for m in _DIGIT_RUN.findall(joined)) if k}


def signals_of(row: Any) -> SourceSignals:
    phones = {real_phone(row.phone), real_phone(getattr(row, "secondary_phone", None))}
    return SourceSignals(
        producer_id=row.id,
        name=str(row.name or ""),
        slug=str(row.slug or ""),
        phrases=name_phrases(row.name),
        instagram=instagram_key(row.instagram),
        website=website_key(row.website),
        phones=frozenset(p for p in phones if p),
    )


def reasons_in(text: str, source: SourceSignals) -> tuple[str, ...]:
    """Why `text` seems to name `source` (empty: it does not)."""
    if not text.strip():
        return ()
    normed = _flatten_words(text)
    raw = text.lower()
    reasons: list[str] = []
    if any(re.search(rf" {_HE_PREFIX}{re.escape(p)} ", normed) for p in source.phrases):
        reasons.append(NAME)
    if source.instagram and re.search(
        rf"(?<![\w.]){re.escape(source.instagram)}(?![\w])", raw
    ):
        reasons.append(INSTAGRAM)
    if source.website and source.website in raw:
        reasons.append(WEBSITE)
    if source.phones & _phones_in(text):
        reasons.append(PHONE)
    return tuple(reasons)


def product_text(product: Any) -> str:
    return "\n".join(
        str(v or "") for v in (product.name, product.description, product.ingredients)
    )


def live_sources(db: Session) -> list[SourceSignals]:
    """Every business a product may link to (the rule of product_source)."""
    rows = db.query(Producer).filter(is_business()).filter(Producer.slug.isnot(None))
    return [signals_of(r) for r in rows]


def match_products(
    products: Iterable[Any], sources: list[SourceSignals]
) -> list[SourceSuggestion]:
    """Unlinked products that name a live business other than their own."""
    out: list[SourceSuggestion] = []
    for product in products:
        if product.source_producer_id is not None:
            continue
        text = product_text(product)
        for source in sources:
            if source.producer_id == product.producer_id:
                continue
            reasons = reasons_in(text, source)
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
