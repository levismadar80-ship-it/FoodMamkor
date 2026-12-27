"""
Module:   copy_live_businesses
Purpose:  Fill staging with a copy of the businesses published on the live
          site, so a screen is checked against real menus, prices, texts and
          delivery lists and not only against the demo rows.
Touches:  READS the live site's public API (GET only, no sign-in, records no
          view). WRITES staging's producers / producer_categories /
          producer_locations / delivery_areas / products / product_variants /
          product_option_groups / product_option_links.
Does NOT: touch production (_assert_not_production). Does NOT copy contact
          details, owner material, reviews, orders, customers or drafts: the
          closed list is _live_copy_fields.py. Does NOT upload or link the
          business's photos, it reuses the demo ones. Never fails the reset
          that runs it: with no answer from the live site staging keeps its
          demo businesses, and scripts/ops/staging_data_age.py reports it.
Related:  scripts/reset_staging.py SEED_CHAIN (last step) ·
          scripts/_seed_type_demos_data.py (the photos) ·
          tests/test_meh4878_live_copies.py · docs/SEED_COVERAGE.md
History:  MEH-4878 (creation; Sapir 27/12/2026 «מאשרת»).

Every row gets a NEW id: staging and the live site share one photo cloud, and
an owner photo uploads to a slot named after the business id.

Run (staging: by the weekly reset; local, only when asked for):
    python backend/scripts/copy_live_businesses.py --local
Idempotent: a copy whose slug exists is left as it is.
"""

import argparse
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import uuid
from collections.abc import Callable
from datetime import date, datetime
from typing import Any

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from sqlalchemy import Date, DateTime  # noqa: E402  # after the sys.path shim
from sqlalchemy.orm import Session  # noqa: E402
from sqlalchemy.types import TypeDecorator  # noqa: E402

from app.database import SessionLocal, engine  # noqa: E402
from app.models import Category, Producer, ProducerCategory, Product  # noqa: E402
from app.models.catalog import (  # noqa: E402
    DeliveryArea,
    ProducerLocation,
    ProductOptionGroup,
    ProductOptionLink,
    ProductVariant,
)
from scripts import _seed_type_demos_data as photos  # noqa: E402
from scripts._live_copy_fields import (  # noqa: E402
    COPIED,
    HANDLE_FIELDS,
    PHONE_FIELDS,
)
from scripts.seed_demo_producers import _assert_not_production  # noqa: E402

LIVE_API = "https://mehamakor.co.il/api"
SLUG_SUFFIX = "-copy"
SLUG_MAX = 100
# check_no_demo_data.py finds a row by «DEMO» in admin_notes.
ADMIN_NOTE = "DEMO BUSINESS — MEH-4878 copy of a published business. STAGING ONLY."

PAGE_SIZE = 100
MAX_PAGES = 20
TIMEOUT_S = 20
# The live API allows 120 reads a minute from one address.
PAUSE_S = 0.6
# The whole read. reset_staging.py's caller stops everything at 30 minutes.
DEADLINE_S = 5 * 60

FAKE_LINK = "https://example.com/"
FAKE_OWNER = "ישראלה ישראלי"
_BREADS = (photos.BREAD, photos.SOURDOUGH, photos.SPELT, photos.CHALLAH)
_CATEGORY_PHOTOS: dict[str, tuple[str, ...]] = {
    "bread": _BREADS,
    "cakes-desserts": (photos.COOKIES, photos.CHALLAH),
    "chocolate": (photos.COOKIES,),
    "dairy": (photos.CHEESE, photos.DAIRY),
    "honey": (photos.HONEY,),
    "meat": (photos.BEEF,),
    "veg": (photos.VEG,),
    "fruit": (photos.VEG,),
    "herbs": (photos.VEG,),
}
_OTHER_PHOTOS = (photos.JARS, photos.VEG)
# Fills a gallery to the live page's number of photos.
_GALLERY = (photos.VEG, photos.JARS, photos.HONEY, photos.CHEESE, *_BREADS)

_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_LINK = re.compile(
    r"(?:https?://|www\.)\S+"
    r"|[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*"
    r"\.(?:co\.il|org\.il|com|net|org|me|ee|link|shop|site|store|online|app)"
    r"(?![A-Za-z])(?:/\S*)?",
    re.IGNORECASE,
)
_PHONE = re.compile(
    r"(?<!\d)(?:(?:\+|00)?972[-.\s]?\(?0?\)?|\(?0)(?:\d[-.\s)]{0,2}){7,8}\d(?!\d)"
    r"|(?<!\d)1[-\s]?[5789]00(?:[-\s]?\d){6}(?!\d)"
    r"|(?<!\d)\*\d{4}(?!\d)|(?<!\d)\d{4}\*"
)
_HANDLE = re.compile(r"(?<![\w.])@[\w.]{2,}")
# A shorter or a Hebrew handle is an ordinary word of the text.
_HANDLE_MIN = 6


