"""
Module:   mcp_output_docs
Purpose:  One sentence for every field an MCP tool returns, sent to the AI app
          as the tool's `outputSchema` (MCP 2025-06-18). The schema carries
          descriptions only, no types, so it can never reject a result.
Touches:  nothing; mcp_sdk.listed_tools reads OUTPUT_DOCS.
Does NOT: validate results. tests/conftest.py checks, on every tool call in the
          suite, that each field returned has a line here.
Related:  services/mcp_protocol.py, mcp_orders.py, mcp_activities.py,
          mcp_customer_orders.py, mcp_owner_orders.py, mcp_owner_tools.py.
History:  08/12/2026 (MEH-2109): an assistant read `sells_on_site` as "takes
          orders" and told the user no business takes orders, when five did.
          Field names alone let it guess; each field now says what it means.
"""

from __future__ import annotations

from typing import Any

from app.market import MARKET  # MEH-4444
from app.services.mcp_paging import NEXT_CURSOR_DOC, NEXT_OFFSET_DOC


# MEH-2109 (14/12): the category words come from the site's list, so a renamed
# category can't leave the agent reading the old word here.
def _event_categories_doc() -> str:
    from app.routers.events import EVENT_CATEGORIES

    keys = [key for key, _label in EVENT_CATEGORIES]
    return ", ".join(keys[:-1]) + " or " + keys[-1] + "."


# MEH-4444: the currency sign of the market, not a literal.
_CUR = MARKET.currency_symbol

# A path is "field", "field.sub" or "list[].field".
Docs = dict[str, str]

_ENVELOPE: Docs = {
    "total": "How many match in all.",
    "returned": "How many are in this answer (at most the limit).",
    "results": "The matches.",
    "next_offset": NEXT_OFFSET_DOC,
    "more_results_url": "The site page with every match.",
}


def _business_link(prefix: str) -> Docs:
    return {
        f"{prefix}": "The business that runs it.",
        f"{prefix}.name": "The business's name.",
        f"{prefix}.url": "The business's page on Mehamakor.",
    }


_BUSINESS_CARD: Docs = {
    "name": "The business's name.",
    "slug": "Its id on the site, for get_business and get_order_menu.",
    "url": "Its page on Mehamakor. Always give it to the user.",
    "city": "The town it is in (Hebrew).",
    "description": "What it says about itself, in Hebrew.",
    "categories": "Its categories on the site (Hebrew).",
    "kosher_certificates": (
        "Current kashrut certificates on file. Empty means none on file, not 'not kosher'."
    ),
    "kashrut_certificate": (
        "yes: a kashrut certificate we checked. no: the owner said the business "
        "has no kashrut certificate; this does not say the food is not kosher. "
        "unknown: the owner never said. Never call a business kosher from "
        "anything but yes."
    ),
    "delivers": (
        "The business says it delivers. Arranged with the business; not an "
        "order on Mehamakor (see takes_orders)."
    ),
    "offers_pickup": (
        "Customers can collect from the business. When takes_orders is true, "
        "the order menu says when an order can be collected; otherwise it is "
        "arranged with the business."
    ),
    "open_saturday": (
        "True when its opening hours, a location's hours or its order hours "
        "include Saturday. False also when it gave no hours: say 'not listed', "
        "not 'closed on Saturday'."
    ),
    "walk_in_store": (
        "A physical store with opening hours: you can walk in and buy. Says "
        "nothing about ordering on Mehamakor."
    ),
    "sells_on_site": "Same as walk_in_store (older name, kept for old clients).",
    "takes_orders": (
        "True when the business takes orders through Mehamakor now: "
        "get_order_menu has its menu and times. False: contact it directly."
    ),
    "rating": "Average review score, 1 to 5; null when it has no reviews.",
    "reviews_count": "How many reviews it has on Mehamakor.",
    "verification": (
        "'verified': Mehamakor checked its licence documents. 'declared': the "
        "business declared it holds the licences it needs, not checked. "
        "null: neither."
    ),
    "image": "A photo or logo URL.",
    # 13/12: the fullscreen map's pin (services/mcp_apps_view.html).
    "lat": "Latitude of the point the site's map shows for it; null without one.",
    "lng": "Longitude of that point; null without one.",
    # 08/12: the marks the search page filters by (services/mcp_business_out).
    "diet": (
        "Diet marks at least one of its products carries: gluten_free, "
        "lactose_free, no_added_sugar, vegan, vegetarian. Not every product: "
        "check products[].diet. gluten_free, lactose_free and no_added_sugar "
        "are the business's own declaration; say so, and that someone with a "
        "medical need should ask it."
    ),
    "whole_range": (
        "vegan / vegetarian when the business declares its WHOLE range so."
    ),
    "kashrut_type": "dairy, meat or parve, per its checked kashrut; null when not stated.",
    "certificates": (
        "Non-kashrut certificates Mehamakor checked and that are current: "
        "organic-certified, olive-oil-lab, olive-oil-board. Empty: none on file. "
        "Only organic-certified supports calling it organic."
    ),
    "cuisine": "Cooking styles of its prepared food (codes, e.g. mizrahi).",
    "offers": (
        "What it has open now: rescue_today (a rescue bag today), group_buy, "
        "event, experience. The search_* tools list them."
    ),
    "on_break_until": (
        "Date (YYYY-MM-DD) it returns from a break; null when not on a break, "
        "or on a break with no return date (see temporarily_closed). "
        "On a break it takes no orders."
    ),
    "temporarily_closed": (
        "True = on a break with no return date; the page says «סגור זמנית». "
        "It takes no orders."
    ),
    "opens_on": (
        "Date (YYYY-MM-DD) it opens, while that is still ahead; the page says "
        "«נפתח ב־…» and it takes no orders before it. Null = already open."
    ),
    "in_season": (
        "The category slug in season this month for what it sells (e.g. "
        "honey, or fruit / veg when a crop it names is in season), from the "
        "calendar; null otherwise. The in_season search filter matches this "
        "or an editor's mark."
    ),
    "grass_fed": "True when the business declares grass-fed animals (its declaration).",
    "reservist_owned": "True when the business declares it is owned by a reservist (a site badge).",
    "price_range": "Its starting price as text (Hebrew, e.g. «מ-₪65/ק״ג», or «28₪» / «35₪–60₪» when it gave only numbers); null when not set.",  # guard-ok: an example of the stored text, read by AI clients
}

_PRODUCT: Docs = {
    "products": "Its products, as on its page (at most 30).",
    "products[].name": "The product's name (Hebrew).",
    "products[].description": "Its description, shortened.",
    "products[].price": "Its price; null when the business shows none.",
    "products[].price.min": "Lowest price in shekels.",
    "products[].price.max": "Highest price in shekels (sizes); equals min when one price.",
    "products[].price.currency": "Always ILS.",
    "products[].price.unit": "What the price is per (unit, kg, pack...).",
    "products[].allergens": (
        "Allergens the business declared it contains; []: declared none; "
        "null: not declared (unknown, ask the business)."
    ),
    "products[].diet": (
        "Diet marks of this product (gluten_free, lactose_free, "
        "no_added_sugar, vegan, vegetarian); gluten_free, lactose_free and "
        "no_added_sugar are the business's declaration."
    ),
    "products[].may_contain": "Allergens it may contain (traces); null when not stated.",
    "products[].gluten_detail": "The business's note on gluten (Hebrew); null when none.",
    "products[].nuts_detail": "The business's note on nuts (Hebrew); null when none.",
    "products[].ingredients": "Ingredients as the business wrote them (Hebrew); null when none.",
    "products[].storage": "How to keep it (Hebrew); null when none.",
    "products[].available_days": "Hebrew weekdays it is made; null: every day.",
    "products[].lead_days": "Days of notice it needs; null for none.",
    "products[].variants": "Sizes or flavours.",
    "products[].variants[].name": "The size or flavour.",
    "products[].variants[].price_ils": "Its price in shekels; null when not set.",
    "products[].variants[].in_stock": "False: not available now.",
    "products[].made_by": (
        "Set when another business makes it and this one sells it: that "
        "business's name and slug."
    ),
    "products[].made_by.name": "The maker's name.",
    "products[].made_by.slug": "The maker's slug (get_business).",
    "products[].kosher_stamp": "The kashrut supervisor named on its packaging; null when none.",
}

