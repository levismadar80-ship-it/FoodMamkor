"""
Module:   mcp_business_out
Purpose:  What an AI agent reads about a business and its products, taken
          from the same payload the business page renders (ProducerDetailOut,
          ProductOut), plus the record of every field of that payload left
          out on purpose and why. A new field on the page fails the parity
          test until it is shown here or listed with a reason.
Touches:  Nothing — pure mapping of an already-built payload.
Does NOT: load the business (mcp_directory.get_business, detail_payload) or
          document the fields for the agent (mcp_output_docs).
Related:  tests/test_meh2109_mcp_parity.py · services/mcp_search_args.py (the
          same rule for the search filters)
History:  MEH-2109 (08/12: the agent saw 4 of 28 product fields and no diet
          marks).
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, TypeVar

from app.diet_tags import DIET_TAGS
from app.market import MARKET
from app.schemas.schemas import DELIVERY_DAYS
from app.services.availability_validation import opening_soon  # MEH-4571
from app.services.store_condition import visits_by_arrangement
from app.utils.money import AGOROT_PER_SHEKEL, agorot_from_shekels
from app.utils.weekdays import DAYS_IN_WEEK, days_of
from app.utils.clock import israel_iso

# MEH-4467: goes wherever a supervising body is named without a checked «כשר».
NO_RABBINATE_NOTE = (
    "A private supervising body. The business has no kashrut certificate from "
    "the Chief Rabbinate."
)

# ---------------------------------------------------------------- business


def diet_marks(card: Any) -> list[str]:
    """The diet codes at least one of its products carries (DIET_TAGS order)."""
    return [t.code for t in DIET_TAGS if getattr(card, f"has_{t.code}_products", False)]


def whole_range(card: Any) -> list[str]:
    """«all» declarations: the whole range is vegan / vegetarian."""
    return [
        k for k in ("vegan", "vegetarian") if getattr(card, f"{k}_scope", None) == "all"
    ]


def offers_now(card: Any) -> list[str]:
    """Which offers it has right now (the map's offer switches)."""
    flags = {
        "rescue_today": card.rescue_today is not None,
        "group_buy": card.has_open_group_buy,
        "event": card.has_upcoming_event,
        "experience": card.has_listed_experience,
    }
    return [k for k, on in flags.items() if on]


_PLAIN_NUMBER = re.compile(r"[0-9]+(?:\.[0-9]+)?")


def _shekel_text(part: str) -> str:
    # The site's canon (frontend/lib/utils.js formatPrice): the grouped number,
    # at most two decimals (rounded half up, as Intl does), then the sign.
    amount = Decimal(part).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    digits = f"{amount:,.2f}".removesuffix(".00")
    return f"{digits}{MARKET.currency_symbol}"


def price_range_text(label: str | None) -> str | None:
    """MEH-4607: the business's price label as the site shows it
    (priceLabelText in frontend/lib/utils.js). A bare number or range gets the
    currency sign after each number (tests/test_meh4607_mcp_card.py has the
    cases); words stay as written; empty is null, as the output docs say."""
    text = (label or "").strip()
    if not text:
        return None
    parts = [p.strip() for p in text.replace("–", "-").split("-")]
    # ASCII digits only, as the site's /^\d+$/; a 100-digit label stays text.
    if len(parts) > 2 or not all(
        _PLAIN_NUMBER.fullmatch(p) and len(p) <= 12 for p in parts
    ):
        return text
    low, high = _shekel_text(parts[0]), _shekel_text(parts[-1])
    return low if low == high else f"{low}–{high}"


def supervision(card: Any) -> dict[str, Any] | None:
    """MEH-4467 «מי משגיח»: the bodies, and the sentence that goes with them."""
    held = card.kashrut_supervision
    if held is None:
        return None
    return {
        "bodies": [body.name for body in held.bodies],
        "kosher": held.kosher_shown,
        "note": None if held.kosher_shown else NO_RABBINATE_NOTE,
    }


def summary_extra(card: Any) -> dict[str, Any]:
    """The marks the search list carries, beside mcp_directory._summary."""
    on_break = card.availability_state == "on_vacation"
    return {
        "diet": diet_marks(card),
        "whole_range": whole_range(card),
        "kashrut_type": card.kashrut_dairy,
        "certificates": list(card.cert_badges),
        "supervision": supervision(card),
        "cuisine": list(card.cuisine_styles),
        "offers": offers_now(card),
        "on_break_until": card.vacation_until.isoformat()
        if on_break and card.vacation_until
        else None,
        # MEH-4571: a break with no return date is «סגור זמנית».
        "temporarily_closed": bool(on_break and not card.vacation_until),
        # MEH-4571: «נפתח בקרוב» — the day it opens, while that is still ahead.
        "opens_on": card.opening_date.isoformat() if opening_soon(card) else None,
        "in_season": card.in_season,
        "grass_fed": card.grass_fed,
        "reservist_owned": card.reservist_owned,
        "price_range": price_range_text(card.price_range),
    }


def _area(a: Any) -> dict[str, Any]:
    return {
        "city": a.city,
        "zone": a.zone_name,
        "days": list(a.delivery_days) or ([a.delivery_day] if a.delivery_day else []),
        "fee": a.delivery_fee,
        "min_order": a.min_order,
        "free_above": a.free_delivery_above,
        "order_by_day": a.order_cutoff_day,
        "order_by_time": a.order_cutoff_time,
        "days_min": a.delivery_days_min,
        "days_max": a.delivery_days_max,
    }


def delivery_extra(detail: Any) -> dict[str, Any]:
    return {
        "fee": detail.delivery_fee,
        "min_order": detail.delivery_min_order,
        "free_above": detail.free_delivery_above,
        "days_min": detail.delivery_days_min,
        "days_max": detail.delivery_days_max,
        "excluded_cities": list(detail.delivery_excluded_cities)[:50],
        "area_details": [_area(a) for a in detail.delivery_areas[:50]],
    }


def _place(loc: Any) -> dict[str, Any]:
    return {
        "kind": loc.kind,
        "label": loc.label,
        "main": loc.is_primary,
        "city": loc.city,
        "opening_hours": loc.opening_hours,
        "pickup_days": loc.pickup_days,
        "order_by_day": loc.order_cutoff_day,
        "order_by_time": loc.order_cutoff_time,
        "note": loc.pickup_note,
    }


def detail_extra(detail: Any, clip: Any) -> dict[str, Any]:
    """The business-page facts get_business adds to the summary."""
    return {
        "gluten_free_kitchen": detail.gluten_free_facility,
        "lactose_free_kitchen": detail.lactose_free_facility,
        "order_hours": detail.order_window,
        "order_days_ahead": detail.order_lead_days,  # MEH-4145
        "special_hours": detail.special_hours,
        # MEH-4821: as on the page and in the chat; the opening hours are not walk-in.
        "visits_by_arrangement": visits_by_arrangement(detail),
        # MEH-4563: a service with hours of its own (a 24/7 self-service fridge).
        "more_hours": detail.extra_hours,
        "payment": detail.payment_info,
        "places": [_place(loc) for loc in detail.locations[:20]],
        "sold_in_stores": list(detail.partner_stores)[:30],
        "external_order_form": detail.external_order_form,
        "reservation_url": detail.reservation_url,  # MEH-4564
        "story": clip(detail.owner_bio, 600),
        "established_year": detail.established_year,
        "video": detail.video.url if detail.video else None,
    }


# ---------------------------------------------------------------- product


def product_diet(p: Any) -> list[str]:
    return [t.code for t in DIET_TAGS if getattr(p, t.column, False)]


def _weekday_names(mask: int | None) -> list[str] | None:
    """Hebrew weekday names, or None when it is made every day."""
    days = days_of(mask)
    return None if len(days) == DAYS_IN_WEEK else [DELIVERY_DAYS[d] for d in days]


def _product_allergens(p: Any) -> list[str] | None:
    if p.allergens:
        return list(p.allergens)
    return [] if p.no_allergens else None


def sale_by_size(p: Any) -> dict[Any, Any]:
    """Both prices of each size during a percent sale, by size id; {} else."""
    sale = getattr(p, "sale", None)
    return {size.id: size for size in getattr(sale, "sizes", None) or []}


def _product_agorot(p: Any) -> int | None:
    """What a size with no price of its own costs, as the page writes it; None
    when the product has no price, or a range."""
    if getattr(p, "sale", None):
        return int(p.sale.price_agorot)
    # guard-ok: a sale answered above, so the regular price is what is charged
    low, high = p.price_min, p.price_max  # guard-ok: no sale is running here
    return agorot_from_shekels(low) if low and high in (None, low) else None


def _size_out(p: Any, v: Any, on_sale: Any) -> dict[str, Any]:
    price = v.price_agorot if on_sale is None else on_sale.price_agorot
    if price is None:
        price = _product_agorot(p)
    out = {
        "name": v.name,
        "price_ils": None if price is None else price / AGOROT_PER_SHEKEL,
        "in_stock": v.in_stock,
    }
    if on_sale is not None:  # price_ils is what is charged now
        out["instead_of_ils"] = on_sale.regular_agorot / AGOROT_PER_SHEKEL
    return out


def product_extra(p: Any) -> dict[str, Any]:
    on_sale = sale_by_size(p)
    return {
        "diet": product_diet(p),
        "allergens": _product_allergens(p),
        "may_contain": p.may_contain,
        "gluten_detail": p.gluten_detail,
        "nuts_detail": p.nuts_detail,
        "ingredients": p.ingredients,
        "storage": p.storage_info,
        "available_days": _weekday_names(p.available_weekdays),
        "lead_days": p.lead_days,
        "sold_from": israel_iso(p.available_from),
        "sold_until": israel_iso(p.available_until),
        "min_order_qty": p.min_order_qty,
        "order_qty_step": p.order_qty_step,
        "sold_out": p.sold_out,
        "variants": [_size_out(p, v, on_sale.get(v.id)) for v in p.variants],
        "made_by": {"name": p.source_producer.name, "slug": p.source_producer.slug}
        if p.source_producer
        else None,
        "kosher_stamp": p.packaging_stamp.supervisor if p.packaging_stamp else None,
        # A running sale: the price now, and the regular price it replaces.
        "sale": {
            "price_ils": p.sale.price_agorot / AGOROT_PER_SHEKEL,
            "instead_of_ils": p.sale.regular_agorot / AGOROT_PER_SHEKEL,
            "ends_at": israel_iso(p.sale.ends_at),
            "percent": getattr(p.sale, "percent", None),
        }
        if getattr(p, "sale", None)
        else None,
        # «3 ב-100»: this many cost price_ils together.
        "deal": {
            "qty": p.multi_buy.qty,
            "price_ils": p.multi_buy.price_agorot / AGOROT_PER_SHEKEL,
        }
        if getattr(p, "multi_buy", None)
        else None,
        # Percent off every unit once the order has min_qty of the product.
        "quantity_discounts": [step.model_dump() for step in p.qty_discounts]
        if getattr(p, "qty_discounts", None)
        else None,
    }


Amount = TypeVar("Amount", int, float, Decimal)


def price_span(
    low: Amount | None,
    high: Amount | None,
    sizes: Iterable[tuple[Amount | None, bool]],
) -> tuple[Amount, Amount | None] | None:
    """The lowest and highest price a customer can pay for a product, or None
    when no price is known. `sizes` is (own price, in stock) per size; a size
    with no price of its own takes the product's; when there is none either, the
    highest is None: only «from» the lowest is known. As on the page
    (variantPrice, frontend/lib/product-variants.js): sizes that are out count
    only when all of them are."""
    every = list(sizes)
    open_sizes = [own for own, in_stock in every if in_stock]
    owns = open_sizes or [own for own, _ in every] or [None]
    lows = [p for p in (low if own is None else own for own in owns) if p is not None]
    highs = [p for p in (high if own is None else own for own in owns) if p is not None]
    if not lows or not highs:
        return None
    return min(lows), max(highs) if len(highs) == len(owns) else None


# ---------------------------------------------------------------- parity

# ProducerDetailOut fields an agent reads, by where they show up.
BUSINESS_FIELDS_SHOWN: frozenset[str] = frozenset(
    {
        # mcp_directory._summary
        "name",
        "slug",
        "city",
        "description",
        "short_description",
        "categories",
        "kashrut_badges",
        "delivers",
        "offers_pickup",
        "sells_on_site",
        "takes_site_orders",
        "avg_rating",
        "reviews_count",
        "verification_tier",
        "images",
        "logo_url",
        # summary_extra
        "has_gluten_free_products",
        "has_lactose_free_products",
        "has_no_added_sugar_products",
        "has_vegan_products",
        "has_vegetarian_products",
        "vegan_scope",
        "vegetarian_scope",
        "kashrut_dairy",
        "cert_badges",
        "kashrut_supervision",
        "cuisine_styles",
        "rescue_today",
        "has_open_group_buy",
        "has_upcoming_event",
        "has_listed_experience",
        "availability_state",
        "vacation_until",
        "opening_date",  # MEH-4571: as opens_on (and temporarily_closed)
        "in_season",
        "grass_fed",
        "reservist_owned",
        "price_range",
        # get_business + _delivery_summary + delivery_extra
        "opening_hours",
        "phone",
        "website",
        "instagram",
        "delivery_nationwide",
        "delivery_areas",
        "delivery_fee",
        "delivery_min_order",
        "free_delivery_above",
        "delivery_days_min",
        "delivery_days_max",
        "delivery_excluded_cities",
        "products",
        # detail_extra
        "gluten_free_facility",
        "lactose_free_facility",
        "order_window",
        "order_lead_days",
        "special_hours",
        "extra_hours",
        "by_arrangement",
        "payment_info",
        "locations",
        "partner_stores",
        "external_order_form",
        "reservation_url",
        "owner_bio",
        "established_year",
        "video",
        # get_order_menu (mcp_orders)
        "custom_request_lead_days",
    }
)

BUSINESS_FIELDS_NOT_SHOWN: dict[str, str] = {
    "id": "The slug names a business for every tool.",
    "status": "Only approved businesses are ever served.",
    "kind": "Internal row kind; only real businesses are served.",
    "noindex": "Search-engine setting.",
    "can_request_ownership": "MEH-4590: offers the business's own people to ask for the shop, on its page only; nothing for a customer.",
    "sells_at_markets": "Signup flag for businesses that sell only at market stands (MEH-4423); the page shows their stands.",
    "plan": "Internal billing plan.",
    "bulk_offer": "MEH-4698: set on GET /producers cards only (None on the business page); an agent reads quantity prices from the group buys themselves.",
    "site_order_minimum_agorot": "Already in delivery.min_order, which is the higher of the two; get_order_menu gives it for a pickup.",
    "trust_tier": "Internal ranking; verification is the public answer.",
    "is_recommended": "Editorial ranking signal, not a fact about the business.",
    "ambassador": "Internal programme flag.",
    "coverage_cta_enabled": "A page-layout switch.",
    "created_at": "Row time, not a fact for the user.",
    "updated_at": "Row time, not a fact for the user.",
    "days_since_created": "Row age; drives the «new» chip only.",
    "availability_confirmed_at": "When the owner last confirmed; on_break_until answers it.",
    "favorites_count": "Popularity count; rating answers quality.",
    "delivery_count": "Internal count of delivery rows; area_details lists them.",
    "has_delivery": "Legacy column; delivers is the computed answer.",
    "offers_delivery": "Same as delivers.",
    "pickup_points": "Legacy column; offers_pickup is the computed answer.",
    "has_physical_location": "places lists the locations.",
    "lat": "The page URL, not coordinates, sends the user there.",
    "lng": "Same as lat.",
    "distance_km": "Only set with the page's GPS sort.",
    "date_match": "Only set under the site's available_on filter, which the agent does not use.",
    "has_low_carb_products": "Withdrawn as a claim (MEH-2047).",
    "kashrut_certs": "Certificate file references; kosher_certificates names the current ones.",
    "organic_certified": (
        "Self-declared, not tied to a document; an organic claim needs a "
        "certificate (חוק תוצרת אורגנית), so the agent reads certificates."
    ),
    "kashrut_expires_at": "kosher_certificates holds only current certificates.",
    "kashrut_verified_at": "Same as kashrut_expires_at.",
    "kashrut_none_declared_at": "Excluded from the payload; no_kashrut_certificate is the derived answer.",
    "no_kashrut_certificate": "Derived chip flag (MEH-4476); kosher_certificates and kashrut_badges already answer kashrut.",
    "has_current_kashrut": "Derived chip flag (MEH-2572); kosher_certificates holds only current certificates.",
    "open_saturday": "Derived chip flag (MEH-4475) from the opening hours, which opening_hours already shows.",
    "verified_at": "verification is the current answer.",
    "verification_doc_type": "Which document was checked; verification answers it.",
    "has_producer_license": "verification answers it.",
    "phone_verified": "An internal check of the owner's phone.",
    "primary_contact_method": "A page-layout choice; contact lists every channel.",
    "contact_email": "Not shown on the page by default; contact.page reaches her.",
    "contact_name": "The owner's name; the business name is the public answer.",
    "secondary_phone": "A second line for a named purpose; the page shows it beside its label.",
    "secondary_phone_label": "Same as secondary_phone.",
    "facebook": "instagram and website cover the social link.",
    "tiktok": "Same as facebook.",
    "whatsapp_group": "A group invite link, not a contact channel for one order.",
    "google_place_id": "An internal id.",
    "owner_photo_url": "A picture; image covers the card.",
    "story_card_url": "A share image.",
    "rescued_recently": "A 30-day badge; offers says what is open today.",
    "active_offer": "A promotional banner; offers lists what is open.",
    "posts": "Short dated notes the business writes on its page (MEH-4569); the page link carries them.",
    "faqs": "Questions and answers the business wrote (MEH-3506); up to 6,000 characters, so the page link carries them.",
    "top_product_id": "products lists them.",
    "top_product_name": "products lists them.",
    "products_count": "products_total counts them.",
    "product_groups": "Menu sections; each product is listed on its own.",
    "order_cancel_cutoff_hours": "In get_order_menu, as cancel_cutoff_hours.",
    "custom_questions": "Questions asked at order time; the site order form shows them.",
    # MEH-4271: screenshots the business chose; the site does not verify them.
    "testimonial_images": "Unverified praise screenshots, not reviews; rating answers quality.",
    # MEH-4572: the «הכי מוזמנים» row, shown only while it takes site orders.
    "popular_product_ids": "A «most ordered» row on the page; products lists every dish.",
}

PRODUCT_FIELDS_SHOWN: frozenset[str] = frozenset(
    {
        "name",
        "description",
        "price_min",
        "price_max",
        "price_unit",
        "is_gluten_free",
        "is_lactose_free",
        "is_no_added_sugar",
        "is_vegan",
        "is_vegetarian",
        "allergens",
        "no_allergens",
        "contains_alcohol",
        "alcohol_strong",
        "may_contain",
        "gluten_detail",
        "nuts_detail",
        "ingredients",
        "storage_info",
        "available_weekdays",
        "available_from",
        "available_until",
        "min_order_qty",
        "order_qty_step",
        "sold_out",
        "lead_days",
        "variants",
        "source_producer",
        "packaging_stamp",
        "sale",
        "multi_buy",
        "qty_discounts",
    }
)

PRODUCT_FIELDS_NOT_SHOWN: dict[str, str] = {
    "id": "get_order_menu gives the ids an order needs.",
    "group_id": "Menu section id.",
    "position": "Display order; the list is already in it.",
    "price_range": "price min/max carry it.",
    "image_url": "A picture; the agent sends the user to the page.",
    "is_low_carb": "Withdrawn as a claim (MEH-2047).",
    # MEH-4572: add-on and removal groups belong to ordering.
    "option_groups": "Add-on groups; get_order_menu lists them with the ids an order needs.",
}

AREA_FIELDS_SHOWN: frozenset[str] = frozenset(
    {
        "city", "zone_name", "delivery_days", "delivery_day", "delivery_fee",
        "min_order", "free_delivery_above", "order_cutoff_day",
        "order_cutoff_time", "delivery_days_min", "delivery_days_max",
    }
)  # fmt: skip
AREA_FIELDS_NOT_SHOWN: dict[str, str] = {
    "id": "A row id; the town names the area.",
    "upcoming": "Next handover dates; get_order_menu gives order times.",
}

PLACE_FIELDS_SHOWN: frozenset[str] = frozenset(
    {
        "kind", "label", "is_primary", "city", "opening_hours", "pickup_days",
        "order_cutoff_day", "order_cutoff_time", "pickup_note",
    }
)  # fmt: skip
PLACE_FIELDS_NOT_SHOWN: dict[str, str] = {
    "place_features": "Seating, takeaway and accessibility marks (MEH-4478); not yet part of what the agent reads.",
    "lat": "The page URL, not coordinates, sends the user there.",
    "lng": "Same as lat.",
    "location_precision": "How exact lat/lng are; lat/lng are not shown.",
    "phone": "A per-place line; contact.phone reaches the business.",
    "pickup_group_url": "A group invite link, not a contact channel for one order.",
    "upcoming": "Next handover dates; get_order_menu gives order times.",
}