class LeftoverContact(Exception):
    """A live contact value is still in the copy; that business is skipped."""


# --------------------------------------------------------------- reading


def _get(path: str, **params: Any) -> Any:
    """GET one public JSON answer of the live site."""
    query = f"?{urllib.parse.urlencode(params)}" if params else ""
    req = urllib.request.Request(
        f"{LIVE_API}{path}{query}",
        headers={"Accept": "application/json", "User-Agent": "mehamakor-staging-copy"},
    )
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as resp:  # noqa: S310
        return json.loads(resp.read())


def _slugs(get: Callable[..., Any]) -> list[str]:
    """Every published slug. The listing hides a business on vacation."""
    found: dict[str, None] = {}
    for params in ({}, {"availability_state": "on_vacation"}):
        for page in range(MAX_PAGES):
            rows = get("/producers", limit=PAGE_SIZE, offset=page * PAGE_SIZE, **params)
            found.update(dict.fromkeys(row["slug"] for row in rows if row.get("slug")))
            if len(rows) < PAGE_SIZE:
                break
    return list(found)


def fetch_live(get: Callable[..., Any] = _get) -> list[dict[str, Any]]:
    """The public page of every published business, read before any write."""
    stop_at = time.monotonic() + DEADLINE_S
    pages = []
    slugs = _slugs(get)
    for slug in slugs:
        if time.monotonic() > stop_at:
            print(f"live copies: out of time after {len(pages)} of {len(slugs)}.")
            break
        time.sleep(PAUSE_S)
        try:
            pages.append(get(f"/producers/by-slug/{urllib.parse.quote(slug)}"))
        except (OSError, ValueError) as exc:
            print(f"live copies: a page was not read ({type(exc).__name__}).")
    return pages


# -------------------------------------------------------------- scrubbing


def _contacts(page: dict[str, Any]) -> tuple[set[str], dict[str, str]]:
    """(phone tails, {live value: what the copy says instead}) of the page."""
    phones = [page.get(key) for key in PHONE_FIELDS]
    phones += [loc.get("phone") for loc in page.get("locations") or []]
    tails = {re.sub(r"\D", "", phone)[-8:] for phone in phones if phone}
    handles = {
        str(page[key]).strip().lstrip("@") for key in HANDLE_FIELDS if page.get(key)
    }
    known = {h.casefold(): "" for h in handles if h.isascii() and len(h) >= _HANDLE_MIN}
    # The owner's full name in the business's texts. One that is part of the
    # business's own name stays: the name is what the public knows it by.
    owner = (page.get("contact_name") or "").strip()
    if " " in owner and owner not in page["name"] and page["name"] not in owner:
        known[owner.casefold()] = FAKE_OWNER
    return {tail for tail in tails if len(tail) >= 7}, known


def scrub(value: Any, known: dict[str, str] | None = None) -> Any:
    """`value` with every email, link, phone and handle taken out of its texts."""
    if isinstance(value, list):
        return [scrub(item, known) for item in value]
    if isinstance(value, dict):
        return {scrub(k, known): scrub(v, known) for k, v in value.items()}
    if not isinstance(value, str):
        return value
    text = _EMAIL.sub("demo@example.com", value)
    text = _LINK.sub(lambda m: m[0] if m[0] == "example.com" else "example.com", text)
    text = _PHONE.sub("050-0000000", text)
    text = _HANDLE.sub(lambda m: m[0] if m[0].startswith("@example") else "", text)
    for live, instead in (known or {}).items():
        text = re.sub(re.escape(live), instead, text, flags=re.IGNORECASE)
    return text


def _texts(value: Any) -> list[str]:
    if isinstance(value, dict):
        return [t for pair in value.items() for item in pair for t in _texts(item)]
    if isinstance(value, list | tuple):
        return [t for item in value for t in _texts(item)]
    return [value] if isinstance(value, str) else []