_BUYER_ORDER_FIELDS: Docs = {
    "id": "The order's id, for get_my_order, cancel_my_order, accept_order_change.",
    "business": "The business the order went to.",
    "status": (
        "pending: waits for the business. change_proposed: the business "
        "offers another time or total (see proposal). confirmed, ready, "
        "handed: accepted and on its way to her. declined, cancelled, "
        "expired, no_show: closed."
    ),
    "status_he": "The status in the words of her orders page; say this one to her.",
    "fulfilment": "pickup or delivery.",
    "slot_start": "When the pickup or delivery window starts (ISO 8601, Israel time with its offset).",
    "slot_end": "When it ends (ISO 8601, Israel time with its offset).",
    "time_coordinated": (
        "True: she picked a day only («השעה בתיאום»); the business sets the "
        "hour. agreed_start says it once set or proposed."
    ),
    "agreed_start": (
        "The hand-over hour, start (ISO 8601, Israel time): agreed, or offered "
        "in a change proposal; null until then."
    ),
    "agreed_end": "The hand-over hour, end (ISO 8601, Israel time); null until set.",
    "pickup_address": "Where to collect, for a pickup; null for a delivery.",
    "items": "What she ordered.",
    "items[].name": "The product.",
    "items[].variant": "The size or flavour; null when none.",
    "items[].options": "The add-ons picked for each unit (bread, sauces, «בלי בצל»); empty when none.",
    "items[].options[].group": "The add-on group, as it was named when the order was sent.",
    "items[].options[].name": "The add-on.",
    "items[].options[].qty": "How many of it on each unit.",
    "items[].qty": "How many.",
    "items[].unit_price": f'Price of one, as text with a {_CUR} sign (e.g. "12.50 {_CUR}").',
    "items[].unit_price_agorot": "The same price as a number, in agorot.",
    "items[].price_is_estimate": (
        "True when the price depends on weight; the business sets the final price."
    ),
    "items[].note": "Her note on this item.",
    "total": f"The total, as text with a {_CUR} sign: the final one once set, else the estimate.",
    "total_agorot": f"The same total as a number, in agorot (1 {_CUR} = 100).",
    "delivery_fee": f'The delivery fee, as text with a {_CUR} sign; null or "0 {_CUR}" for a pickup.',
    "delivery_fee_agorot": "The same, in agorot.",
    "prepay_link": "The business's own link to pay ahead; null when it takes no payment ahead.",
    "prepay_timing": "advance (pay all ahead) or deposit (a part ahead); null without a link.",
    "can_cancel": (
        "True while she can still cancel: always while it waits for the "
        "business, and once confirmed until the business's cutoff."
    ),
    "pickup_code": (
        "The code she says at the hand-over; set only while the order is "
        "confirmed or ready, null before and after."
    ),
    "business_note": "A note the business wrote to her.",
    "proposal": "The change the business offers; null unless change_proposed.",
    "proposal.slot_start": "The new time it offers, start (ISO 8601 with a UTC offset; say it in Israel time).",
    "proposal.slot_end": "The new time it offers, end (ISO 8601 with a UTC offset; say it in Israel time).",
    "proposal.total": f"The new total it offers, as text with a {_CUR} sign.",
    "proposal.total_agorot": "The same, in agorot.",
    "proposal.note": "Why, in the business's words.",
    "orders_url": "Her orders page on Mehamakor.",
}

_OWNER_ORDER_FIELDS: Docs = {
    "id": "The order's id.",
    "status": (
        "pending: waits for you. change_proposed: you offered a change, the "
        "customer has not answered. confirmed, ready, handed: accepted. "
        "declined, cancelled, expired, no_show: closed."
    ),
    "status_text": "The status in the dashboard's Hebrew words; say this one to her.",
    "fulfilment": "pickup or delivery.",
    "slot_start": "When the window starts (ISO 8601, Israel time with its offset).",
    "slot_end": "When it ends (ISO 8601, Israel time with its offset).",
    "time_coordinated": (
        "True: the customer picked a day only («השעה בתיאום»). Confirming or "
        "proposing a change needs handover_from, the hour you agree."
    ),
    "agreed_start": "The hand-over hour you agreed, start (ISO 8601, Israel time); null until set.",
    "agreed_end": "The agreed hour, end (ISO 8601, Israel time); null until set.",
    "customer_name": "The customer's name.",
    "total": f"Total, as text with a {_CUR} sign: final once set, else the estimate.",
    "total_agorot": f"The same total as a number, in agorot (1 {_CUR} = 100).",
    "is_custom": "True for a custom request («בקשה אישית»): no lines, the customer's text is in the note, priced by your proposal.",
    "paid": "True once you marked it paid in the dashboard.",
    "items": "What was ordered.",
    "items[]": "One line: quantity × product.",
    "items[].name": "The product.",
    "items[].variant": "The size or flavour; null when none.",
    "items[].options": "The add-ons picked for each unit (bread, sauces, «בלי בצל»); empty when none.",
    "items[].options[].group": "The add-on group, as it was named when the order was sent.",
    "items[].options[].name": "The add-on.",
    "items[].options[].qty": "How many of it on each unit.",
    "items[].qty": "How many.",
    "items[].unit_price": f'Price of one, as text with a {_CUR} sign (e.g. "12.50 {_CUR}").',
    "items[].unit_price_agorot": "The same price as a number, in agorot.",
    "items[].price_is_estimate": "True when the price depends on weight.",
    "items[].price_unit": (
        "unit, kg or 100g. For kg, qty is kilos; for 100g, qty is steps of 100 g "
        "(qty 3 = 300 g), so say the weight, never «3 ×»."
    ),
    "items[].note": "The customer's note on this item.",
    "estimated_total": f"The total at ordering time, as text with a {_CUR} sign.",
    "estimated_total_agorot": "The same, in agorot.",
    "final_total": f"The total you set, as text with a {_CUR} sign; null until set.",
    "final_total_agorot": "The same, in agorot; null until set.",
    "delivery_fee": f'Delivery fee, as text with a {_CUR} sign; null or "0 {_CUR}" for a pickup or a free delivery.',
    "delivery_fee_agorot": "The same, in agorot.",
    "guests": "For a custom request: how many guests; null when not stated.",
    "pickup_code_required": (
        "True: the customer has a 4-digit code to say at the hand-over. The "
        "code is not shown here or in the dashboard; she reads it from the customer."
    ),
    "delivery_city": "Delivery town; null for a pickup.",
    "customer_note": "The customer's note on the order.",
    "owner_note": "Your private note on this order. The customer never sees it.",
    "proposal": "The change you offered; null unless change_proposed.",
    "proposal.slot_start": "Offered time, start (ISO 8601 with a UTC offset; say it in Israel time).",
    "proposal.slot_end": "Offered time, end (ISO 8601 with a UTC offset; say it in Israel time).",
    "proposal.total": f"Offered total, as text with a {_CUR} sign.",
    "proposal.total_agorot": "The same, in agorot.",
    "proposal.note": "Your reason.",
    "contact_details": "A fixed note: the customer's phone and address are not given here, only in the dashboard.",
    "created_at": "When it was ordered (ISO 8601 with a UTC offset; say it in Israel time).",
    "expires_at": "When a pending order expires if you do nothing (ISO 8601 with a UTC offset; say it in Israel time).",
    "dashboard_url": "Your orders page on the Mehamakor dashboard (the list, not this one order).",
}


def _under(prefix: str, docs: Docs) -> Docs:
    return {f"{prefix}{key}": text for key, text in docs.items()}


_WRITE_ENVELOPE: Docs = {
    "preview": "True: nothing was done yet; show the preview and ask her.",
    "applied": "True when this call did it; false on a preview or a repeat.",
    "action": "What the call does, in words.",
    "confirm_token": (
        "Pass back with confirm=true and the same arguments, only after she "
        "agrees. Good for 15 minutes."
    ),
    "next_step": "What to do next.",
    "order": "The order, as it stands after this call.",
}


def _customer_write(extra: Docs) -> Docs:
    return {**_WRITE_ENVELOPE, **_under("order.", _BUYER_ORDER_FIELDS), **extra}


def _owner_write(extra: Docs) -> Docs:
    return {**_WRITE_ENVELOPE, **_under("order.", _OWNER_ORDER_FIELDS), **extra}


