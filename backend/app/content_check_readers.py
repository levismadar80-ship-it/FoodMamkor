# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   content_check_readers
Purpose:  Where a person reads each `private` field, and which field of a
          customer's form holds her own words (MEH-4467).
Touches:  nothing — pure data, read by tests/test_meh4242_content_checks.py.
Does NOT: say which check runs on a field; content_checks.ROUTES does.
Related:  app/content_checks.py, which hands both tables on.
"""

# MEH-4467: where a person reads each `private` field, "<file>::<text in it>".
# A bag rating was collected for weeks and no screen showed it to anyone; a
# field with no reader fails tests/test_meh4242_content_checks.py. "none: …"
# says why nobody reads it: not kept, or never typed by a person on a screen.
_ORDERS = "frontend/components/dashboard/orders"
_ORDER_SEEN = {
    "customer_name": f"{_ORDERS}/OrderCard.jsx::order.customer_name",
    "delivery_address": f"{_ORDERS}/OrderCard.jsx::order.delivery_address",
    "delivery_city": f"{_ORDERS}/OrderCard.jsx::order.delivery_city",
    "delivery_zone_name": "none: picks the delivery fee; the card shows the city",
    "gift.message": f"{_ORDERS}/GiftFacts.jsx::gift.message",
    "gift.recipient_name": f"{_ORDERS}/GiftFacts.jsx::gift.recipient_name",
    "gift.recipient_phone": f"{_ORDERS}/GiftFacts.jsx::gift.recipient_phone",
    "items.note": f"{_ORDERS}/OrderCard.jsx::line.note",
    "free_items.name": f"{_ORDERS}/OrderCard.jsx::line.name",
    "note": f"{_ORDERS}/OrderCard.jsx::order.note",
    # A custom order keeps its request as the order's note.
    "text": f"{_ORDERS}/OrderCard.jsx::order.note",
}
_NOT_KEPT = "none: answered on the spot and not kept"
_BUYER_PAGE = "frontend/app/[locale]/order/[id]/OrderStatusClient.jsx"
_QUOTE = dict.fromkeys(("delivery_city", "free_items.name", "items.note"), _NOT_KEPT)
_PRACTICE = dict.fromkeys(
    [
        *(f"order.{field}" for field in _ORDER_SEEN),
        "steps.note",
        "steps.tracking_number",
    ],
    _NOT_KEPT,
)
_TRACKING = {"tracking_number": f"{_BUYER_PAGE}::view.tracking"}
_CLOSING_NOTE = {"note": f"{_BUYER_PAGE}::order.business_note"}
_CHAT = {"messages.content": _NOT_KEPT, "section": _NOT_KEPT}
_SEARCH = {
    "search_term": "frontend/app/[locale]/producer/dashboard/insights/page.js::search_terms"
}
_SIGN_UP = {
    "name": "frontend/components/RegistrationsList.jsx::r.name",
    "note": "frontend/components/RegistrationsList.jsx::r.note",
}
_OWN_ORDERS = "/producers/me/product-orders"
_MORNING_EMAIL = "backend/app/services/admin_digest.py"
SEEN_AT: dict[str, dict[str, str]] = {
    "POST /producers/me/name-change-requests": {
        "reason": "frontend/app/[locale]/admin/name-change-requests/page.js::r.reason"
    },
    "POST /producers/me/answer": {"text": f"{_MORNING_EMAIL}::def defer_shop_answer"},
    "POST /auth/me/delete": {
        "reason": f"{_MORNING_EMAIL}::def defer_reason_for_leaving"
    },
    "POST /search/miss": {
        "q": "frontend/components/admin/AdminSearchMisses.jsx::search_misses"
    },
    "POST /producers/me/order-destinations": {
        "label": f"{_ORDERS}/OrderDestinationsCard.jsx::dest.label"
    },
    "POST /chat/owner": _CHAT,
    "POST /chat": _CHAT,
    "POST /pricing/ai-fill": {"text": _NOT_KEPT},
    "POST /pricing/ai-fill-image": {"<file>": _NOT_KEPT},
    "POST /rescue/orders/{order_id}/review": {
        "contents_tags": "frontend/components/dashboard/RescueRatings.jsx::ratings.contents",
        "contents_text": "frontend/components/dashboard/RescueRatings.jsx::ratings.written",
        "comment": "frontend/components/ReviewsSection.jsx::review.body",
    },
    "POST /events/{event_id}/registrations": _SIGN_UP,
    "POST /experiences/{experience_id}/registrations": _SIGN_UP,
    "POST /group-buys/{group_buy_id}/commit": {
        "note": "frontend/components/group-buy/GroupBuyPickupList.jsx::p.note"
    },
    "POST /product-orders": _ORDER_SEEN,
    "POST /product-orders/custom": _ORDER_SEEN,
    "POST /product-orders/status/ask-change": {
        "delivery_address": f"{_ORDERS}/OrderChangeRequest.jsx::asked.address"
    },
    f"POST {_OWN_ORDERS}/manual": _ORDER_SEEN,
    f"PUT {_OWN_ORDERS}/{{order_id}}/lines": _ORDER_SEEN,
    "POST /product-orders/quote": _QUOTE,
    f"POST {_OWN_ORDERS}/manual/quote": _QUOTE,
    f"POST {_OWN_ORDERS}/practice/quote": _QUOTE,
    f"POST {_OWN_ORDERS}/practice": _PRACTICE,
    f"POST {_OWN_ORDERS}/{{order_id}}/ready": {
        "note": "none: no screen sends one with «ready», and the buyer is not shown it"
    },
    f"POST {_OWN_ORDERS}/{{order_id}}/handed": _TRACKING,
    f"PUT {_OWN_ORDERS}/{{order_id}}/tracking": _TRACKING,
    f"POST {_OWN_ORDERS}/{{order_id}}/cancel": _CLOSING_NOTE,
    f"POST {_OWN_ORDERS}/{{order_id}}/decline": _CLOSING_NOTE,
    f"POST {_OWN_ORDERS}/{{order_id}}/propose-change": {
        "note": f"{_BUYER_PAGE}::p.note"
    },
    "POST /producers/me/orders/handover-link": {
        "place": "frontend/app/[locale]/order/handover/HandoverListClient.jsx::list.place_label"
    },
    f"PUT {_OWN_ORDERS}/customers/note": {
        "note": f"{_ORDERS}/OrderCustomersCard.jsx::saveCustomerNote"
    },
    f"PUT {_OWN_ORDERS}/{{order_id}}/owner-note": {
        "note": f"{_ORDERS}/OrderCard.jsx::order.owner_note"
    },
    "POST /producers/{producer_id}/view": _SEARCH,
    "POST /producers/{producer_id}/whatsapp-click": _SEARCH,
    "POST /producers/{producer_id}/contact-click": _SEARCH,
    "POST /producers/search-impressions": _SEARCH,
    "POST /upload/person-photo/orders": {
        "<file>": f"{_BUYER_PAGE}::order.inspiration_image_url"
    },
}

# MEH-4467 (Sapir 30/12/2026): the bag rating asked with ticks alone, and three
# sign-ups had no line to write in. Every form a customer sends to a business
# names the field she writes in, in her own words, or says why it needs none.
# tests/test_meh4242_content_checks.py finds the forms: a request that takes a
# choice (an amount, a tick, a date, contact details) and not only an id.
_CLICK = "none: counts a tap, nobody fills it in"
OWN_WORDS: dict[str, str] = {
    "POST /product-orders": "note",
    "POST /product-orders/custom": "text",
    "POST /events/{event_id}/registrations": "note",
    "POST /experiences/{experience_id}/registrations": "note",
    "POST /group-buys/{group_buy_id}/commit": "note",
    "PATCH /group-buys/{group_buy_id}/commit": "none: changes only the amount "
    "of a join that already has its note",
    "POST /group-buys/{group_buy_id}/waitlist": "none: holds no place; she "
    "writes when she joins",
    "POST /rescue/orders": "none: a bag is ready as it is and nothing in it "
    "can be changed; its page links to the business",
    "POST /rescue/orders/{order_id}/review": "contents_text",
    "POST /producers/{producer_id}/reviews": "body",
    "POST /producers/{producer_id}/report": "reason",
    "POST /reports/{kind}/{item_id}": "reason",
    "POST /reports/producer-info": "message",
    "POST /reports/review": "details",
    "POST /contact": "message",
    "POST /business-suggestions": "reason",
    "POST /category-requests": "examples",
    "POST /producers/{producer_id}/ownership-request": "none: an owner asks for "
    "her own shop; the answer goes to its saved contact",
    "POST /producers/{producer_id}/ownership-request/code": "none: the code "
    "that reached the shop's saved phone",
    "POST /producers/{producer_id}/delivery-waitlist": "none: asks only for "
    "word when a town gets delivery; no order to talk about yet",
    "PUT /producers/{producer_id}/slot-alert": "none: asks only for word when "
    "an hour frees up",
    "POST /product-orders/status/ask-change": "none: picks a time or an address; "
    "the page has the business's contact button for anything else",
    "POST /product-orders/status/report": "none: answers one question, "
    "whether the order arrived; the page has the business's WhatsApp",
    "POST /product-orders/quote": "none: reads the price while she fills the "
    "order itself",
    "POST /search/miss": "none: what she typed in the search box; nobody "
    "fills in a form",
    "POST /producers/{producer_id}/item-click": _CLICK,
    "POST /producers/{producer_id}/view": _CLICK,
    "POST /producers/{producer_id}/contact-click": _CLICK,
    "POST /producers/{producer_id}/whatsapp-click": _CLICK,
}
