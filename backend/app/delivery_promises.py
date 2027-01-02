# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4821)
"""
Module:   delivery_promises
Purpose:  Two delivery facts that have two homes, answered once (MEH-4821):
          from which total delivery is free (the business's own terms and its
          «משלוח חינם» offer), and the least an order may come to (the delivery
          minimum and the minimum of orders on the site).
Touches:  nothing. Callers pass the values.
Does NOT: price an order (services/product_order_delivery.py and
          product_order_shipping.py do, with these answers), or judge an offer
          counted in units, litres or kilos, or one with words of its own and
          no total: an order cannot tell if it holds.
Related:  schemas/producer_out.py (the public payload), services/
          chat_business_context.py, services/listing_extra_filters.py
          (offer_frees_delivery is the SQL twin), frontend/lib/delivery-fee.js.
"""

from __future__ import annotations

from typing import Any

AGOROT = 100
ALWAYS = 0  # an offer of free delivery with no total: every order


def offer_free_from(offer: Any) -> int | None:
    """Shekels from which a live «משלוח חינם» offer frees delivery; ALWAYS for
    any total; None when the offer says nothing an order can be held to."""
    if offer is None or offer.offer_type != "free_delivery_above":
        return None
    if offer.threshold_value is None:
        return None if (offer.headline or "").strip() else ALWAYS
    return int(offer.threshold_value) if offer.threshold_unit == "ils" else None


def free_from(own: int | None, offer: int | None) -> int | None:
    """The lower of the business's own total and its offer's."""
    stated = [total for total in (own, offer) if total is not None]
    return min(stated) if stated else None


def minimum_with_site(own: int | None, site_agorot: int | None) -> int | None:
    """An order on the site must reach both minimums, so the higher one counts.
    Rounded up to a whole shekel, which is enough for both."""
    site = -(-site_agorot // AGOROT) if site_agorot else 0
    return max(own or 0, site) or own


def hold_terms(payload: Any) -> None:
    """Write both answers into a public payload, rows of cities included. Safe
    to run twice. Rows from when the business delivered are no promise (MEH-1848)."""
    if not payload.offers_delivery:
        payload.delivery_areas = []
        return
    offer = offer_free_from(payload.active_offer)
    site = payload.site_order_minimum_agorot
    payload.delivery_min_order = minimum_with_site(payload.delivery_min_order, site)
    if offer == ALWAYS:
        payload.free_delivery_above = None
        payload.delivery_fee = None if payload.delivery_fee is None else 0
    else:
        payload.free_delivery_above = free_from(payload.free_delivery_above, offer)
    for area in payload.delivery_areas:
        if area.min_order is not None:  # none of its own: the business's
            area.min_order = minimum_with_site(area.min_order, site)
        if offer == ALWAYS:
            area.free_delivery_above = None
            area.delivery_fee = None if area.delivery_fee is None else 0
        elif area.free_delivery_above is not None:
            area.free_delivery_above = free_from(area.free_delivery_above, offer)