OUTPUT_DOCS: dict[str, Docs] = {
    "search_businesses": {
        **_ENVELOPE,
        "next_cursor": NEXT_CURSOR_DOC,  # MEH-4548
        **_under("results[].", _BUSINESS_CARD),
    },
    "get_business": {
        **_BUSINESS_CARD,
        "description": "What it says about itself, in Hebrew (the long text, shortened).",
        "short_description": "Its one-line description, in Hebrew; null when it wrote none.",
        "opening_hours": "Opening hours as the business wrote them (Hebrew).",
        "delivery": "Where it delivers, as the business declared.",
        "delivery.delivers": "Same as delivers.",
        "delivery.fee": "Delivery fee in shekels; null when not stated (see area_details).",
        "delivery.min_order": "Minimum order for delivery in shekels; null when none stated.",
        "delivery.free_above": "Free delivery from this order total in shekels; null when none.",
        "delivery.days_min": "Fewest days from order to delivery; null when not stated.",
        "delivery.days_max": "Most days from order to delivery; null when not stated.",
        "delivery.excluded_cities": "Towns it says it does NOT deliver to (Hebrew).",
        "delivery.area_details": "Per town or zone, when the business set them (at most 50).",
        "delivery.area_details[].city": "The town (Hebrew).",
        "delivery.area_details[].zone": "Its zone name; null when none.",
        "delivery.area_details[].days": "Hebrew weekdays it delivers there.",
        "delivery.area_details[].fee": "Fee there in shekels; null: the general fee.",
        "delivery.area_details[].min_order": "Minimum order there in shekels; null: none stated.",
        "delivery.area_details[].free_above": "Free from this total there in shekels; null: none.",
        "delivery.area_details[].order_by_day": "Hebrew weekday by which to order; null: none.",
        "delivery.area_details[].order_by_time": "HH:MM (Israel time) on order_by_day; null: none.",
        "delivery.area_details[].days_min": "Fewest days to deliver there; null: not stated.",
        "delivery.area_details[].days_max": "Most days to deliver there; null: not stated.",
        "gluten_free_kitchen": (
            "dedicated: the business declares no gluten in its kitchen; shared: "
            "gluten is handled there too; unknown: not stated. Its declaration."
        ),
        "lactose_free_kitchen": "Same as gluten_free_kitchen, for milk.",
        "order_hours": (
            "Hours it takes orders by message or phone, per English weekday: "
            "lists of {open, close} in Israel time. null: not stated."
        ),
        "special_hours": (
            "Date overrides (YYYY-MM-DD): ranges of {open, close}, [] = closed "
            "that day, and an optional Hebrew note. null: none."
        ),
        "more_hours": (
            "Services with hours of their own beside the opening hours, e.g. a "
            "self-service fridge or a restaurant's kitchen: kind, always_open "
            "(true = 24/7), and hours per English weekday as lists of {open, "
            "close} when not always open. The business may be closed while one "
            "is open. Returned as stored, also while the business is on "
            "vacation (then nothing is open). null: none."
        ),
        "more_hours[].kind": (
            "One of self_service (a fridge or stand in self service), kitchen, "
            "takeout, delivery, breakfast, brunch, lunch, dinner, happy_hours "
            "(schemas.EXTRA_HOURS_KINDS)."
        ),
        "more_hours[].always_open": "true: open 24 hours, every day.",
        "more_hours[].hours": (
            "When not always open: per English weekday, lists of {open, close} "
            "in Israel time; a day absent = closed. null when always_open."
        ),
        **{
            f"more_hours[].hours.{d}{tail}": text
            for d in (
                "sunday",
                "monday",
                "tuesday",
                "wednesday",
                "thursday",
                "friday",
                "saturday",
            )
            for tail, text in (
                ("", f"{d.capitalize()}'s time ranges."),
                ("[].open", "Opens, HH:MM 24h, Israel time."),
                ("[].close", "Closes, HH:MM 24h."),
            )
        },
        "payment": (
            "How it is paid, as the business declared: methods (bit, paybox, "
            "bank_transfer, cash, credit_card), timing (advance, on_pickup, "
            "deposit), a Hebrew note, and its own payment link. Mehamakor takes "
            "no payment. null: not stated."
        ),
        "places": "Its places: branch (a store or site), pickup point or market stand (at most 20).",
        "places[].kind": "branch, pickup or market_stand.",
        "places[].main": "True for its main place.",
        "places[].label": "Its name (Hebrew); null when none.",
        "places[].city": "Its town (Hebrew).",
        "places[].opening_hours": "Hours there as written (Hebrew); null when none.",
        "places[].pickup_days": "Hebrew weekdays to collect there; null when not set.",
        "places[].order_by_day": "Hebrew weekday by which to order; null: none.",
        "places[].order_by_time": "HH:MM (Israel time) on order_by_day; null: none.",
        "places[].note": "A pickup note (Hebrew); null when none.",
        "sold_in_stores": "Stores that sell its products (Hebrew names).",
        "external_order_form": "Its own order form URL, outside Mehamakor; null when none.",
        "reservation_url": "Its table-booking page (Ontopo, Tabit…), outside Mehamakor; null when none.",
        "story": "The owner's story, shortened (Hebrew); null when none.",
        "established_year": "Year it was founded; null when not stated.",
        "order_days_ahead": "How many days ahead it asks customers to order; null when not stated.",
        "video": "A video link about it; null when none.",
        "delivery.nationwide": "True when it says it delivers anywhere in Israel.",
        "delivery.areas": "Towns it says it delivers to (Hebrew, at most 50).",
        "delivery.areas_total": "How many towns it delivers to in all (areas lists at most 50).",
        "delivery.offers_pickup": "Same as offers_pickup.",
        "delivery.walk_in_store": "Same as walk_in_store.",
        "delivery.sells_on_site": "Same as walk_in_store (older name).",
        "contact": "How to reach it.",
        "contact.page": "Its page on Mehamakor.",
        "contact.phone": "Phone, when the page shows it.",
        "contact.website": "Its website.",
        "contact.instagram": "Its Instagram.",
        **_PRODUCT,
        "products_total": "How many products it has in all.",
    },
    "list_categories": {
        "categories": "Every category.",
        "categories[].name": "Hebrew name, for search_businesses.",
        "categories[].slug": "English id, also accepted by search_businesses.",
    },
    "get_order_menu": {
        "business": "The business's name.",
        "url": "Its page on Mehamakor.",
        "takes_orders": (
            "True when it takes orders through Mehamakor. False: only the "
            "name and url follow; contact the business directly."
        ),
        "can_order_now": (
            "True when at least one pickup or delivery time is open (slots). "
            "Stock and the minimum order are checked by quote_order. Absent "
            "when takes_orders is false."
        ),
        "why_not": (
            "Why no order can be sent now, and what she can do instead; null "
            "when one can. Absent when takes_orders is false."
        ),
        "custom_request_days_ahead": (
            "When a number: the business takes personal requests (something "
            "not on the menu, priced by the business) on its page, for a day at "
            "least this many days ahead, even with no open time. null: it "
            "takes none. Absent when takes_orders is false."
        ),
        "payment": "How she pays: directly to the business, never on Mehamakor.",
        "approval": (
            "Who confirms an order: automatically on sending, or the business "
            "approves or declines each one. Tell her before she sends."
        ),
        "auto_confirm": (
            "True: an order for an open time is confirmed the moment it is "
            "sent (one with a weight-priced product still waits for the business)."
        ),
        "business_id_number": "The business's registration number, shown before ordering by law.",
        "min_order_ils": "Minimum order in shekels; null when none.",
        "cancel_cutoff_hours": "She can cancel up to this many hours before the time.",
        "day_orders": (
            "True: she picks a day only («השעה בתיאום»); each slot is a whole "
            "day and the business sets the hour when it confirms."
        ),
        "lead_time_hours": "Orders must be sent at least this many hours before the slot.",
        "products": "What can be ordered.",
        "products[].id": "Pass as product_id to quote_order and send_order.",
        "products[].name": "Product name (Hebrew).",
        "products[].price_ils": "Price in shekels (lowest, when it has sizes).",
        "products[].price_max_ils": "Highest price in shekels.",
        "products[].price_unit": "What the price is per.",
        "products[].price_is_estimate": "True when the final price depends on weight.",
        "products[].in_stock": "False: cannot be ordered now.",
        "products[].lead_days": "Days of notice it needs; null for none.",
        "products[].serve_hours": (
            "Served only between these hours ({start, end}, HH:MM Israel time): "
            "pick a slot that starts inside them; null: any hour."
        ),
        "products[].made_on_days": (
            "The weekdays it is made (sunday … saturday): pick a slot on one "
            "of them; null: every day."
        ),
        "products[].contains_alcohol": (
            "True: alcohol. She must declare she is 18 or over (age_declared) "
            "and pick a slot with alcohol_ok."
        ),
        "products[].variants": "Sizes or flavours; pass the chosen id as variant_id.",
        "products[].variants[].id": "Pass as variant_id.",
        "products[].variants[].name": "The size or flavour.",
        "products[].variants[].price_ils": "Its price in shekels.",
        "products[].variants[].price_is_estimate": "True when it depends on weight.",
        "products[].variants[].in_stock": "False: cannot be ordered now.",
        "products[].option_groups": (
            "Add-on groups of a dish (bread, sauces, extras). Each needs at "
            "least min_select and at most max_select picks; send them as "
            "option_ids on the quote_order line."
        ),
        "products[].option_groups[].id": "The group's id.",
        "products[].option_groups[].name": "The group (Hebrew).",
        "products[].option_groups[].min_select": "Fewest picks; 0 = optional.",
        "products[].option_groups[].max_select": "Most picks, repeats counted.",
        "products[].option_groups[].max_per_option": "Most of one option on one dish.",
        "products[].option_groups[].options": "The choices.",
        "products[].option_groups[].options[].id": "Pass in option_ids (repeat it for two).",
        "products[].option_groups[].options[].name": "The choice (Hebrew).",
        "products[].option_groups[].options[].price_ils": "Added to one dish, in shekels.",
        "products[].option_groups[].options[].size_prices_ils": (
            "When present: its price on a size, by the size's name, instead of price_ils."
        ),
        "products[].option_groups[].options[].in_stock": "False: cannot be picked now.",
        "slots": "The next open times (Israel time). Empty: nothing can be ordered now.",
        "slots[].start": "Pass as slot_start to send_order, as is.",
        "slots[].end": "When the window ends.",
        "slots[].fulfilment": "pickup or delivery.",
        "slots[].pickup_point": "The pickup point's name; null for the main address.",
        "slots[].pickup_location_id": "Pass as pickup_location_id with this slot.",
        "slots[].delivery_zone": "Pass as delivery_zone_name with a delivery slot.",
        "slots[].alcohol_ok": "False on a night hour: no order with alcohol on this slot.",
        "full_times": (
            "Times the business has no more room for (Israel time). They "
            "cannot be ordered; offer her the open slots instead, or her own "
            "check on the business page, which can email her if one frees up."
        ),
        "full_times[].start": "When the full window starts.",
        "full_times[].end": "When it ends.",
        "full_times[].fulfilment": "pickup or delivery.",
        "full_times[].pickup_point": "The pickup point's name; null for the main address.",
        "pickup_points": "Places to collect from.",
        "pickup_points[].id": "Its id (pickup_location_id).",
        "pickup_points[].label": "Its name.",
        "pickup_points[].city": "Its town.",
        "pickup_points[].address": "Its address.",
    },
    "quote_order": {
        "business": "The business's name.",
        "goods_ils": "Products total in shekels.",
        "delivery_fee_ils": "Delivery fee in shekels; 0 for pickup.",
        "total_ils": "What she pays the business, in shekels.",
        "total_is_estimate": "True when the final total depends on weight.",
        "cart_url": (
            "The business page with this cart already filled. Give it to her: "
            "she picks the time there and sends the order on the site."
        ),
    },
    "search_events": {
        **_ENVELOPE,
        "results[].title": "The event's name (Hebrew).",
        "results[].url": "Its page on Mehamakor.",
        "results[].category": _event_categories_doc(),
        "results[].date": "The day (YYYY-MM-DD).",
        "results[].start_time": "Start time (Israel); null when not set.",
        "results[].end_time": "End time; null when not set.",
        "results[].city": "Town.",
        "results[].place": "The place, as written.",
        "results[].lat": "Latitude of the event's own point; null when it has none.",
        "results[].lng": "Longitude of that point; null when it has none.",
        "results[].price_ils": "Entry price in shekels; 0 when free; null when the price is given on request.",
        "results[].price_on_request": "True when the business gives the price only when asked; send the customer to the business, never say it is free.",
        "results[].spots_left": "Places left; null when the event has no limit.",
        "results[].sign_up": "How to sign up, as its page offers it.",
        "results[].sign_up.method": "site_form: on its page (url); whatsapp or phone: use the matching channel only when sign_up.phone is present; external_url: the link in sign_up.url; none: no sign-up, just come.",
        "results[].sign_up.url": "The outside sign-up link when method is external_url and places are left; else null.",
        "results[].sign_up.phone": "The business's public signup number only when the page offers that contact action; null when full or unusable.",
        "results[].description": "Description, shortened.",
        **_business_link("results[].business"),
    },
    "search_experiences": {
        **_ENVELOPE,
        "results[].title": "The experience's name (Hebrew).",
        "results[].url": "Its page on Mehamakor.",
        "results[].category": "Its kind (Hebrew).",
        "results[].date": "Date of its first occasion; null when by arrangement or when that date has passed (see recurring_schedule and upcoming_dates).",
        "results[].start_time": "Start time; null when by arrangement.",
        "results[].duration_minutes": "How long it lasts.",
        "results[].by_arrangement": "True: you book a date with the business.",
        "results[].recurring_schedule": "When it repeats, as written; null when one-off.",
        "results[].upcoming_dates": "Next dates (at most 6).",
        "results[].city": "Town.",
        "results[].price_per_person_ils": "Price per person in shekels; null or 0 when free or when the price is given on request (price_on_request tells which).",
        "results[].price_on_request": "True when the business gives the price only when asked; send the customer to the business, never say it is free.",
        "results[].spots_left": "Places left; null when there is no limit.",
        "results[].min_participants": "It takes place only if at least this many sign up; null when there is no minimum.",
        "results[].course_meetings": "A course's meetings, soonest first; [] when it is not a course.",
        "results[].course_meetings[].date": "Meeting date.",
        "results[].course_meetings[].time": "Start time (HH:MM).",
        "results[].place_kind": "home: at the host's home; public: a public place. The street address is not public for either.",
        "results[].sign_up": "How to sign up, as its page offers it.",
        "results[].sign_up.method": "site_form: on its page (url); whatsapp or phone: use the matching channel only when sign_up.phone is present; external_url: the link in sign_up.url; none: no sign-up, just come.",
        "results[].sign_up.url": "The outside sign-up link when method is external_url and places are left; else null.",
        "results[].sign_up.phone": "The business's public signup number only when the page offers that contact action; null when full or unusable.",
        "results[].description": "Description, shortened.",
        **_business_link("results[].business"),
    },
    "search_group_buys": {
        **_ENVELOPE,
        "results[].title": "The group buy's name.",
        "results[].url": "Its page; joining happens there.",
        "results[].product": "What is bought.",
        "results[].unit": "The unit it is sold in.",
        "results[].price_per_unit": "Prices per unit.",
        "results[].price_per_unit.regular": "The business's usual price.",
        "results[].price_per_unit.group": "The group price now.",
        "results[].price_per_unit.currency": "Always ILS.",
        "results[].bulk_price": (
            "Quantity discount: a lower price for one order of at least"
            " min_units; null when the business set none."
        ),
        "results[].bulk_price.min_units": "Units one order needs for this price.",
        "results[].bulk_price.per_unit": "Price per unit for such an order, in shekels.",
        "results[].price_tiers": "Lower prices as more units are committed; null when the business set none.",
        "results[].price_tiers[].min_units": "Units committed in the group for this price.",
        "results[].price_tiers[].price": "Price per unit at that step, in shekels.",
        "results[].next_tier": "The next cheaper step; null when there is none ahead.",
        "results[].next_tier.units_needed": "More units the group needs to reach it.",
        "results[].next_tier.price": "Price per unit there, in shekels.",
        "results[].participants": "Who joined.",
        "results[].participants.joined": "How many joined so far.",
        "results[].participants.needed": "How many it needs to happen.",
        "results[].units_left": "Units still available; null when no cap.",
        "results[].joins_closed": "True: no more joining.",
        "results[].deadline": "Last time to join (Israel time).",
        "results[].city": "Town.",
        "results[].description": "Description, shortened.",
        "results[].allergens": "Allergens the business declared; null: not declared, []: none.",
        "results[].pickup": "Where and when to collect; null for a delivery-only buy with no pickup details.",
        "results[].pickup.place": "The pickup branch's name; null when not set.",
        "results[].pickup.city": "Town of the pickup branch.",
        "results[].pickup.address": "Street address; null when the business shows the town only.",
        "results[].pickup.start": "Pickup from (Israel time); null when not set.",
        "results[].pickup.end": "Pickup until (Israel time); null when not set.",
        "results[].pickup.note": "The business's pickup note, as written.",
        "results[].delivery_note": "The business's delivery note, as written; null when none.",
        "results[].fulfillment_note": "How the order reaches buyers, as written; null when none.",
        **_business_link("results[].business"),
    },
    "search_rescue_bags": {
        **_ENVELOPE,
        "available": "False: the surprise-bag feature is not running now.",
        "results[].url": "Its page; reserving happens there.",
        "results[].date": "Pickup day.",
        "results[].price": "What it costs.",
        "results[].price.amount": "Price in shekels.",
        "results[].price.currency": "Always ILS.",
        "results[].worth": "The usual value of what is inside; null when not stated.",
        "results[].worth.min": "Lowest value in shekels.",
        "results[].worth.max": "Highest value in shekels.",
        "results[].worth.currency": "Always ILS.",
        "results[].bags_left": "Bags still available.",
        "results[].pickup": "When and where to collect.",
        "results[].pickup.start": "Pickup from (Israel time).",
        "results[].pickup.end": "Pickup until.",
        "results[].pickup.city": "Town.",
        "results[].pickup.address": "Address.",
        "results[].lat": "Latitude of the pickup point, only when the business marked it exact; else null.",
        "results[].lng": "Longitude of that point; null with lat.",
        "results[].typical_items": "What is usually inside, as written.",
        "results[].allergens": "Allergens the business declared; null: not declared, []: none.",
        "results[].item": "A single named item instead of a surprise bag; null for a surprise bag.",
        "results[].item.name": "The item's name.",
        "results[].item.description": "Its description, shortened; null when none.",
        "results[].why_left": "Why it is offered: leftover, made_extra or cancelled_order; null when not given.",
        "results[].cancel_until": "Last time a reservation can be cancelled (Israel time).",
        **_business_link("results[].business"),
    },
    "search_recipes": {
        **_ENVELOPE,
        "results[].title": "The recipe's name.",
        "results[].url": "Its page.",
        "results[].description": "Description, shortened.",
        "results[].ingredients": "Ingredients, as written.",
        "results[].prep_time_min": "Prep time in minutes.",
        "results[].cook_time_min": "Cooking time in minutes.",
        "results[].total_time_min": "Prep plus cooking, in minutes.",
        "results[].servings": "How many it serves.",
        "results[].instructions": "The method, as written; shortened when very long (the page has all of it).",
        "results[].products": "Names of the business's products the recipe uses, as its page links them; [] when none.",
        **_business_link("results[].business"),
    },
    "list_my_orders": {
        "orders": "Her orders, newest first.",
        **_under("orders[].", _BUYER_ORDER_FIELDS),
        "total": "How many orders she has in all.",
        "shown": "How many are in this answer.",
        "next_offset": NEXT_OFFSET_DOC,
        "orders_url": "Her orders page on Mehamakor.",
    },
    "get_my_order": dict(_BUYER_ORDER_FIELDS),
    "send_order": _customer_write(
        {
            "business": "The business it goes to.",
            "already_sent": (
                "True when this confirmation had already sent the order: "
                "nothing new went out; tell her its status."
            ),
            "customer_name": "Her name, from her account.",
            "fulfilment": "pickup or delivery.",
            "slot_start": "The slot she picked, start (ISO 8601, Israel time).",
            "slot_end": "Its end (ISO 8601, Israel time).",
            "time_coordinated": "True: a day order; the business sets the hour when it confirms.",
            "place": "The pickup point or delivery zone, when the business has more than one; null otherwise.",
            "items": "Every line as the business will get it, priced now.",
            "items[].text": "The line as one phrase (weight for weighed goods): say this.",
            "items[].name": "The product.",
            "items[].variant": "The size or flavour; null when none.",
            "items[].qty": "How many (kilos, or steps of 100 g, for weighed goods).",
            "items[].price_unit": "unit, kg or 100g.",
            "items[].unit_price": f"Price of one, as text with a {_CUR} sign.",
            "items[].unit_price_agorot": "The same, in agorot.",
            "items[].price_is_estimate": "True when the price depends on weight.",
            "goods_ils": "Products total in shekels.",
            "goods_agorot": "The same, in agorot.",
            "delivery_fee_ils": "Delivery fee in shekels.",
            "delivery_fee_agorot": "The same, in agorot.",
            "total_ils": "What she will pay the business.",
            "total_agorot": "The same, in agorot.",
            "total_is_estimate": "True when the final total depends on weight.",
            "will_send": "Exactly what confirm=true will send.",
            "will_send.business": "The business's name.",
            "will_send.producer_id": "The business's id.",
            "will_send.items": "The cart.",
            "will_send.items[].product_id": "Product id.",
            "will_send.items[].variant_id": "Variant id, when chosen.",
            "will_send.items[].qty": "How many.",
            "will_send.items[].note": "Her note on the item.",
            "will_send.fulfilment": "pickup or delivery.",
            "will_send.slot_start": "The slot start, Israel time with its offset.",
            "will_send.pickup_location_id": "Pickup point id, when one.",
            "will_send.delivery_city": "Delivery town.",
            "will_send.delivery_address": "Delivery address.",
            "will_send.delivery_zone_name": "Delivery zone.",
            "will_send.note": "Her note on the order.",
            "will_send.age_declared": "She said she is 18 or over (alcohol).",
        }
    ),
    "cancel_my_order": _customer_write({}),
    "accept_order_change": _customer_write({}),
    "get_my_business": {
        "name": "Your business's name.",
        "slug": "Its id on the site.",
        "url": "Its public page.",
        "status": "Its state on the site (e.g. approved, pending).",
        "status_text": "The same, in Hebrew words.",
        "dashboard_url": "Your dashboard.",
    },
    "list_orders": {
        "orders": "Orders, soonest pickup or delivery time first.",
        **_under("orders[].", _OWNER_ORDER_FIELDS),
        "total": "How many in all.",
        "shown": "How many are in this answer.",
        "next_offset": NEXT_OFFSET_DOC,
        "dashboard_url": "Your orders on the dashboard.",
    },
    "get_order": dict(_OWNER_ORDER_FIELDS),
    "confirm_order": _owner_write(
        {
            "will_apply": "Exactly what confirm=true will do.",
            "will_apply.final_total_agorot": "The final total you set, in agorot.",
            "will_apply.handover_from": "The agreed hour, HH:MM Israel time; omitted for an hour order.",
            "will_apply.handover_to": "Requested end, HH:MM. When omitted, tell the owner the effective end below.",
            "will_apply.effective_handover_start": "Validated ISO start with Israel offset, for a day order.",
            "will_apply.effective_handover_end": "Validated ISO end with Israel offset, including the next date if the default hour crosses midnight. Show this to the owner, but repeat only the original input arguments when confirming.",
        }
    ),
    "decline_order": _owner_write(
        {
            "will_apply": "Exactly what confirm=true will do.",
            "will_apply.note": "Your reason, sent to the customer.",
        }
    ),
    "propose_order_change": _owner_write(
        {
            "will_apply": "Exactly what confirm=true will do.",
            "will_apply.slot_start": "The new time you offer.",
            "will_apply.total_agorot": "The new total you offer, in agorot.",
            "will_apply.note": "Your reason.",
            "will_apply.handover_from": "The agreed hour on the offered day, HH:MM Israel time; omitted for an hour order.",
            "will_apply.handover_to": "Requested end, HH:MM. When omitted, tell the owner the effective end below.",
            "will_apply.effective_handover_start": "Validated ISO start with Israel offset, for a day order.",
            "will_apply.effective_handover_end": "Validated ISO end with Israel offset, including the next date if the default hour crosses midnight. Show this to the owner, but repeat only the original input arguments when confirming.",
        }
    ),
}