def _refuse_leftovers(
    rows: dict[str, Any], tails: set[str], known: dict[str, str]
) -> None:
    """The last look, over everything about to be written but the public name."""
    for text in _texts({k: v for k, v in rows.items() if k != "name"}):
        digits = re.sub(r"\D", "", text)
        if any(tail in digits for tail in tails):
            raise LeftoverContact("phone")
        if any(handle in text.casefold() for handle in known):
            raise LeftoverContact("handle")


# ----------------------------------------------------------- one business


def _take(model: str, row: dict[str, Any], known: dict[str, str]) -> dict[str, Any]:
    return {k: scrub(row[k], known) for k in COPIED[model] if k in row}


def _cycle(pool: tuple[str, ...], index: int) -> str:
    return pool[index % len(pool)]


def _fake_contacts(page: dict[str, Any], number: int) -> dict[str, Any]:
    """A made-up value for each contact the live page has, so the same buttons
    show; the social links have no made-up twin and stay empty."""
    phone = f"050000{2000 + number:04d}"
    fakes = {
        "phone": phone,
        "secondary_phone": f"050000{6000 + number:04d}",
        "contact_email": f"copy-{number}@example.com",
        "website": FAKE_LINK,
        "external_order_form": f"{FAKE_LINK}order",
        "reservation_url": f"{FAKE_LINK}table",
    }
    out = {key: value for key, value in fakes.items() if page.get(key)}
    column = {
        "whatsapp": "phone",
        "phone": "phone",
        "website": "website",
        "email": "contact_email",
        "external_order": "external_order_form",
        "reservation": "reservation_url",
    }
    method = page.get("primary_contact_method")
    if column.get(method or "") not in out:
        method = "whatsapp"
        out["phone"] = phone
    return {**out, "primary_contact_method": method}


def _products(
    page: dict[str, Any],
    pool: tuple[str, ...],
    known: dict[str, str],
    groups: dict[str, str],
) -> list[dict[str, Any]]:
    out = []
    for index, row in enumerate(page.get("products") or []):
        out.append(
            {
                "columns": {
                    **_take("ProductOut", row, known),
                    "image_url": _cycle(pool, index) if row.get("image_url") else None,
                    "group_id": groups.get(str(row.get("group_id"))),
                },
                "top": bool(row.get("id")) and row["id"] == page.get("top_product_id"),
                "variants": [
                    _take("ProductVariantOut", variant, known)
                    for variant in row.get("variants") or []
                ],
                "option_groups": [
                    {
                        "key": str(group["id"]),
                        "columns": _take("ProductOptionGroupOut", group, known),
                        "options": [
                            {
                                "id": str(uuid.uuid4()),
                                **_take("ProductOptionOut", option, known),
                            }
                            for option in group.get("options") or []
                        ],
                    }
                    for group in row.get("option_groups") or []
                ],
            }
        )
    return out


def copy_of(page: dict[str, Any], number: int) -> dict[str, Any]:
    """The rows of one copy, as plain values: no database, no network."""
    tails, known = _contacts(page)
    slugs = [c["slug"] for c in page.get("categories") or []]
    pool = next(
        (_CATEGORY_PHOTOS[s] for s in slugs if s in _CATEGORY_PHOTOS), _OTHER_PHOTOS
    )
    gallery = list(dict.fromkeys((*pool, *_GALLERY)))
    groups = {str(g["id"]): str(uuid.uuid4()) for g in page.get("product_groups") or []}
    copy = {
        "name": scrub(page["name"]),
        "columns": {
            **_take("ProducerDetailOut", page, known),
            **_fake_contacts(page, number),
            "top_product_name": scrub(page.get("top_product_name"), known),
            # The «מוצהר» badge is worked out from the date of the declaration.
            "declared_at": page.get("created_at")
            if page.get("verification_tier") == "declared"
            else None,
            "images": [
                _cycle(tuple(gallery), i) for i in range(len(page["images"] or []))
            ],
            "product_groups": [
                {"id": groups[str(g["id"])], **_take("ProductGroupOut", g, known)}
                for g in page.get("product_groups") or []
            ]
            or None,
        },
        "categories": slugs,
        "locations": [
            {
                **_take("ProducerLocationOut", loc, known),
                "phone": f"050000{8000 + number:04d}" if loc.get("phone") else None,
                # The answer calls the column «precision». A pin that does not
                # say is shown as an area, never as somebody's door.
                "location_precision": loc.get("precision") or "approximate",
            }
            for loc in page.get("locations") or []
        ],
        "delivery_areas": [
            _take("DeliveryAreaOut", area, known)
            for area in page.get("delivery_areas") or []
        ],
        "products": _products(page, pool, known, groups),
    }
    # The name stays what the public knows, even where it is also the handle.
    copy["columns"].pop("name", None)
    if not copy["name"].strip():
        raise ValueError("no name")
    _refuse_leftovers(copy, tails, known)
    return copy


