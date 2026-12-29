# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4590 PR)
"""
Module:   menu_match
Purpose:  Compare the rows a menu read returned with the business: which are
          delivery or pickup rows and not products, and which look like a
          product already on her page.
Touches:  products (read only).
Does NOT: save, or decide for the owner — a close name is a question on the
          review screen (components/MenuRowMatch.jsx), never a merge.
Related:  routers/menu_import.py (read) · services/menu_reader.py (the rows) ·
          services/product_import.py:_name_key (the duplicate rule publish uses)
History:  MEH-4590 (creation)
"""

from __future__ import annotations

import re
from difflib import SequenceMatcher
from typing import Any

from sqlalchemy.orm import Session, selectinload

from app.data.cities import ISRAEL_CITIES, canonical_city, city_key
from app.models import Product
from app.schemas.menu_import import MenuDeliveryRow, MenuExisting, MenuRow
from app.services.owner_products import not_owner_removed  # ADR-044 §7
from app.services.product_import import _name_key

# «משלוח לגדרה», «משלוחים לרחובות», «איסוף עצמי מ…» open a catalog's delivery
# rows. «משלוח מנות» (a Purim basket) is a product, and so is a name that only
# mentions delivery further on («מארז פיקניק כולל משלוח»).
_DELIVERY = re.compile(
    r"^(?:(?:דמי\s+|עלות\s+)?משלוח(?:ים)?(?!\s*מנות)|איסוף)(?=[\s\-–:/]|$)"
)
# After a bare «משלוח»: nothing, a place or a reach («לישובי גדרות», «עד הבית»,
# «בתוך העיר», «חינם»). Anything else («משלוח מתוק», «משלוח פינוק ליולדת») is a
# gift box, and stays a product unless it names a town.
_REACH = re.compile(
    r"^[\s\-–:/]*(?:$|[לב\d]|עד\s|חינם|אזור|איזור|כל\s|ארצי|יי?שובי|סביבת|צפון|דרום|מרכז)"
)
_CITY_KEYS = frozenset(city_key(c) for c in ISRAEL_CITIES)
_SPLIT = re.compile(r"(?:(?<!\s)\s+)?(?:[/,|+()]|\s[-–]\s)\s*")


def _known_city(text: str) -> str | None:
    """The official spelling, or None for a name the city list does not have
    («ישובי גדרות»): the owner picks those, we never store a guess."""
    city = canonical_city(text)
    return city if city and city_key(city) in _CITY_KEYS else None


def _is_delivery(name: str) -> bool:
    found = _DELIVERY.match(name)
    if not found:
        return False
    if not found.group().startswith("משלוח"):
        return True
    return bool(_REACH.match(name[found.end() :]) or _delivery_cities(name))


def _delivery_cities(name: str) -> list[str]:
    found: list[str] = []
    for part in _SPLIT.split(_DELIVERY.sub("", name)):
        words = part.strip(" -–:").split()
        # Longest run first: «ראשון לציון» before a town inside it. A run may
        # start with ל («לגדרה») or ו («וגדרה»); what follows the last town
        # («וישובים בסביבה») matches nothing and is left out.
        i = 0
        while i < len(words):
            for j in range(len(words), i, -1):
                text = " ".join(words[i:j])
                city = _known_city(text) or (
                    _known_city(text[1:]) if text[0] in "לו" else None
                )
                if city:
                    if city not in found:
                        found.append(city)
                    i = j - 1
                    break
            i += 1
    return found


def split_delivery(rows: list[MenuRow]) -> tuple[list[MenuRow], list[MenuDeliveryRow]]:
    """(products, delivery rows), each in the menu's order."""
    products: list[MenuRow] = []
    delivery: list[MenuDeliveryRow] = []
    for row in rows:
        if not _is_delivery(row.name):
            products.append(row)
            continue
        pickup = row.name.startswith("איסוף")
        delivery.append(
            MenuDeliveryRow(
                name=row.name,
                fee=row.price_min,
                pickup=pickup,
                cities=[] if pickup else _delivery_cities(row.name),
            )
        )
    return products, delivery


_CLOSE = 0.8
_WORD = re.compile(r"[^\W\d_]+|\d+(?:\.\d+)?")


def _close(a: str, b: str) -> bool:
    """The same words up to order, punctuation and a typo. Numbers must be
    equal («מגש 10» is not «מגש 40»), and one word more or less is another
    product («לחם מחמצת» / «לחם מחמצת כוסמין»)."""
    left, right = (
        sorted(_WORD.findall(a.casefold())),
        sorted(_WORD.findall(b.casefold())),
    )
    if not left or len(left) != len(right):
        return False
    rest = list(right)
    for word in left:
        if word in rest:
            rest.remove(word)
            continue
        near = [
            w
            for w in rest
            if not (w[0].isdigit() or word[0].isdigit())
            and SequenceMatcher(None, word, w).ratio() >= _CLOSE
        ]
        if not near:
            return False
        rest.remove(near[0])
    return True


def _existing_product(row: MenuRow, product: Any, same: bool) -> MenuExisting:
    return MenuExisting(
        id=product.id,
        name=product.name,
        price_min=product.price_min,
        price_max=product.price_max,
        same_name=same,
        # A draft is the admin's until approved (MEH-2312): not hers to update.
        can_update=not (product.is_draft or product.variants or row.variants),
    )


def mark_existing(db: Session, producer_id: object, rows: list[MenuRow]) -> None:
    """Set `existing` on each row that has, or nearly has, the name of a
    product the business already holds."""
    products = (
        db.query(Product)
        .options(selectinload(Product.variants))
        .filter(Product.producer_id == producer_id, not_owner_removed())
        .all()
    )
    by_key = {_name_key(str(p.name)): p for p in products}
    in_menu = {_name_key(r.name) for r in rows}
    for row in rows:
        same = by_key.get(_name_key(row.name))
        if same is not None:
            row.existing = _existing_product(row, same, True)
            continue
        # A product the menu also lists under its exact name is that row's.
        near = next(
            (
                p
                for key, p in by_key.items()
                if key not in in_menu
                and not p.is_draft
                and _close(row.name, str(p.name))
            ),
            None,
        )
        if near is not None:
            row.existing = _existing_product(row, near, False)