# Owner page tools (services/mcp_owner_page.py, 08/12/2026).
_DAYS = ("sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday")
_RANGE: Docs = {"open": "Opens, HH:MM 24h, Israel time.", "close": "Closes, HH:MM 24h."}
_ORDER_WINDOW: Docs = {
    "order_window": (
        "When she takes orders, per weekday. A day missing = no orders that "
        "day; null = not stated."
    ),
    **{f"order_window.{d}": f"{d.capitalize()}'s time ranges." for d in _DAYS},
    **{f"order_window.{d}[].{k}": text for d in _DAYS for k, text in _RANGE.items()},
}
_PRODUCT_FIELDS: Docs = {
    "id": "The product's id, for update_product.",
    "name": "Its name (Hebrew).",
    "description": "Its description (Hebrew).",
    "price_min_ils": "Price in shekels (or the low end of a range). Null = not stated.",
    "price_max_ils": "The high end of a price range; null when one price.",
    "price_unit": "What the price is for (unit, kg, 100g, jar, ...).",
    "in_stock": "False = shown as out of stock.",
    "ingredients": "Ingredients as she wrote them (Hebrew).",
    "allergens": "Allergen codes it contains.",
    "may_contain": "Allergen codes it may contain (cross-contact).",
    "no_allergens": "True = she stated it has none of the listed allergens.",
    "storage_info": "Storage and shelf life (Hebrew).",
}
OWNER_PAGE_DOCS: dict[str, Docs] = {
    "get_my_page": {
        "name": "Your business's name.",
        "availability_state": (
            "accepting_orders, or a pause/vacation state shown on the page."
        ),
        "vacation_until": "Date she is back (YYYY-MM-DD); null on a pause = «סגור זמנית» (temporarily closed).",
        "opening_hours": "Opening hours as she wrote them (Hebrew free text); null = not stated.",
        **_ORDER_WINDOW,
        "special_hours": ("Dates with their own order hours (holidays). Empty = none."),
        "special_hours[].date": "The date, YYYY-MM-DD.",
        "special_hours[].ranges": "Order hours that date; empty = closed.",
        **{f"special_hours[].ranges[].{k}": t for k, t in _RANGE.items()},
        "special_hours[].note": "Her note for that date (Hebrew).",
        "payment": "How customers pay; null = not stated.",
        "payment.methods": "bit, paybox, bank_transfer, cash, credit_card.",
        "payment.timing": "advance, on_pickup or deposit; null = not stated.",
        "payment.note": "Her note on payment (Hebrew).",
        "payment.link": "Her own prepay link, when one.",
        "offers_delivery": "True when she delivers.",
        "delivery_fee_ils": "Delivery fee, whole shekels. 0 = free; null = not stated.",
        "free_delivery_above_ils": "Free delivery from this order total; null = none.",
        "delivery_min_order_ils": "Minimum order for delivery; null = none.",
        "order_days_ahead": "How many days ahead customers order; null = not stated.",
        "dashboard_url": "Where she edits the page herself.",
    },
    "list_my_products": {
        "products": "Her products, in the order shown on the page.",
        **_under("products[].", _PRODUCT_FIELDS),
        "total": "How many in all.",
        "shown": "How many are in this answer.",
        "next_offset": NEXT_OFFSET_DOC,
        "dashboard_url": "Where she edits products herself.",
    },
}
_PAGE_WRITE_ENVELOPE: Docs = {k: v for k, v in _WRITE_ENVELOPE.items() if k != "order"}
_PAGE_STATE: Docs = {
    k: v
    for k, v in OWNER_PAGE_DOCS["get_my_page"].items()
    if k.split(".")[0].split("[")[0]
    in {
        "order_window",
        "special_hours",
        "payment",
        "delivery_fee_ils",
        "free_delivery_above_ils",
        "delivery_min_order_ils",
        "order_days_ahead",
    }
}
_AVAILABILITY: Docs = {
    "state": "accepting_orders, or on_vacation (a break shown on the page).",
    "vacation_until": "Date she is back (YYYY-MM-DD); null on a pause = «סגור זמנית» (temporarily closed).",
}


