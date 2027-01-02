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
from app.utils.weekdays import DAY_KEYS


# MEH-2109 (14/12): the category words come from the site's list, so a renamed
# category can't leave the agent reading the old word here.
def _event_categories_doc() -> str:
    from app.constants import EVENT_CATEGORIES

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
    "supervision": (
        "Who supervises its kashrut, by a document Mehamakor checked: bodies "
        "(names), kosher, note. kosher false: it has NO rabbinate certificate, "
        "so never call it kosher; name the body and say the note. Null: none."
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
        'True = on a break with no return date; the page says "סגור זמנית". '
        "It takes no orders."
    ),
    "opens_on": (
        "Date (YYYY-MM-DD) it opens, while that is still ahead; the page says "
        '"נפתח ב־…" and it takes no orders before it. Null = already open.'
    ),
    "in_season": (
        "The category slug in season this month for what it sells (e.g. "
        "honey, or fruit / veg when a crop it names is in season), from the "
        "calendar; null otherwise. The in_season search filter matches this "
        "or an editor's mark."
    ),
    "grass_fed": "True when the business declares grass-fed animals (its declaration).",
    "reservist_owned": "True when the business declares it is owned by a reservist (a site badge).",
    "price_range": 'Its starting price as text (Hebrew, e.g. "מ-₪65/ק״ג", or "28₪" / "35₪–60₪" when it gave only numbers); null when not set.',  # guard-ok: an example of the stored text, read by AI clients
}

_PRODUCT: Docs = {
    "products": "Its products, as on its page (at most 30).",
    "products[].name": "The product's name (Hebrew).",
    "products[].description": "Its description, shortened.",
    "products[].price": "Its price; null when the business shows none.",
    "products[].price.min": "Lowest price in shekels, over the sizes in stock.",
    "products[].price.max": "Highest price in shekels, over the sizes in stock; equals min when one price, null when a size has no price yet.",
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
    "products[].sold_from": "First pickup day it is sold (YYYY-MM-DD, Israel); null: already on sale.",
    "products[].sold_until": "Last pickup day it is sold (YYYY-MM-DD, Israel); null: no end date.",
    "products[].min_order_qty": "Fewest units one order may take, sizes together; null: no minimum.",
    "products[].order_qty_step": "Ordered in multiples of this; null: any number.",
    "products[].sold_out": "True: out of stock now. Known only for a business that takes orders on the site; else false.",
    "products[].variants": "Sizes or flavours.",
    "products[].variants[].name": "The size or flavour.",
    "products[].variants[].price_ils": "Its price in shekels; null when not set, or when the product has a range.",
    "products[].variants[].in_stock": "False: not available now.",
    "products[].variants[].instead_of_ils": "Only during a percent sale: the size's regular price; price_ils is charged now.",
    "products[].made_by": (
        "Set when another business makes it and this one sells it: that "
        "business's name and slug."
    ),
    "products[].made_by.name": "The maker's name.",
    "products[].made_by.slug": "The maker's slug (get_business).",
    "products[].kosher_stamp": "The kashrut supervisor named on its packaging; null when none.",
    "products[].sale": "A running sale; null when none. price_ils is charged now; instead_of_ils is its regular price. With percent, both are of the cheapest size in stock and variants has each size.",
    "products[].sale.price_ils": "The sale price in ILS, the price an order is charged.",
    "products[].sale.percent": "Percent off every size, when the sizes have prices of their own; null for a sale price.",
    "products[].sale.instead_of_ils": "Its regular price in ILS, the price it was sold at before the sale.",
    "products[].sale.ends_at": "When the sale ends (ISO 8601).",
    "products[].deal": 'A quantity deal ("3 ב-100"); null when none. Every qty of the product cost price_ils together; the rest the usual price.',
    "products[].deal.qty": "How many make the deal.",
    "products[].deal.price_ils": "What that many cost together, in ILS.",
    "products[].quantity_discounts": "Percent off from a quantity, lowest step first; never together with deal. The highest step reached applies to every unit in the order.",
    "products[].quantity_discounts[].min_qty": "From how many units of the product.",
    "products[].quantity_discounts[].percent": "Percent off the unit price.",
}