# -------------------------------------------------------------- writing


def _typed(model: type, values: dict[str, Any]) -> dict[str, Any]:
    """The JSON answer's date strings as the dates their columns take."""
    out = {}
    for key, value in values.items():
        kind = model.__table__.columns[key].type
        kind = kind.impl if isinstance(kind, TypeDecorator) else kind
        if isinstance(value, str) and isinstance(kind, DateTime):
            value = datetime.fromisoformat(value)
        elif isinstance(value, str) and isinstance(kind, Date):
            value = date.fromisoformat(value)
        out[key] = value
    return out


def _add_products(db: Session, producer: Producer, rows: list[dict[str, Any]]) -> None:
    option_groups: dict[str, uuid.UUID] = {}
    for row in rows:
        product = Product(producer_id=producer.id, **_typed(Product, row["columns"]))
        db.add(product)
        db.flush()
        if row["top"]:
            producer.top_product_id = product.id
            producer.top_product_name = product.name
        for position, variant in enumerate(row["variants"]):
            db.add(ProductVariant(product_id=product.id, position=position, **variant))
        for position, group in enumerate(row["option_groups"]):
            # One group belongs to the business and is shared by its dishes.
            if group["key"] not in option_groups:
                new = ProductOptionGroup(
                    producer_id=producer.id,
                    position=len(option_groups),
                    options=group["options"],
                    **group["columns"],
                )
                db.add(new)
                db.flush()
                option_groups[group["key"]] = new.id
            db.add(
                ProductOptionLink(
                    product_id=product.id,
                    group_id=option_groups[group["key"]],
                    position=position,
                )
            )


def _add(
    db: Session, slug: str, copy: dict[str, Any], categories: dict[str, int]
) -> None:
    producer = Producer(
        slug=slug,
        name=copy["name"],
        status="approved",
        admin_notes=ADMIN_NOTE,
        **_typed(Producer, copy["columns"]),
    )
    db.add(producer)
    db.flush()
    known = [s for s in copy["categories"] if s in categories]
    if len(known) < len(copy["categories"]):
        print("live copies: a category of the live site is not on this one.")
    for position, name in enumerate(known):
        db.add(
            ProducerCategory(
                producer_id=producer.id, category_id=categories[name], position=position
            )
        )
    for row in copy["locations"]:
        db.add(ProducerLocation(producer_id=producer.id, **row))
    for row in copy["delivery_areas"]:
        db.add(DeliveryArea(producer_id=producer.id, **row))
    _add_products(db, producer, copy["products"])
    db.flush()


def copy_slug(slug: str) -> str:
    return f"{slug[: SLUG_MAX - len(SLUG_SUFFIX)]}{SLUG_SUFFIX}"


def write_copies(db: Session, pages: list[dict[str, Any]]) -> tuple[int, int]:
    """Write one copy per page. Returns (written, skipped as unusable). One bad
    business is rolled back alone and the rest go in."""
    categories = {row.slug: row.id for row in db.query(Category).all()}
    existing = {slug for (slug,) in db.query(Producer.slug).all()}
    written = failed = 0
    for number, page in enumerate(pages):
        try:
            slug = copy_slug(page["slug"])
            if slug in existing:
                continue
            copy = copy_of(page, number)
            with db.begin_nested():
                _add(db, slug, copy, categories)
        except Exception as exc:  # noqa: BLE001 - the message may hold live values
            failed += 1
            print(f"live copies: business {number + 1} skipped ({type(exc).__name__}).")
            continue
        existing.add(slug)
        written += 1
    db.commit()
    return written, failed


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument(
        "--local", action="store_true", help="also run on a local database"
    )
    args = parser.parse_args(argv)
    _assert_not_production()
    if (engine.url.host or "").lower() in ("localhost", "127.0.0.1") and not args.local:
        # A PR's E2E run must not change with the live site.
        print("live copies: skipped on a local database (--local runs it).")
        return
    try:
        pages = fetch_live()
    except Exception as exc:  # noqa: BLE001 - the reset goes on with its demo rows
        print(
            f"live copies: NONE, the live site did not answer ({type(exc).__name__})."
        )
        return
    db = SessionLocal()
    try:
        written, failed = write_copies(db, pages)
        print(f"live copies: wrote {written} of {len(pages)}, {failed} skipped.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