def _states(prefixes: tuple[str, ...], fields: Docs) -> Docs:
    out: Docs = {}
    for prefix in prefixes:
        out[prefix] = {
            "will_apply": "Exactly what confirm=true will save.",
            "before": "These values on the page now.",
            "after": "These values once saved.",
        }.get(prefix, "")
        out.update(_under(f"{prefix}.", fields))
    return out


_PRODUCT_STATE: Docs = {"product_id": "The product."} | {
    k: v for k, v in _PRODUCT_FIELDS.items() if k != "id"
}
OWNER_PAGE_DOCS.update(
    {
        "update_page_details": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "before", "after"), _PAGE_STATE),
            "will_apply.clear": "Values it will remove from the page.",
            "page": "The changed values as saved.",
            **_under("page.", _PAGE_STATE),
            "dashboard_url": "Where she edits the page herself.",
        },
        "set_availability": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "before", "after"), _AVAILABILITY),
            "availability": "Her availability as saved.",
            **_under("availability.", _AVAILABILITY),
        },
        "update_product": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "before", "after"), _PRODUCT_STATE),
            "product": "The product as saved.",
            **_under("product.", _PRODUCT_FIELDS),
            "dashboard_url": "Where she edits products herself.",
        },
        "create_product": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "before", "after"), _PRODUCT_STATE),
            "before.products": "How many products the page has now.",
            "product": "The new product as saved.",
            **_under("product.", _PRODUCT_FIELDS),
            "dashboard_url": "Where she adds the photo.",
            "photo_hint": "A reminder to add a photo.",
        },
    }
)
OUTPUT_DOCS.update(OWNER_PAGE_DOCS)