# MEH-4293: without it an AI app tells her the parcel comes 08:00-20:00.
_FULFILMENT = (
    "pickup, delivery or shipping (a parcel sent anywhere in Israel). For "
    "shipping, slot_start is only the day it is sent: never state an hour."
)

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
    "tracking_number": "A sent parcel's tracking number, if the business wrote one.",
    "fulfilment": _FULFILMENT,
    "slot_start": (
        "When the pickup or delivery window she chose starts (ISO 8601, Israel "
        "time with its offset). If agreed_start is set, say that hour instead."
    ),
    "slot_end": "When it ends (ISO 8601, Israel time with its offset).",
    "time_coordinated": (
        'True: she picked a day only ("השעה בתיאום"); the business sets the '
        "hour. agreed_start says it once set or proposed."
    ),
    "agreed_start": (
        "The hand-over hour, start (ISO 8601, Israel time): agreed, offered in "
        "a change proposal, or a later hour because the business runs late; "
        "null until then. When set, this is the hour to say (as an offer only, "
        "while status is change_proposed)."
    ),
    "agreed_end": "The hand-over hour, end (ISO 8601, Israel time); null until set.",
    "pickup_address": "Where to collect, for a pickup; null for a delivery.",
    "items": "What she ordered.",
    "items[].name": "The product.",
    "items[].variant": "The size or flavour; null when none.",
    "items[].options": 'The add-ons picked for each unit (bread, sauces, "בלי בצל"); empty when none.',
    "items[].options[].group": "The add-on group, as it was named when the order was sent.",
    "items[].options[].name": "The add-on.",
    "items[].options[].qty": "How many of it on each unit.",
    "items[].qty": "How many.",
    "items[].unit_price": f'Price of one, as text with a {_CUR} sign (e.g. "12.50 {_CUR}").',
    "items[].unit_price_agorot": "The same price as a number, in agorot.",
    "items[].deal_saving_agorot": 'What a quantity deal ("3 ב-100" or percent) took off this line, in agorot; 0 when none. The line costs qty × unit price, less this.',
    "items[].price_is_estimate": (
        "True when the price depends on weight; the business sets the final price."
    ),
    "items[].note": "Her note on this item.",
    "total": f"What she pays in all, the delivery fee included, as text with a {_CUR} sign: the final one once set, else the estimate. Null on a custom request with no price agreed yet.",
    "total_agorot": f"The same total as a number, in agorot (1 {_CUR} = 100).",
    "goods": "The products alone, without the delivery fee.",
    "goods_agorot": "The same, in agorot.",
    "delivery_fee": f'The delivery fee, already in total, as text with a {_CUR} sign; null or "0 {_CUR}" for a pickup.',
    "delivery_fee_agorot": "The same, in agorot.",
    "prepay_link": "The business's own link to pay ahead; null when it takes no payment ahead.",
    "is_custom": 'True for a custom request ("בקשה אישית"): no lines; the business answers with a price.',
    "left_to_pay": f'What is left to pay, less any payment the business logged, as text with a {_CUR} sign; "0 {_CUR}" once it marked the order paid. Null when the order is closed or has no price yet.',
    "left_to_pay_agorot": "The same, in agorot.",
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
    "punch_card": "Her punch card at this business; null when it has none.",
    "punch_card.stamps": "Orders counted on the card so far.",
    "punch_card.needed": "How many orders fill the card.",
    "punch_card.reward": "What she gets for a full card, in the business's words.",
    "punch_card.full": "True: the card is full, and the gift is hers with her next order.",
    "punch_card.active": "False when the business switched the card off; no new stamps.",
    "refund_note": (
        "True on a cancelled order she may already have paid for: the money went "
        "straight to the business, so she asks the business about a refund."
    ),
    "proposal": "The change the business offers; null unless change_proposed.",
    "proposal.slot_start": "The new time it offers, start (ISO 8601 with a UTC offset; say it in Israel time).",
    "proposal.slot_end": "The new time it offers, end (ISO 8601 with a UTC offset; say it in Israel time).",
    "proposal.total": f"The new total it offers, the delivery fee included, as text with a {_CUR} sign.",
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
    "tracking_number": "A sent parcel's tracking number, if she wrote one.",
    "fulfilment": _FULFILMENT,
    "slot_start": (
        "When the window the customer chose starts (ISO 8601, Israel time with "
        "its offset). If agreed_start is set, that hour replaced it."
    ),
    "slot_end": "When it ends (ISO 8601, Israel time with its offset).",
    "time_coordinated": (
        'True: the customer picked a day only ("השעה בתיאום"). Confirming or '
        "proposing a change needs handover_from, the hour you agree."
    ),
    "agreed_start": (
        "The hand-over hour you agreed, or moved to when running late, start "
        "(ISO 8601, Israel time); null until set. When set, it is the hour to say."
    ),
    "agreed_end": "The agreed hour, end (ISO 8601, Israel time); null until set.",
    "customer_name": "Who ordered, or that it is hidden: names need the customer details switch.",
    "gift_recipient_name": "Who a gift order is delivered to; the customer still pays, so nothing is collected at the door. Null when it is not a gift; hidden like customer_name.",
    "if_runs_out": (
        "What the customer asked for if a product runs out: replace (something"
        " similar) or ask (speak to them first); null: take it off the order."
    ),
    "gift_message": "The greeting the customer wrote for the gift; null when none, hidden like customer_name.",
    "total": f"What the customer pays in all, the delivery fee included, as text with a {_CUR} sign: final once set, else the estimate. Null on a custom request with no price agreed yet.",
    "total_agorot": f"The same total as a number, in agorot (1 {_CUR} = 100).",
    "goods": "The products alone, without the delivery fee. A new final total or offer is set in these terms.",
    "goods_agorot": "The same, in agorot.",
    "is_custom": 'True for a custom request ("בקשה אישית"): no lines, the customer\'s text is in the note, priced by your proposal.',
    "paid": "True once you marked it paid in the dashboard.",
    "items": "What was ordered.",
    "items[]": "One line: quantity × product.",
    "items[].line_id": "The line's id, for edit_order_items; in get_order and after a write.",
    "items[].name": "The product.",
    "items[].variant": "The size or flavour; null when none.",
    "items[].options": 'The add-ons picked for each unit (bread, sauces, "בלי בצל"); empty when none.',
    "items[].options[].group": "The add-on group, as it was named when the order was sent.",
    "items[].options[].name": "The add-on.",
    "items[].options[].qty": "How many of it on each unit.",
    "items[].qty": "How many.",
    "items[].unit_price": f'Price of one, as text with a {_CUR} sign (e.g. "12.50 {_CUR}").',
    "items[].unit_price_agorot": "The same price as a number, in agorot.",
    "items[].deal_saving_agorot": 'What a quantity deal ("3 ב-100" or percent) took off this line, in agorot; 0 when none. The line costs qty × unit price, less this.',
    "items[].price_is_estimate": "True when the price depends on weight.",
    "items[].price_unit": (
        "unit, kg or 100g. For kg, qty is kilos; for 100g, qty is steps of 100 g "
        '(qty 3 = 300 g), so say the weight, never "3 ×".'
    ),
    "items[].note": "The customer's note on this item.",
    "estimated_total": f"The products at ordering time, before delivery, as text with a {_CUR} sign; null for a custom request, which had no price then.",
    "estimated_total_agorot": "The same, in agorot.",
    "final_total": f"The products total you set, before delivery, as text with a {_CUR} sign; null until set.",
    "final_total_agorot": "The same, in agorot; null until set.",
    "delivery_fee": f'Delivery fee, already in total, as text with a {_CUR} sign; null or "0 {_CUR}" for a pickup or a free delivery.',
    "delivery_fee_agorot": "The same, in agorot.",
    "guests": "For a custom request: how many guests; null when not stated.",
    "pickup_code_required": (
        "True: the customer has a 4-digit code to say at the hand-over. The "
        "code is not shown here or in the dashboard; she reads it from the customer."
    ),
    "delivery_city": "Delivery town; null for a pickup.",
    "customer_note": "The customer's note on the order; hidden like customer_name.",
    "owner_note": "She has a private note on this order; its text is only in the dashboard.",
    "proposal": "The change you offered; null unless change_proposed.",
    "proposal.slot_start": "Offered time, start (ISO 8601 with a UTC offset; say it in Israel time).",
    "proposal.slot_end": "Offered time, end (ISO 8601 with a UTC offset; say it in Israel time).",
    "proposal.total": f"Offered total, the delivery fee included, as text with a {_CUR} sign.",
    "proposal.total_agorot": "The same, in agorot.",
    "proposal.note": "Your reason.",
    "punch_card": "This customer's punch card (list_orders and get_order); null when there is none.",
    "punch_card.stamps": "Orders counted on the card so far.",
    "punch_card.needed": "How many orders fill the card.",
    "punch_card.reward": "The gift you promised.",
    "punch_card.gift_order_id": "Set while the gift is owed: give it with this order, then pass this id to mark_punch_gift.",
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