# 13/12/2026: the ordering settings (services/mcp_owner_order_settings.py).
_ORDER_SETTINGS: Docs = {
    "enabled": "Customers can order on the site when the rest allows it.",
    "business_id_number": "Her business or ID number (9 digits), shown on the order form; null if none.",
    "auto_confirm": "Orders are approved by themselves, up to auto_confirm_slot_cap per slot.",
    "auto_confirm_slot_cap": "How many orders per slot are approved by themselves; null when auto_confirm is off.",
    "cancel_cutoff_hours": "Until how many hours before hand-over a customer may cancel.",
    "shabbat_observant": "No orders on Shabbat.",
    "min_order_ils": f"Smallest order, in {_CUR}; null for none.",
    "slot_minutes": "How long one hand-over slot is, in minutes.",
    "lead_time_hours": "How many hours ahead an order must be sent.",
    "time_mode": "slots: the customer picks an hour; day: she picks only the day.",
    "horizon_days": "How many days ahead customers can order.",
    "custom_requests": "Customers may send a personal request (something not on the menu).",
    "custom_lead_days": "How many days ahead a personal request must be sent.",
}
_PROFILE: Docs = {
    "description": "The page's main text about the business.",
    "short_description": "The short line under the business name; null if none.",
    "owner_bio": "A few words about the owner; null if none.",
    "phone": "The main phone number on her page.",
    "secondary_phone": "A second phone number; null if none.",
    "secondary_phone_label": "What the second number is for (e.g. the shop); null if none.",
    "primary_contact_method": "Which button customers press to reach her: whatsapp, phone, website, email, instagram, facebook, external_order or reservation.",
    "contact_email": "The email shown to customers; null if none.",
    "instagram": "Her Instagram handle; null if none.",
    "website": "Her website; null if none.",
    "facebook": "Her Facebook page; null if none.",
}
_PLACE: Docs = {
    "location_id": "The place's id, for update_opening_hours.",
    "kind": "branch, pickup (a pickup point) or market_stand.",
    "label": "Her name for the place; null if none.",
    "city": "The town.",
    "is_primary": "True for the business's main place.",
    "opening_hours": "Regular opening hours, as she writes them; null if none.",
}
_EVENT: Docs = {
    "event_id": "The event's id, for update_event.",
    "title": "The event's name.",
    "description": "What happens there; null if none.",
    "event_date": "The day, YYYY-MM-DD.",
    "event_time": "Start time, HH:MM:SS, Israel time; null if not set.",
    "end_time": "End time; null if not set.",
    "location": "Where exactly (an address or a place name); null if none.",
    "city": "The town.",
    "category": "שוק (market), קטיף (harvest), טעימות (tasting) or אחר (other).",
    "price": "Price in whole shekels; 0 is free unless price_on_request.",
    "price_on_request": "True when the page says the price is given on request.",
    "max_participants": "How many can sign up; null for no limit.",
    "registration_method": "How people sign up: site_form, whatsapp, phone, external_url or none.",
    "registration_url": "The outside sign-up link; null if none.",
    "registered_count": "How many signed up on the site.",
    "spots_left": "Places left; null for no limit.",
    "is_active": "False when the event was cancelled.",
    "url": "The event's page on the site.",
}
_EVENT_ARGS: Docs = {
    k: v
    for k, v in _EVENT.items()
    if k not in ("event_id", "registered_count", "spots_left", "url")
}
_GROUP_BUY: Docs = {
    "group_buy_id": "The group buy's id, for set_group_buy_status.",
    "title": "The group buy's name.",
    "product_name": "The one product it sells.",
    "unit": "The unit (e.g. ק״ג, יחידה); null if not set.",
    "price_per_unit_regular": "Her regular price per unit, in shekels.",
    "price_per_unit_group": "The group price per unit, in shekels.",
    "min_participants": "How many must join for it to go ahead.",
    "max_participants": "Most people who can join; null for no limit.",
    "max_units": "Most units in all; null for no limit.",
    "deadline": "When joining closes, ISO 8601.",
    "city": "The town.",
    "status": "open, funded (enough joined), fulfilled (handed over) or cancelled.",
    "commits_count": "How many people joined.",
    "units_left": "Units still free; null for no limit.",
    "pickup_starts_at": "When pickup starts; null if not set.",
    "pickup_ends_at": "When pickup ends; null if not set.",
    "units_total": "How many units were ordered in all.",
    "url": "The group buy's page on the site.",
}
_GROUP_BUY_ARGS: Docs = {
    "title": "The group buy's name.",
    "description": "What it is about.",
    "product_name": "The one product it sells.",
    "unit": "The unit.",
    "price_per_unit_regular": "Her regular price per unit, in shekels.",
    "price_per_unit_group": "The group price per unit, in shekels.",
    "min_participants": "How many must join for it to go ahead.",
    "max_participants": "Most people who can join.",
    "max_units": "Most units in all.",
    "deadline": "When joining closes.",
    "city": "The town.",
    "fulfillment_note": "How it is handed over.",
    "pickup_note": "Pickup details.",
    "delivery_note": "Delivery details.",
    "pickup_starts_at": "When pickup starts.",
    "pickup_ends_at": "When pickup ends.",
    "allergens": "Allergens in the product.",
    "allergens[]": "One allergen.",
}
_RESCUE_BAG: Docs = {
    "bag_id": "The bag offer's id, for cancel_rescue_bag.",
    "producer_location_id": "The pickup point (from list_my_locations).",
    "date": "The day it is for (YYYY-MM-DD, Israel).",
    "qty_total": "How many were published.",
    "qty_left": "How many are still free to reserve.",
    "status": "active or cancelled.",
    "pickup_start": "When pickup starts (UTC).",
    "pickup_end": "When pickup ends (UTC).",
    "leftover": "Bags not collected once the window closed.",
    "qty_donated": "How many of the leftovers she marked as donated.",
    "item_name": "The item's name; null for a surprise bag.",
    "reason": "Why there is surplus; null if not given.",
}
_RESCUE_ARGS: Docs = {
    "producer_location_id": "The pickup point.",
    "date": "The day (YYYY-MM-DD).",
    "qty_total": "How many.",
    "price_ils": "Price each, in shekels.",
    "value_min_ils": "Lowest worth of a bag, in shekels.",
    "value_max_ils": "Highest worth of a bag, in shekels.",
    "pickup_start": "When pickup starts.",
    "pickup_end": "When pickup ends.",
    "cancel_until": "Last time a reservation can be cancelled.",
    "product_id": "Her product it sells, for one known item.",
    "item_name": "The item's name, for one known item.",
    "item_description": "A line about the item.",
    "reason": "Why there is surplus.",
}
_RECIPE: Docs = {
    "recipe_id": "The recipe's id, for update_recipe and delete_recipe.",
    "title": "The recipe's name.",
    "description": "A line about it; null if none.",
    "ingredients": "The ingredients, one per line.",
    "instructions": "The steps, one per line.",
    "prep_time_min": "Preparation time in minutes; null if not set.",
    "cook_time_min": "Cooking time in minutes; null if not set.",
    "servings": "How many it serves; null if not set.",
    "product_ids": "Her products linked to it.",
    "status": "pending (waiting for a check), approved, needs_revision or rejected.",
    "published": "True when it shows on her page.",
    "has_photo": "True when it has a photo.",
    "url": "Its page on the site; null while it is not shown.",
}
_RECIPE_ARGS: Docs = {
    k: v
    for k, v in _RECIPE.items()
    if k not in ("recipe_id", "status", "published", "has_photo", "url")
}
_REVIEW: Docs = {
    "review_id": "The review's id, for reply_to_review.",
    "stars": "1 to 5.",
    "text": "What the customer wrote; null for stars only.",
    "created_at": "When it was written (UTC).",
    "hidden": "True when Mehamakor took it down; it is not on her page.",
    "reply": "Her public reply; null if none.",
    "reply_at": "When she replied (UTC); null if none.",
}
_WINDOW: Docs = {
    "last_7d": "The last 7 days.",
    "last_30d": "The last 30 days.",
    "total": "All time.",
}
_STAT_WINDOWS: Docs = {
    "profile_views": "Visits to her page.",
    "search_appearances": "Times she showed in a search on the site.",
    "whatsapp_clicks": "Taps on her WhatsApp button.",
    "contact_clicks": "Taps on her other contact buttons.",
    "share_visits": "Visits through a link she shared.",
}
_WORKSHOP: Docs = {
    "workshop_id": "The workshop's id, for update_workshop.",
    "title": "The workshop's name.",
    "status": "pending (waiting for Mehamakor), approved (on the site), changes_requested or rejected.",
    "description": "What happens in the workshop.",
    "category": "Its kind, in Hebrew (e.g. בישול, אפייה).",
    "event_date": "The day, YYYY-MM-DD; null when it has several dates or is by arrangement.",
    "event_time": "Start time, Israel time; null if not set.",
    "by_arrangement": "True when a date is set with each customer.",
    "duration_minutes": "How long it lasts; null if not set.",
    "city": "The town.",
    "max_participants": "Most people per date; null for no limit.",
    "min_participants": "Fewest people for it to take place; null if none.",
    "participants_count": "Her own count of people who signed up off the site.",
    "registered_count": "How many signed up on the site.",
    "spots_left": "Places left; null for no limit or when it has several dates.",
    "sessions": "Its dates, when it has several.",
    "sessions[]": "One date.",
    "sessions[].date": "The day, YYYY-MM-DD.",
    "sessions[].time": "Start time.",
    "sessions[].participants_count": "Her own count for that date.",
    "sessions[].registered_count": "Signed up on the site for that date.",
    "sessions[].spots_left": "Places left on that date; null for no limit.",
    "price_per_person": "Price per person in shekels; null or 0 is free unless price_on_request.",
    "price_on_request": "True when the page says the price is given on request.",
    "requirements": "What to bring or know; null if none.",
    "is_recurring": "True for a workshop that repeats.",
    "recurring_schedule": "When it repeats, in her words; null if none.",
    "registration_method": "How people sign up: site_form, whatsapp, phone or external_url.",
    "registration_url": "The outside sign-up link; null if none.",
    "is_active": "False when it was cancelled.",
    "admin_feedback": "What Mehamakor asked her to change; null if nothing.",
    "url": "The workshop's page on the site.",
}
_WORKSHOP_ARGS: Docs = {
    k: v
    for k, v in _WORKSHOP.items()
    if k
    not in (
        "workshop_id",
        "status",
        "registered_count",
        "spots_left",
        "url",
        "admin_feedback",
    )
    and not k.endswith((".registered_count", ".spots_left"))
}
_ORDERABLE: Docs = {
    "customers_can_order": "True when a customer can order on her page right now.",
    "why_not": "Each reason customers cannot order now, in words to repeat to her; empty when they can.",
    "why_not[]": "One reason.",
    "dashboard_url": "Where she manages ordering herself, including the hand-over times.",
}
OUTPUT_DOCS.update(
    {
        "get_order_settings": {
            "settings": "Her ordering settings as saved (the defaults, ordering off, if never saved).",
            **_under("settings.", _ORDER_SETTINGS),
            "hand_over_times": "The weekly times she hands orders over (set in the dashboard).",
            "hand_over_times[].day": "Day of the week, in English.",
            "hand_over_times[].start": "Start, HH:MM, Israel time.",
            "hand_over_times[].end": "End, HH:MM, Israel time.",
            "hand_over_times[].fulfilment": "pickup or delivery.",
            **_ORDERABLE,
        },
        "get_my_profile": {
            **_under("", _PROFILE),
            "dashboard_url": "Where she edits the page herself.",
        },
        "update_business_profile": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "before", "after"), _PROFILE),
            "will_apply.clear": "Fields it will remove from the page.",
            "note": "Something she should know before she says yes.",
            "page": "The changed texts as saved.",
            **_under("page.", _PROFILE),
            "dashboard_url": "Where she edits the page herself.",
        },
        "delete_product": {
            **_PAGE_WRITE_ENVELOPE,
            "will_apply": "Exactly what confirm=true will do.",
            "will_apply.product_id": "The product it will remove.",
            "before": "The product on the page now.",
            "after": "What is left once confirmed.",
            "before.product": "The product as it is now.",
            **_under("before.product.", _PRODUCT_FIELDS),
            "after.product": "null: the product will be gone.",
            "note": "Something she should know before she says yes.",
            "removed": "True: the product is off her page.",
            "hidden_only": "True when a connected shop still sends this product, so it was hidden, not deleted.",
            "dashboard_url": "Where she manages her products herself.",
        },
        "list_my_locations": {
            "locations": "The places of her business, the main one first.",
            **_under("locations[].", _PLACE),
            "dashboard_url": "Where she edits her places herself.",
        },
        "update_opening_hours": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(
                ("will_apply", "before", "after"),
                {
                    "opening_hours": "The place's regular opening hours, as she writes them; null if none."
                },
            ),
            "will_apply.location_id": "The place it will change.",
            "location": "The place as saved.",
            **_under("location.", _PLACE),
            "dashboard_url": "Where she edits her places herself.",
        },
        "list_my_events": {
            "events": "Her events, newest date first, cancelled ones included.",
            **_under("events[].", _EVENT),
            "dashboard_url": "Where she manages her events herself.",
        },
        "create_event": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(
                ("will_apply", "after"),
                {
                    **_EVENT_ARGS,
                    "repeat_weekly_until": "The last week the event repeats; null for once.",
                },
            ),
            "before": "How many events she has now.",
            "before.events": "The count.",
            "event": "The new event as saved (the first one when it repeats).",
            **_under("event.", _EVENT),
            "created_count": "How many events were added (more than 1 when it repeats weekly).",
            "photo_hint": "A reminder to add a photo in the dashboard.",
            "dashboard_url": "Where she manages her events herself.",
        },
        "update_event": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "before", "after"), _EVENT_ARGS),
            "will_apply.event_id": "The event it will change.",
            "event": "The event as saved.",
            **_under("event.", _EVENT),
            "dashboard_url": "Where she manages her events herself.",
        },
        "list_my_group_buys": {
            "group_buys": "Her group buys, newest first.",
            **_under("group_buys[].", _GROUP_BUY),
            "dashboard_url": "Where she manages her group buys herself.",
        },
        "create_group_buy": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "after"), _GROUP_BUY_ARGS),
            "before": "How many of her group buys are running now.",
            "before.running": "The count.",
            "note": "Something she should know before she says yes.",
            "group_buy": "The new group buy as saved.",
            **_under("group_buy.", _GROUP_BUY),
            "dashboard_url": "Where she manages her group buys herself.",
        },
        "set_group_buy_status": {
            **_PAGE_WRITE_ENVELOPE,
            "will_apply": "What the confirm will apply.",
            "will_apply.group_buy_id": "The group buy it will change.",
            "will_apply.status": "The status it will get.",
            "before": "The status now.",
            "before.status": "The status now.",
            "after": "The status after.",
            "after.status": "The status after.",
            "group_buy": "The group buy as saved.",
            **_under("group_buy.", _GROUP_BUY),
            "dashboard_url": "Where she manages her group buys herself.",
        },
        "list_my_rescue_bags": {
            "rescue_bags": "Her bags for today and tomorrow.",
            **_under("rescue_bags[].", _RESCUE_BAG),
            "dashboard_url": "Where she manages her rescue bags herself.",
        },
        "create_rescue_bag": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "after"), _RESCUE_ARGS),
            "before": "How many bag offers she has for today and tomorrow.",
            "before.bags_listed": "The count.",
            "note": "Something she should know before she says yes.",
            "bag_id": "The new bag offer's id.",
            "status": "Its status.",
            "dashboard_url": "Where she manages her rescue bags herself.",
        },
        "cancel_rescue_bag": {
            **_PAGE_WRITE_ENVELOPE,
            "will_apply": "What the confirm will apply.",
            "will_apply.bag_id": "The bag offer it will cancel.",
            "before": "The offer now.",
            "before.status": "Its status now.",
            "before.reserved": "How many are reserved now.",
            "after": "The offer after.",
            "after.status": "Its status after.",
            "bag_id": "The bag offer.",
            "status": "Its status.",
            "dashboard_url": "Where she manages her rescue bags herself.",
        },
        "list_my_recipes": {
            "recipes": "Her recipes, newest first.",
            **_under("recipes[].", _RECIPE),
            "dashboard_url": "Where she manages her recipes herself.",
        },
        "create_recipe": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "after"), _RECIPE_ARGS),
            "before": "How many recipes she has now.",
            "before.recipes": "The count.",
            "note": "Something she should know before she says yes.",
            "recipe": "The new recipe as saved.",
            **_under("recipe.", _RECIPE),
            "dashboard_url": "Where she manages her recipes herself.",
        },
        "update_recipe": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "before", "after"), _RECIPE_ARGS),
            "will_apply.recipe_id": "The recipe it will change.",
            "note": "Something she should know before she says yes.",
            "recipe": "The recipe as saved.",
            **_under("recipe.", _RECIPE),
            "dashboard_url": "Where she manages her recipes herself.",
        },
        "delete_recipe": {
            **_PAGE_WRITE_ENVELOPE,
            "will_apply": "What the confirm will apply.",
            "will_apply.recipe_id": "The recipe it will delete.",
            "before": "The recipe now.",
            "before.title": "Its name.",
            "before.published": "Whether it shows on her page.",
            "after": "After the confirm.",
            "after.deleted": "True: it will be gone.",
            "dashboard_url": "Where she manages her recipes herself.",
        },
        "list_my_reviews": {
            "reviews": "Reviews of her business, newest first.",
            **_under("reviews[].", _REVIEW),
            "dashboard_url": "Where she reads and answers reviews herself.",
        },
        "reply_to_review": {
            **_PAGE_WRITE_ENVELOPE,
            "will_apply": "What the confirm will apply.",
            "will_apply.review_id": "The review it answers.",
            "will_apply.reply": "Her reply; empty removes it.",
            "before": "The reply now.",
            "before.reply": "Her reply now; null if none.",
            "after": "The reply after.",
            "after.reply": "Her reply after; null when removed.",
            "review": "The review as saved.",
            **_under("review.", _REVIEW),
            "dashboard_url": "Where she reads and answers reviews herself.",
        },
        "get_my_stats": {
            **{
                **_STAT_WINDOWS,
                **{
                    f"{metric}.{key}": text
                    for metric in _STAT_WINDOWS
                    for key, text in _WINDOW.items()
                },
            },
            "follower_count": "People who saved her business.",
            "new_followers_this_week": "Of them, new in the last 7 days.",
            "average_rating": "Average stars; 0 with no reviews.",
            "total_reviews": "How many reviews count toward it.",
            "conversion_rate": "Contact taps per 100 page visits, last 30 days.",
            "group_buy_joins_30d": "Joins to her group buys, last 30 days.",
            "group_buy_joins_30d.people": "How many people joined.",
            "group_buy_joins_30d.units": "How many units they took.",
            "top_cities": "Up to 5 cities her visits come from, most first.",
            "top_cities[].city": "The city.",
            "top_cities[].count": "Visits from it.",
            "dashboard_url": "Where she sees the full numbers.",
        },
        "list_my_workshops": {
            "workshops": "Her workshops, newest first.",
            **_under("workshops[].", _WORKSHOP),
            "dashboard_url": "Where she manages her workshops herself.",
        },
        "create_workshop": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(
                ("will_apply", "after"),
                {
                    **_WORKSHOP_ARGS,
                    "location_type": "home (her address stays private) or public.",
                },
            ),
            "before": "How many workshops she has now.",
            "before.workshops": "The count.",
            "note": "Something she should know before she says yes.",
            "workshop": "The new workshop as saved.",
            **_under("workshop.", _WORKSHOP),
            "photo_hint": "A reminder to add a photo in the dashboard.",
            "dashboard_url": "Where she manages her workshops herself.",
        },
        "update_workshop": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "before", "after"), _WORKSHOP_ARGS),
            "will_apply.workshop_id": "The workshop it will change.",
            "note": "Something she should know before she says yes.",
            "workshop": "The workshop as saved.",
            **_under("workshop.", _WORKSHOP),
            "dashboard_url": "Where she manages her workshops herself.",
        },
        "update_order_settings": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "before", "after"), _ORDER_SETTINGS),
            "warning": "Something she should know before she says yes.",
            "page_change": "What her public page will say differently after this save. Tell her.",
            "page_change.order_days_ahead": "The days-ahead line on her page.",
            "page_change.order_days_ahead.before": "Days it states now.",
            "page_change.order_days_ahead.after": "Days it will state; null = the line comes off.",
            "settings": "Her ordering settings as saved.",
            **_under("settings.", _ORDER_SETTINGS),
            **_ORDERABLE,
        },
    }
)