_CUSTOMER_PAYS: Docs = {
    "customer_pays": f"On a preview with a new price: what the customer will pay in all, the delivery fee included, as text with a {_CUR} sign. Say this sum to her.",
    "customer_pays_agorot": "The same, in agorot.",
}


def _owner_write(extra: Docs) -> Docs:
    return {**_WRITE_ENVELOPE, **_under("order.", _OWNER_ORDER_FIELDS), **extra}


# MEH-2109: the customer's sign-ups and bag reservations.
_TAKE: Docs = {
    "preview": "True: nothing was done yet; show it and ask her.",
    "applied": "True when the place or bag is taken.",
    "confirm_token": _WRITE_ENVELOPE["confirm_token"],
    "next_step": "What to do next.",
    "url": "The item's page.",
    "seller": "Who sells, when it is a paid sale.",
    "seller.name": "The seller's name.",
    "seller.city": "The seller's town.",
}
_SIGN_UP: Docs = {
    **_TAKE,
    "sent_to_business": "Which of her account's details the business receives.",
    "schedule": "The host's usual times, when no date is open.",
    "already_signed_up": "True when she was signed up before; nothing new.",
    "title": "The event or workshop.",
    "city": "Where it is.",
    "date": "Which date; null when arranged later with the host.",
    "time": "Start time, Israel.",
    "party_size": "How many people.",
    "outcome": "registered, waitlisted, or interested (no date yet).",
    "price_per_person_ils": "In shekels; null when none is stated.",
    "price_on_request": "True when the price is agreed with the host.",
    "places_left": "Open places; null when there is no limit.",
    "choose_a_date": "The open dates, when she has not chosen one.",
    "choose_a_date[].session_date": "YYYY-MM-DD",
    "choose_a_date[].session_time": "HH:MM",
}


OUTPUT_DOCS: dict[str, Docs] = {
    "search_businesses": {
        **_ENVELOPE,
        "next_cursor": NEXT_CURSOR_DOC,  # MEH-4548
        "corrected_query": (
            "When nothing matched the words as typed: the corrected words the "
            "results are for. Tell her. null: the words were not changed."
        ),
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
        "visits_by_arrangement": (
            "True: a visit is arranged with the business first; opening_hours "
            "are not walk-in hours."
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
            for d in DAY_KEYS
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
    "get_site_info": {
        "topic": "The topic asked for.",
        "url": "The page on this topic. Give it to the user.",
        "questions": "Questions and the site's own answers.",
        "questions[].question": "The question.",
        "questions[].answer": "The answer, word for word.",
        "questions[].url": "The page the answer sends to, when there is one.",
        "prices": "What a business pays, one rule a line, from today's price list.",
        "guides": "The guides for business owners.",
        "guides[].key": "For the guide argument.",
        "guides[].title": "The guide's name.",
        "guides[].url": "Its page.",
        "title": "The name of the guide asked for.",
        "text": "The guide's full text.",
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
        "min_order_ils": "Minimum order in shekels; null when none.",
        "cancel_cutoff_hours": "She can cancel up to this many hours before the time.",
        "day_orders": (
            'True: she picks a day only ("השעה בתיאום"); each slot is a whole '
            "day and the business sets the hour when it confirms."
        ),
        "lead_time_hours": "Orders must be sent at least this many hours before the slot.",
        "products": "What can be ordered.",
        "products[].id": "Pass as product_id to quote_order and send_order.",
        "products[].name": "Product name (Hebrew).",
        "products[].price_ils": "Price in shekels (the lowest size in stock, when it has sizes).",
        "products[].price_max_ils": "Highest price in shekels, over the sizes in stock.",
        "products[].price_unit": "What the price is per.",
        "products[].instead_of_ils": "Only during a sale: its regular price; price_ils is the sale price charged.",
        "products[].deal": 'Only with a quantity deal ("3 ב-100"): every qty in one order cost price_ils together; quote_order and send_order apply it.',
        "products[].deal.qty": "How many make the deal (lines of the product with different add-ons count together).",
        "products[].deal.price_ils": "What that many cost together, in ILS.",
        "products[].quantity_discounts": "Percent off from a quantity, lowest step first; never together with deal. The highest step reached applies to every unit in the order.",
        "products[].quantity_discounts[].min_qty": "From how many units of the product.",
        "products[].quantity_discounts[].percent": "Percent off the unit price.",
        "products[].price_is_estimate": "True when the final price depends on weight.",
        "products[].in_stock": "False: cannot be ordered now.",
        "products[].lead_days": "Days of notice it needs; null for none.",
        "products[].sold_from": "First pickup day it is sold (YYYY-MM-DD, Israel); null: already on sale.",
        "products[].sold_until": "Last pickup day it is sold (YYYY-MM-DD, Israel); null: no end date.",
        "products[].min_order_qty": "Fewest units one order may take, sizes together; null: no minimum.",
        "products[].order_qty_step": "Ordered in multiples of this; null: any number.",
        "products[].goes_with": "Ids of products here the business suggests with it: offer one, never add it unasked.",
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
        "products[].variants[].instead_of_ils": "Only during a percent sale: the size's regular price; price_ils is charged now.",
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
        "goods_ils": "Products total in shekels, after any quantity deal.",
        "deal_saving_ils": "What quantity deals took off the products, in shekels; 0 when none.",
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
        "results[].sign_up.method": "site_form: on its page (url); whatsapp or phone: use the matching channel only when sign_up.phone is present; external_url: the link in sign_up.url; closed: no sign-up now; none: no sign-up, just come.",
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
        "results[].date": "Its next coming date; null when by arrangement or when no coming date is set (see recurring_schedule).",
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
        "results[].sign_up.method": "site_form: on its page (url); whatsapp or phone: use the matching channel only when sign_up.phone is present; external_url: the link in sign_up.url; closed: no sign-up now; none: no sign-up, just come.",
        "results[].sign_up.url": "The outside sign-up link when method is external_url and places are left; else null.",
        "results[].sign_up.phone": "The business's public signup number only when the page offers that contact action; null when full or unusable.",
        "results[].description": "Description, shortened.",
        **_business_link("results[].business"),
    },
    "search_group_buys": {
        **_ENVELOPE,
        "results[].title": "The group buy's name.",
        "results[].status": "open, funded (reached its minimum) or fulfilled (done).",
        "results[].url": "Its page; joining happens there.",
        "results[].product": "What is bought.",
        "results[].unit": "The unit it is sold in.",
        "results[].price_per_unit": "Prices per unit.",
        "results[].price_per_unit.regular": "The business's usual price.",
        "results[].price_per_unit.group": "The group price now.",
        "results[].price_per_unit.final": "The price paid, once the buy closed; null before.",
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
        "results[].participants.joined_outside_site": "How many of them joined off the site; the business counts them.",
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
        "results[].may_contain": "Allergens a single item may contain (traces); null when not stated.",
        "results[].gluten_detail": "The business's note on gluten (Hebrew); null when none.",
        "results[].nuts_detail": "The business's note on nuts (Hebrew); null when none.",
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
            "items[].options": "The add-ons she picked.",
            "items[].options[].group": "The add-on group, as the business named it.",
            "items[].options[].name": "The add-on.",
            "items[].options[].qty": "How many of it on each unit.",
            "items[].qty": "How many (kilos, or steps of 100 g, for weighed goods).",
            "items[].price_unit": "unit, kg or 100g.",
            "items[].unit_price": f"Price of one, as text with a {_CUR} sign.",
            "items[].unit_price_agorot": "The same, in agorot.",
            "items[].deal_saving_agorot": 'What a quantity deal ("3 ב-100" or percent) took off this line, in agorot; 0 when none. The line costs qty × unit price, less this.',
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
            **_CUSTOMER_PAYS,
            "will_apply.final_total_agorot": "The final products total you set, before delivery, in agorot.",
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
            **_CUSTOMER_PAYS,
            "will_apply.slot_start": "The new time you offer.",
            "will_apply.total_agorot": "The new products total you offer, before delivery, in agorot.",
            "will_apply.note": "Your reason.",
            "will_apply.handover_from": "The agreed hour on the offered day, HH:MM Israel time; omitted for an hour order.",
            "will_apply.handover_to": "Requested end, HH:MM. When omitted, tell the owner the effective end below.",
            "will_apply.effective_handover_start": "Validated ISO start with Israel offset, for a day order.",
            "will_apply.effective_handover_end": "Validated ISO end with Israel offset, including the next date if the default hour crosses midnight. Show this to the owner, but repeat only the original input arguments when confirming.",
        }
    ),
    **{
        tool: dict(_SIGN_UP) for tool in ("sign_up_for_event", "sign_up_for_experience")
    },
    "reserve_rescue_bag": {
        **_TAKE,
        "already_reserved": "True when this confirm was a repeat; nothing new.",
        "business": "Whose bag it is.",
        "item": "What the bag is of, when the business said.",
        "qty": "How many bags.",
        "price_per_bag_ils": "In shekels.",
        "total_ils": "In shekels, paid to the business.",
        "date": "The pickup day.",
        "pickup_start": "From when to collect, Israel time.",
        "pickup_end": "Until when to collect, Israel time.",
        "address": "Where to collect.",
        "cancel_until": "Until when she may cancel.",
        "you_already_hold": "Bags of this offer she holds already.",
        "paid_before_pickup": "advance or deposit when the business asks for "
        "money first; else null.",
        "pickup_code": "The 4 digits she says at the counter.",
    },
    "edit_order_items": _owner_write(
        {
            "will_apply": "The changes you sent; confirm=true makes them.",
            "will_apply.change_lines": "Lines with a new quantity.",
            "will_apply.change_lines[].line_id": "The line's id.",
            "will_apply.change_lines[].qty": "The new quantity; 0 takes it off.",
            "will_apply.add_products": "Menu products to add.",
            "will_apply.add_products[].product_id": "Product id.",
            "will_apply.add_products[].variant_id": "Size or flavour id, when chosen.",
            "will_apply.add_products[].qty": "How many.",
            "will_apply.add_products[].note": "A note on the line.",
            "will_apply.add_free_lines": "Lines that are not on the menu.",
            "will_apply.add_free_lines[].name": "What it is.",
            "will_apply.add_free_lines[].qty": "How many.",
            "will_apply.add_free_lines[].unit_price_agorot": "Price of one, in agorot.",
            "will_apply.final_total_agorot": "The new final products total you set, before delivery, in agorot.",
            "order_after": "On a preview: the order as it would become. Show her its lines and total.",
            **_under("order_after.", _OWNER_ORDER_FIELDS),
        }
    ),
}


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


# DO NOT move these imports up: both modules read names defined above while this
# one is still loading (the admin docs left this file at the 1,500-line cap on
# 14/12/2026, MEH-2109, the owner docs on 23/12/2026, MEH-4467). The owner
# module adds its own entries to OUTPUT_DOCS, and the admin one reads from it.
import app.services.mcp_output_docs_owner  # noqa: E402, F401 — adds its entries to OUTPUT_DOCS above
from app.services.mcp_output_docs_admin import ADMIN_OUTPUT_DOCS  # noqa: E402 — reads OUTPUT_DOCS, so after it

OUTPUT_DOCS.update(ADMIN_OUTPUT_DOCS)