def _node(tree: dict[str, Any], parts: list[str]) -> dict[str, Any]:
    node = tree
    for part in parts:
        if part.endswith("[]"):
            prop = node.setdefault("properties", {}).setdefault(part[:-2], {})
            node = prop.setdefault("items", {})
        else:
            node = node.setdefault("properties", {}).setdefault(part, {})
    return node


def output_schema(tool: str) -> dict[str, Any]:
    """The tool's outputSchema: descriptions only, nothing a result can fail."""
    tree: dict[str, Any] = {"type": "object"}
    for path, text in OUTPUT_DOCS[tool].items():
        parts = path.split(".")
        node = _node(tree, parts[:-1])
        last = parts[-1]
        if last.endswith("[]"):
            item = _node(node, [last])
            item["description"] = text
        else:
            node.setdefault("properties", {}).setdefault(last, {})["description"] = text
    return tree


def undocumented(tool: str, result: Any) -> list[str]:
    """Field paths in a result with no line in OUTPUT_DOCS (for the tests)."""
    docs = OUTPUT_DOCS.get(tool)
    if docs is None:
        return [f"{tool}: no entry"]
    missing: list[str] = []

    def walk(value: Any, prefix: str) -> None:
        if isinstance(value, dict):
            for key, sub in value.items():
                path = f"{prefix}{key}"
                if path not in docs:
                    missing.append(path)
                walk(sub, f"{path}.")
        elif isinstance(value, list):
            base = prefix[:-1] + "[]"
            for sub in value:
                if isinstance(sub, (dict, list)):
                    walk(sub, f"{base}.")
                elif base not in docs and prefix[:-1] not in docs:
                    missing.append(base)

    walk(result, "")
    return sorted(set(missing))


# DO NOT move this import up: mcp_output_docs_admin reads names defined above
# while this module is still loading (the admin docs left this file at the
# 1,500-line cap, 14/12/2026, MEH-2109).
from app.services.mcp_output_docs_admin import ADMIN_OUTPUT_DOCS  # noqa: E402

OUTPUT_DOCS.update(ADMIN_OUTPUT_DOCS)
