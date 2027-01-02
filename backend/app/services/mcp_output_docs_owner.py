# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 size split)
"""
Module:   mcp_output_docs_owner
Purpose:  The field descriptions of the owner MCP tools (page, products,
          events, group buys, workshops, reviews, statistics, order settings),
          apart from the public tools so neither file passes the 1,500-line cap.
Touches:  adds its entries to mcp_output_docs.OUTPUT_DOCS when imported.
Does NOT: build schemas or check results (services/mcp_output_docs.py does).
          Import OUTPUT_DOCS from mcp_output_docs, never this module directly:
          it reads shared names from mcp_output_docs while that module loads.
Related:  services/mcp_owner_page.py, services/mcp_output_docs.py,
          services/mcp_output_docs_admin.py.
History:  08/12/2026 (MEH-2109) owner tools; 23/12/2026 (MEH-4467) moved out
          of mcp_output_docs.py, which had reached the cap.
"""

from __future__ import annotations

from app.market import MARKET
from app.models.rescue import RESCUE_CONTENT_TAGS
from app.services.mcp_output_docs import (
    _WRITE_ENVELOPE,
    OUTPUT_DOCS,
    Docs,
    _owner_write,
    _under,
)
from app.services.mcp_paging import NEXT_OFFSET_DOC
from app.utils.weekdays import DAY_KEYS

# Read here and not imported: mcp_output_docs is still loading when this runs.
_CUR = MARKET.currency_symbol

# Owner page tools (services/mcp_owner_page.py, 08/12/2026).
_RANGE: Docs = {"open": "Opens, HH:MM 24h, Israel time.", "close": "Closes, HH:MM 24h."}
_ORDER_WINDOW: Docs = {
    "order_window": (
        "When she takes orders, per weekday. A day missing = no orders that "
        "day; null = not stated."
    ),
    **{f"order_window.{d}": f"{d.capitalize()}'s time ranges." for d in DAY_KEYS},
    **{f"order_window.{d}[].{k}": text for d in DAY_KEYS for k, text in _RANGE.items()},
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
    "contains_alcohol": "True = an alcoholic drink: age 18, legal warning on the page.",
    "alcohol_strong": "True = that drink is above 15.5% alcohol.",
    "storage_info": "Storage and shelf life (Hebrew).",
    "sold_from": "First pickup day it is sold (YYYY-MM-DD); null = no start date.",
    "sold_until": "Last pickup day it is sold (YYYY-MM-DD); past = off the page. Null = no end date.",
    "min_order_qty": "Fewest units one order may take, in price_unit; null = no minimum.",
    "order_qty_step": "Sold in this many units at a time; null = any number.",
    "goes_with": "Ids of her products suggested beside it in the order (up to 3).",
    "gluten_detail": "Which grain, beside the gluten code.",
    "nuts_detail": "Which nuts, beside the tree_nuts code.",
    "vegan": "True when she stated it is vegan.",
    "vegetarian": "True when she stated it is vegetarian.",
    "gluten_free": "True when she ticked gluten free in the dashboard; only there.",
    "discount": "Its one discount; null = none.",
    "discount.kind": "sale, set (several units for one price) or quantity_percent.",
    "discount.price_ils": "The sale price, or the price of the whole set, in shekels; null when a sale is a percent.",
    "discount.regular_price_ils": "A sale: the regular price it replaces; null when it is a percent.",
    "discount.percent": "A sale in percent, on every option of the product.",
    "discount.last_day": "The sale's last day (YYYY-MM-DD).",
    "discount.units": "How many units the set holds.",
    "discount.steps": "Percent off by quantity, smallest quantity first.",
    "discount.steps[].from_units": "From this many units in one order.",
    "discount.steps[].percent": "Percent off all of them.",
    "discount.applies_now": "False = kept but not charged now: the regular price changed.",
}
_DISCOUNT: Docs = {
    k: v for k, v in _PRODUCT_FIELDS.items() if k.split(".")[0] == "discount"
}
OWNER_PAGE_DOCS: dict[str, Docs] = {
    "get_my_page": {
        "name": "Your business's name.",
        "availability_state": (
            "accepting_orders, or a pause/vacation state shown on the page."
        ),
        "vacation_until": 'Date she is back (YYYY-MM-DD); null on a pause = "סגור זמנית" (temporarily closed).',
        "opening_hours": "Opening hours as she wrote them (Hebrew free text); null = not stated.",
        **_ORDER_WINDOW,
        "special_hours": ("Dates with their own order hours (holidays). Empty = none."),
        "special_hours[].date": "The date, YYYY-MM-DD.",
        "special_hours[].ranges": "Order hours that date; empty = closed.",
        **{f"special_hours[].ranges[].{k}": t for k, t in _RANGE.items()},
        "special_hours[].note": "Her note for that date (Hebrew).",
        "holiday_days_not_set": "Coming holiday days she has not said if she is open on, for answer_holiday_hours.",
        "holiday_days_not_set[].date": "The date, YYYY-MM-DD.",
        "holiday_days_not_set[].holiday": "The holiday (Hebrew).",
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
        "products[].sizes": "Its sizes or flavours; empty when it has none.",
        "products[].sizes[].variant_id": "The size's id, for edit_order_items.",
        "products[].sizes[].name": "The size or flavour (Hebrew).",
        "products[].sizes[].price_agorot": "Its price in agorot; null = the product's own price.",
        "products[].sizes[].in_stock": "False = this size is out of stock.",
        "total": "How many in all.",
        "shown": "How many are in this answer.",
        "next_offset": NEXT_OFFSET_DOC,
        "dashboard_url": "Where she edits products herself.",
    },
}
_ORDER_CUSTOMER_NAME = (
    "Who ordered, or that it is hidden: names need the customer details switch."
)
_SOLD_OUT_ORDER: Docs = {
    "id": "The order, for get_order.",
    "status_text": "Its status, in Hebrew words.",
    "fulfilment": "pickup, delivery, or shipping (a parcel: only its day counts, no hour).",
    "slot_start": "Pickup or delivery time, Israel time.",
    "time_coordinated": "True: a day order; until agreed_start is set only the day is known.",
    "agreed_start": "The hand-over hour agreed, Israel time; it replaces slot_start. Null until set.",
    "customer_name": _ORDER_CUSTOMER_NAME,
    "items": "What is in it, in words.",
    "total": "Its total.",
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
    "vacation_until": 'Date she is back (YYYY-MM-DD); null on a pause = "סגור זמנית" (temporarily closed).',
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
_DISCOUNT_WRITE: Docs = {
    **_PAGE_WRITE_ENVELOPE,
    **_states(("before", "after"), _DISCOUNT),
    "will_apply": "Exactly what confirm=true will save.",
    "will_apply.product_id": "The product.",
    "note": "Something she should know before she says yes.",
    "product": "The product as saved.",
    **_under("product.", _PRODUCT_FIELDS),
    "dashboard_url": "Where she edits products herself.",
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
            "note": "Something she should know before she says yes.",
            "product": "The product as saved.",
            **_under("product.", _PRODUCT_FIELDS),
            "dashboard_url": "Where she edits products herself.",
        },
        "set_product_discount": {
            **_DISCOUNT_WRITE,
            "will_apply.kind": "The kind of discount.",
            "will_apply.price_ils": "The sale price, or the price of the set.",
            "will_apply.percent": "The sale's percent.",
            "will_apply.last_day": "The sale's last day (YYYY-MM-DD).",
            "will_apply.units": "How many units the set holds.",
            "will_apply.steps": "The steps, smallest quantity first.",
            "will_apply.steps[].from_units": "From this many units.",
            "will_apply.steps[].percent": "Percent off.",
        },
        "remove_product_discount": _DISCOUNT_WRITE,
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
_POINT_TIME = (
    "The one pickup point it is for; null = every point with no times of its own."
)
_ZONE_TIME = (
    "The one delivery zone it is for; null = every zone with no times of its own."
)
_ORDER_SETTINGS: Docs = {
    "enabled": "Customers can order on the site when the rest allows it.",
    "business_id_number": "Her business or ID number (9 digits), shown on the order form; null if none.",
    "seller_address": "The address she typed for the seller's details; null = customers see only the city.",
    "auto_confirm": "Orders are approved by themselves, up to auto_confirm_slot_cap per slot.",
    "auto_confirm_slot_cap": "How many orders per slot are approved by themselves; null when auto_confirm is off.",
    "auto_confirm_repeats": "With auto_confirm off: the later weeks of a weekly order she approved once are approved by themselves.",
    "cancel_cutoff_hours": "Until how many hours before hand-over a customer may cancel.",
    "shabbat_observant": "No orders on Shabbat.",
    "min_order_ils": f"Smallest order, in {_CUR}; null for none.",
    "slot_minutes": "How long one hand-over slot is, in minutes.",
    "lead_time_hours": "How many hours ahead an order must be sent. 168 is the most; when her page asks for more days ahead (order_days_ahead), customers are held to those days.",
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
    "tiktok": "Her TikTok page; null if none.",
}
_PLACE: Docs = {
    "location_id": "The place's id, for save_location, update_opening_hours and delete_location.",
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
    "participants_count": "Her own count of people who signed up off the site.",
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
    "price_per_unit_now": "What a unit costs now: lower than the group price once enough units were ordered, and the final price after joining closed.",
    "min_participants": "How many must join for it to go ahead.",
    "max_participants": "Most people who can join; null for no limit.",
    "max_units": "Most units in all; null for no limit.",
    "deadline": "When joining closes, ISO 8601.",
    "city": "The town.",
    "status": "open, funded (enough joined), fulfilled (handed over) or cancelled.",
    "commits_count": "How many people joined on the site.",
    "outside_participants": "Her own count of people who joined off the site; they count toward the minimum and the limit.",
    "outside_units": "Units those people ordered; they count toward the unit limit, never toward the price.",
    "units_left": "Units still free; null for no limit.",
    "pickup_starts_at": "When pickup starts; null if not set.",
    "pickup_ends_at": "When pickup ends; null if not set.",
    "units_total": "How many units were ordered on the site.",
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
    "text": "What the customer wrote; null for stars only or a hidden review.",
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
    "participants_count": "Her own count of people who signed up off the site. Takes places only on a workshop without dates.",
    "registered_count": "How many signed up on the site.",
    "spots_left": "Places left; null for no limit or when it has several dates.",
    "sessions": "Its dates, when it has several.",
    "sessions[]": "One date.",
    "sessions[].date": "The day, YYYY-MM-DD.",
    "sessions[].time": "Start time.",
    "sessions[].participants_count": "Her own count of off-site sign-ups for that date; it takes places.",
    "sessions[].registered": "People who signed up on the site for that date, the waitlist included; removing the date cancels them.",
    "sessions[].spots_left": "Places left on that date; null for no limit.",
    "price_per_person": "Price per person in shekels; null or 0 is free unless price_on_request.",
    "price_on_request": "True when the page says the price is given on request.",
    "requirements": "What to bring or know; null if none.",
    "included": "What the price covers; null if not said.",
    "allergens": "Allergen codes in the food; null if not declared.",
    "allergens[]": "One allergen.",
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
    and not k.endswith(".spots_left")
}
_PUNCH_CARD: Docs = {
    "active": "True while customers see the card and collect stamps.",
    "orders_needed": "How many orders fill a card; null until set.",
    "reward": "The gift, as customers read it; null until set.",
}
_PUNCH_URL = "Where she manages the punch card herself."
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
            "hand_over_times": "The weekly times she hands orders over.",
            "hand_over_times[].day": "Day of the week, in English.",
            "hand_over_times[].start": "Start, HH:MM, Israel time.",
            "hand_over_times[].end": "End, HH:MM, Israel time.",
            "hand_over_times[].fulfilment": "pickup or delivery.",
            "hand_over_times[].location_id": _POINT_TIME,
            "hand_over_times[].zone_name": _ZONE_TIME,
            "pickup_points": "Her pickup points, for location_id in set_order_times.",
            "pickup_points[].location_id": "The point.",
            "pickup_points[].label": "Its name (Hebrew); null = none.",
            "pickup_points[].city": "Its town (Hebrew).",
            "delivery_zones": "Names of her delivery zones, for zone_name.",
            **_ORDERABLE,
        },
        "get_punch_card": {
            "punch_card": "The card as saved.",
            **_under("punch_card.", _PUNCH_CARD),
            "counting_since": "Orders handed over before this do not count (Israel time); null if it was never on.",
            "gifts_owed": "How many customers have a full card and no gift yet.",
            "waiting_for_gift": "Those customers, the longest waiting first (at most 50).",
            "waiting_for_gift[].gift_order_id": "Pass it to mark_punch_gift once the gift was handed over.",
            "waiting_for_gift[].reward": "The gift promised when that card filled; it can differ from the card's gift today.",
            "waiting_for_gift[].customer_name": _ORDER_CUSTOMER_NAME,
            "dashboard_url": _PUNCH_URL,
        },
        "update_punch_card": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(("will_apply", "before", "after"), _PUNCH_CARD),
            "punch_card": "The card as saved.",
            **_under("punch_card.", _PUNCH_CARD),
            "dashboard_url": _PUNCH_URL,
        },
        "mark_punch_gift": {
            **_PAGE_WRITE_ENVELOPE,
            **_states(
                ("will_apply", "before", "after"),
                {"given": "True when the gift is marked as handed over."},
            ),
            "will_apply.order_id": "The order that filled the card.",
            "customer_name": _ORDER_CUSTOMER_NAME,
            "given": "The mark as saved.",
            "dashboard_url": "Her orders page on the dashboard.",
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
            "note": "Something she should know before she says yes.",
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
            "note": "Something she should know before she says yes.",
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
            "bag_ratings": "How buyers rated her bags, summed. No buyer is named.",
            "bag_ratings.count": "How many ratings.",
            "bag_ratings.average": "Their average, 1 to 5; missing when there are none.",
            "bag_ratings.counts": "How many ratings gave each number of stars.",
            **{
                f"bag_ratings.counts.{n}": f"Ratings of {n} out of 5."
                for n in range(1, 6)
            },
            "bag_ratings.contents": "How many buyers ticked each kind of food as in the bag.",
            **{
                f"bag_ratings.contents.{tag}": f'Buyers who ticked "{tag}".'
                for tag in RESCUE_CONTENT_TAGS
            },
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
            "before.sessions[].spots_left": _WORKSHOP["sessions[].spots_left"],
            "after.sessions[].spots_left": _WORKSHOP["sessions[].spots_left"],
            "note": "Something she should know before she says yes.",
            "workshop": "The workshop as saved.",
            **_under("workshop.", _WORKSHOP),
            "dashboard_url": "Where she manages her workshops herself.",
        },
        "update_order_status": _owner_write(
            {
                "will_apply": "Exactly what confirm=true will do.",
                "will_apply.action": "The mark.",
                "effect": "What it does beyond the mark, and who is told. Tell her.",
                "will_apply.note": "Her reason for the cancel, shown to the customer.",
                "will_apply.pickup_code": "The code the customer said.",
                "will_apply.tracking_number": "The parcel's tracking number, as it will be saved.",
            }
        ),
        "sold_out_for_day": {
            **_PAGE_WRITE_ENVELOPE,
            "will_apply": "Exactly what confirm=true will do.",
            "will_apply.product_id": "The product that ran out.",
            "will_apply.day": "The day whose orders it comes off.",
            "before": "The product now.",
            "before.in_stock": "True when it can be ordered.",
            "after": "The product after.",
            "after.in_stock": "False: out of stock on her page.",
            "effect": "What happens to the product. Tell her.",
            "counts": "How many orders of that day, all of them.",
            "counts.closed": "Held only this product: closed.",
            "counts.asked": "Left as is: this customer asked to be spoken to first.",
            "counts.skipped": "Left for her to handle on the order's card.",
            "counts.changed": "It came off; they stay open with a lower total.",
            "orders": "Those orders, closed first, at most 20.",
            **_under("orders[].", _SOLD_OUT_ORDER),
            "orders[].effect": "What happens to this order, and who is told.",
            "not_shown": "How many more orders it changes than are listed.",
            "note": "Something to tell her; null when nothing.",
            "dashboard_url": "Where she manages her orders herself.",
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

# 27/12/2026: how a product is sold (services/mcp_owner_product_setup.py).
_PRODUCT_SETTINGS: Docs = {
    "can_order": "False: shown on the page, not for ordering.",
    "days_ahead": "How many days ahead it must be ordered; null = no limit of its own.",
    "per_day": "The most units for one pickup day; null = no limit.",
    "min_order_qty": "The fewest units one order may ask for; null = no rule.",
    "order_qty_step": "Units go up by this many; null = no rule.",
    "sale_days": "The days it can be ordered for.",
    "ships": "True when it can be sent anywhere in the country.",
}
_SIZE: Docs = {
    "size_id": "The size, for set_product_sizes; null = new.",
    "name": "The size or flavour (Hebrew).",
    "price_ils": "Its price in shekels; null = the product's own price.",
    "in_stock": "False: this size ran out.",
    "per_day": "The most of this size for one pickup day; null = no limit.",
}
_ADDON_GROUP: Docs = {
    "group_id": "The group; null = it gets one when saved.",
    "name": "The group's name (Hebrew).",
    "min_select": "How many a customer must pick; 0 = none.",
    "max_select": "The most picks in all.",
    "max_per_option": "How many times one add-on can be picked.",
    "options": "The add-ons, in order.",
    "options[].option_id": "The add-on; null = it gets one when saved.",
    "options[].name": "Its name (Hebrew).",
    "options[].price_ils": "Added to one unit, in shekels; 0 = free.",
    "options[].in_stock": "False: it ran out.",
    "options[].is_default": "Picked in advance on the page.",
    "options[].size_prices": "Its price on certain sizes.",
    "options[].size_prices[].size": "The size, by its name.",
    "options[].size_prices[].price_ils": "The price on that size, in shekels.",
    "products": "Every product that offers the group.",
    "products[].product_id": "The product.",
    "products[].name": "Its name (Hebrew).",
}
_SETUP_STATES: Docs = {
    "will_apply": "Exactly what confirm=true will save.",
    "before": "As it is now.",
    "after": "As it will be once saved.",
    "dashboard_url": "Where she manages her products herself.",
}
_SETUP_EFFECT: Docs = {"effect": "What else happens, or null. Tell her."}


def _both(prefix: str, fields: Docs) -> Docs:
    return {
        **_under(f"before.{prefix}", fields),
        **_under(f"after.{prefix}", fields),
    }


_SETTINGS_ROW: Docs = {
    "product_id": "The product.",
    "name": "Its name (Hebrew).",
    **_PRODUCT_SETTINGS,
}
OUTPUT_DOCS.update(
    {
        "get_product_settings": {
            "product_id": "The product.",
            "name": "Its name (Hebrew).",
            **_PRODUCT_SETTINGS,
            "sizes": "Its sizes or flavours, in order. Empty = one size.",
            **_under("sizes[].", _SIZE),
            "addon_groups": "The add-on groups it offers; list_addon_groups has the details.",
            "addon_groups[].group_id": "The group.",
            "addon_groups[].name": "Its name (Hebrew).",
            "dashboard_url": "Where she manages her products herself.",
        },
        "update_product_settings": {
            **_PAGE_WRITE_ENVELOPE,
            **_SETUP_STATES,
            **_SETUP_EFFECT,
            "will_apply.product_ids": "The products it changes.",
            **_under("will_apply.", _PRODUCT_SETTINGS),
            "will_apply.clear": "The limits it removes.",
            "before.products": "The products as they are now.",
            "after.products": "The products once saved.",
            **_both("products[].", _SETTINGS_ROW),
            "products": "The products as saved.",
            **_under("products[].", _SETTINGS_ROW),
        },
        "set_product_sizes": {
            **_PAGE_WRITE_ENVELOPE,
            **_SETUP_STATES,
            **_SETUP_EFFECT,
            "will_apply.product_id": "The product.",
            "will_apply.sizes": "The whole list it will save.",
            **_under("will_apply.sizes[].", _SIZE),
            "before.sizes": "Its sizes now.",
            "after.sizes": "Its sizes once saved.",
            **_both("sizes[].", _SIZE),
            "sizes": "Its sizes as saved.",
            **_under("sizes[].", _SIZE),
            "note": "Something she should know before she says yes.",
        },
        "list_addon_groups": {
            "addon_groups": "Her add-on groups, in order.",
            **_under("addon_groups[].", _ADDON_GROUP),
            "total": "How many in all.",
            "next_offset": NEXT_OFFSET_DOC,
            "dashboard_url": "Where she manages her products herself.",
        },
        "save_addon_group": {
            **_PAGE_WRITE_ENVELOPE,
            **_SETUP_STATES,
            **_SETUP_EFFECT,
            "will_apply.group_id": "The group; null = a new one.",
            "will_apply.changes": "The fields that were sent; after shows the result.",
            "before.group": "The group now; null = a new one.",
            "after.group": "The group once saved.",
            **_both("group.", _ADDON_GROUP),
            "group": "The group as saved.",
            **_under("group.", _ADDON_GROUP),
        },
        "set_addon_stock": {
            **_PAGE_WRITE_ENVELOPE,
            **_SETUP_STATES,
            **_SETUP_EFFECT,
            "will_apply.group_id": "The group.",
            "will_apply.option_id": "The add-on.",
            "will_apply.in_stock": "False: marks it out.",
            **_both(
                "", {"name": "The add-on (Hebrew).", "in_stock": "False: it ran out."}
            ),
            "option": "The add-on as saved.",
            "option.name": "Its name (Hebrew).",
            "option.in_stock": "False: it ran out.",
        },
        "delete_addon_group": {
            **_PAGE_WRITE_ENVELOPE,
            **_SETUP_STATES,
            **_SETUP_EFFECT,
            "will_apply.group_id": "The group it will delete.",
            "before.group": "The group now.",
            **_under("before.group.", _ADDON_GROUP),
            "after.group": "null: the group will be gone.",
            "removed": "True: the group is gone.",
        },
    }
)

# 27/12/2026: questions and answers, updates and the page video
# (services/mcp_owner_page_content.py).
_FAQ_TEXT: Docs = {
    "question": "The question (Hebrew).",
    "answer": "Her answer (Hebrew).",
}
_FAQ: Docs = {
    "faq_id": "The pair, for save_faq and delete_faq.",
    **_FAQ_TEXT,
    "check_again": "True: written long ago. Ask her if it is still right.",
}
_UPDATE: Docs = {
    "update_id": "The update, for delete_update.",
    "text": "The update (Hebrew).",
    "has_photo": "True when it has a photo.",
    "posted_at": "When it went up.",
    "comes_down_at": "When it comes down by itself.",
}
_VIDEO: Docs = {
    "on_page": "The video on the page now; null = none.",
    "waiting_for_check": "One sent before 30/12/2026 that still waits for a check; null = none.",
    "returned_because": "Why the last one was returned (Hebrew); null = it was not.",
    "stopped_working": "True: the video on the page no longer plays.",
}
_CONTENT_STATES: Docs = _SETUP_STATES | {"dashboard_url": "Where she edits the page."}
_GOES: Docs = {"after.deleted": "True: it will be gone."}
OUTPUT_DOCS.update(
    {
        "list_my_faqs": {
            "faqs": "Her questions and answers, oldest first.",
            **_under("faqs[].", _FAQ),
            "asked_without_answer": "What customers asked the chat and her page does not answer, most asked first.",
            "asked_without_answer[].topic": "The topic, for save_faq.",
            "asked_without_answer[].asked": "How many times it was asked.",
            "dashboard_url": "Where she edits the page.",
        },
        "save_faq": {
            **_PAGE_WRITE_ENVELOPE,
            **_CONTENT_STATES,
            "will_apply.faq_id": "The pair it changes.",
            **_under("will_apply.", _FAQ_TEXT),
            "will_apply.topic": "The topic it answers.",
            "before.faqs": "How many pairs she has (a new one).",
            **_both("", _FAQ_TEXT),
            "after.topic": "The topic it answers.",
            "faq": "The pair as saved.",
            **_under("faq.", _FAQ),
        },
        "delete_faq": {
            **_PAGE_WRITE_ENVELOPE,
            **_CONTENT_STATES,
            "will_apply.faq_id": "The pair it will delete.",
            **_under("before.", _FAQ_TEXT),
            **_GOES,
        },
        "list_my_updates": {
            "updates": "The updates on her page now, newest first.",
            **_under("updates[].", _UPDATE),
            "video": "The page video.",
            **_under("video.", _VIDEO),
            "dashboard_url": "Where she edits the page.",
        },
        "publish_update": {
            **_PAGE_WRITE_ENVELOPE,
            **_CONTENT_STATES,
            **_SETUP_EFFECT,
            "will_apply.text": "The update (Hebrew).",
            "will_apply.days": "How many days it stays.",
            "before.updates": "How many updates are on the page now.",
            "after.text": "The update (Hebrew).",
            "after.days": "How many days it stays.",
            "update": "The update as posted.",
            **_under("update.", _UPDATE),
        },
        "delete_update": {
            **_PAGE_WRITE_ENVELOPE,
            **_CONTENT_STATES,
            "will_apply.update_id": "The update it will delete.",
            **_under("before.", _UPDATE),
            **_GOES,
        },
        "set_page_video": {
            **_PAGE_WRITE_ENVELOPE,
            **_CONTENT_STATES,
            **_SETUP_EFFECT,
            "will_apply.url": "The video it will put on the page.",
            "will_apply.remove": "True: takes the video off.",
            **_under("before.", _VIDEO),
            "after.url": "The video that will be on the page.",
            "after.remove": "True: no video.",
            "video": "The page video as saved.",
            **_under("video.", _VIDEO),
        },
    }
)

# 27/12/2026: product sections (services/mcp_owner_sections.py), hand-over
# times and holiday hours (services/mcp_owner_schedule.py).
_SECTION: Docs = {
    "section_id": "The section; null = a new one.",
    "name": "Its name (Hebrew).",
    "served_from": "Its products are for orders from this hour; null = all day.",
    "served_until": "Until this hour; null = all day.",
}
_IN_SECTION: Docs = {
    "product_id": "The product, for arrange_products.",
    "name": "Its name (Hebrew).",
}
_MOVED: Docs = {
    **_IN_SECTION,
    "section": "The section it is in (Hebrew); null = none.",
}
_ORDER_TIME: Docs = {
    "day": "Day of the week, in English.",
    "start": "Start, HH:MM, Israel time.",
    "end": "End, HH:MM, Israel time.",
    "fulfilment": "pickup or delivery.",
    "location_id": _POINT_TIME,
    "zone_name": _ZONE_TIME,
}
_HOLIDAY: Docs = {
    "days": "The holiday days it answers for.",
    "days[].date": "The date, YYYY-MM-DD.",
    "days[].holiday": "The holiday (Hebrew).",
    "days[].ranges": "The hours the page will show; empty = closed. Only in after.",
    "days[].ranges[].open": "Opens, HH:MM.",
    "days[].ranges[].close": "Closes, HH:MM.",
    "hours": "What the page says of those days.",
}
OUTPUT_DOCS.update(
    {
        "list_my_sections": {
            "sections": "The sections of her page, in order. Empty = none.",
            **_under("sections[].", _SECTION),
            "sections[].products": "Its products, in the page's order.",
            **_under("sections[].products[].", _IN_SECTION),
            "in_no_section": "Products in no section.",
            **_under("in_no_section[].", _IN_SECTION),
            "dashboard_url": "Where she edits the page.",
        },
        "save_sections": {
            **_PAGE_WRITE_ENVELOPE,
            **_CONTENT_STATES,
            **_SETUP_EFFECT,
            "will_apply.sections": "The whole list it will save.",
            **_under("will_apply.sections[].", _SECTION),
            "will_apply.remove": "The sections it will delete.",
            "before.sections": "The sections now.",
            "after.sections": "The sections once saved.",
            **_both("sections[].", _SECTION),
            "sections": "The sections as saved, with their ids.",
            **_under("sections[].", _SECTION),
        },
        "arrange_products": {
            **_PAGE_WRITE_ENVELOPE,
            **_CONTENT_STATES,
            "will_apply.product_ids": "The products it moves.",
            "will_apply.section_id": "The section they go to; null = none.",
            **_SETUP_EFFECT,
            "will_apply.to_top": "True: they go first, each in its own section.",
            "before.products": "The products now.",
            "after.products": "The products once moved.",
            **_both("products[].", _MOVED),
            "before.order": "Every product's name in the page's order now.",
            "after.order": "Every product's name in the new order.",
            "products": "The products as moved.",
            **_under("products[].", _MOVED),
            "order": "Every product's name in the order as saved.",
        },
        "set_order_times": {
            **_PAGE_WRITE_ENVELOPE,
            **_CONTENT_STATES,
            **_SETUP_EFFECT,
            "will_apply.times": "The whole week it will save.",
            **_under("will_apply.times[].", _ORDER_TIME),
            "before.times": "The week now.",
            "after.times": "The week once saved.",
            **_both("times[].", _ORDER_TIME),
            "times": "The week as saved.",
            **_under("times[].", _ORDER_TIME),
        },
        "answer_holiday_hours": {
            **_PAGE_WRITE_ENVELOPE,
            **_CONTENT_STATES,
            "will_apply.choice": "as_usual or closed.",
            **_both("", _HOLIDAY),
            "days_set": "How many days were set.",
        },
    }
)

# 27/12/2026: her places (services/mcp_owner_places.py).
_PLACE_DETAILS: Docs = {
    **_PLACE,
    "phone": "The place's own phone; null if none.",
    "pickup_days": "Days orders are collected there, in English. Empty = by arrangement.",
    "order_cutoff_day": "The last day to order for it, in English; null = the business's own.",
    "order_cutoff_time": "Until this hour that day, HH:MM; null = the business's own.",
    "pickup_note": "How to collect there (Hebrew); null if none, or if hidden.",
    "pickup_note_hidden": "True: she wrote a note, kept in the dashboard because it may name a street the page hides.",
    "place_features": "What a visitor finds there, as she declared it. Empty = nothing declared.",
    "shows_street": "True when the page shows its street. The street is only in the dashboard.",
}
_PLACE_URL: Docs = {"dashboard_url": "Where she edits her places herself."}
OUTPUT_DOCS.update(
    {
        "list_my_locations": {
            "locations": "The places of her business, the main one first.",
            **_under("locations[].", _PLACE_DETAILS),
            **_PLACE_URL,
        },
        "save_location": {
            **_PAGE_WRITE_ENVELOPE,
            **_CONTENT_STATES,
            **_SETUP_EFFECT,
            **_under("will_apply.", _PLACE_DETAILS),
            **_both("", _PLACE_DETAILS),
            "location": "The place as saved.",
            **_under("location.", _PLACE_DETAILS),
            **_PLACE_URL,
        },
        "delete_location": {
            **_PAGE_WRITE_ENVELOPE,
            **_CONTENT_STATES,
            **_SETUP_EFFECT,
            "will_apply.location_id": "The place it will delete.",
            **_under("before.", _PLACE_DETAILS),
            **_GOES,
            "deleted": "The id of the deleted place.",
            **_PLACE_URL,
        },
    }
)

OUTPUT_DOCS["get_customer_numbers"] = {
    "customers": "People who ordered from her, by phone number.",
    "ordered_more_than_once": "Of them, with two orders or more.",
    "ordered_last_30_days": "Of them, who ordered in the last 30 days.",
    "first_order_last_30_days": "Whose first order was in the last 30 days.",
    "came_back_last_30_days": "Who ordered in the last 30 days and also before.",
    "quiet_customers": "Two orders or more, none in the last quiet_days.",
    "quiet_days": "The days asked about.",
    "names": "Where their names are, or why they are hidden here.",
    "dashboard_url": "Her customers list, with names, in the dashboard.",
}

OUTPUT_DOCS["list_my_customers"] = {
    "customers": "One entry per person (told apart by phone, which is not given).",
    "customers[].name": "The name on the latest order.",
    "customers[].orders": "How many orders since orders_since.",
    "customers[].last_order_date": "The day of the last order, Israel date.",
    "total": "How many people match, not only this page.",
    "next_offset": NEXT_OFFSET_DOC,
    "orders_since": "Orders before this day are not counted here.",
    "dashboard_url": "Her full customers list, in the dashboard.",
}

_PREP_COUNTS = {
    "confirmed": "How many are in confirmed orders, counted in price_unit.",
    "waiting": "How many are in orders still waiting for an answer. Not agreed yet.",
}

OUTPUT_DOCS["get_prep_list"] = {
    "today": "Today in Israel, the first day looked at. The last is six days on.",
    "days": "One entry per day that has something to prepare.",
    "days[].day": "The day the orders are due, Israel date.",
    "days[].products": "One entry per product and size.",
    "days[].products[].name": "The product, as it was named in the orders.",
    "days[].products[].variant_name": "The size or flavour.",
    **{f"days[].products[].{k}": v for k, v in _PREP_COUNTS.items()},
    "days[].products[].price_unit": "What one counts: unit, kg, or 100g (5 of 100g is half a kilo).",
    "days[].products[].limit": "The most she takes a day of this product or size.",
    "days[].products[].product_limit": "The most she takes a day of the product, all sizes together.",
    "days[].products[].add_ons": "Add-ons to prepare for these, in total, not per unit.",
    "days[].products[].add_ons[].group": "The add-on group.",
    "days[].products[].add_ons[].name": "The add-on.",
    **{f"days[].products[].add_ons[].{k}": v for k, v in _PREP_COUNTS.items()},
    "days[].group_buys": "Group buys picked up that day.",
    "days[].group_buys[].title": "The group buy.",
    "days[].group_buys[].product_name": "What is prepared.",
    "days[].group_buys[].unit": "What one counts.",
    "days[].group_buys[].units": "How many to prepare.",
    "days[].group_buys[].funded": "true: the group reached its goal. false: not yet.",
    "days[].rescue_bags": "Rescue bags offered that day.",
    "days[].rescue_bags[].name": "The bag.",
    "days[].rescue_bags[].bags": "How many bags she offered.",
    "days[].rescue_bags[].reserved": "How many of them are reserved.",
    "days[].rescue_bags[].pickup_start": "Pickup from, Israel time.",
    "days[].rescue_bags[].pickup_end": "Pickup until, Israel time.",
    "dashboard_url": "Her orders, in the dashboard.",
}

OUTPUT_DOCS["get_month_summary"] = {
    "month": "The month, YYYY-MM.",
    "orders": "Orders due that whole month, future and waiting ones too, without declined, cancelled, expired and no-show ones.",
    "total": "What these orders come to, delivery included.",
    "received": "Payments she recorded with a date in that month. An order marked paid with no payment recorded is not in it.",
    "received_by_method": "The same payments by how they were paid.",
    "received_by_method[].method": "bit, paybox, bank_transfer, cash or credit_card.",
    "received_by_method[].payments": "How many payments.",
    "received_by_method[].total": "Their sum.",
    "cost": "Her cost, only of orders where she entered it. null: she entered none.",
    "left": 'What she earned after that cost, only of those orders. In Hebrew: "כמה הרווחתם אחרי עלות המוצרים", not "נשאר". null: no cost entered.',
    "orders_without_cost": "Orders missing from cost and left because a product has no cost. Say so when it is not 0.",
    "top_products": "Up to five products that brought the most money.",
    "top_products[].name": "The product.",
    "top_products[].variant_name": "The size or flavour.",
    "top_products[].qty": "How many were ordered.",
    "top_products[].total": "What they came to.",
    "site_orders_by_source": "Orders customers sent on the site, by where they came from.",
    "site_orders_by_source[].source": "The channel, e.g. qr, wa (WhatsApp), ig (Instagram), fb (Facebook); other: not known.",
    "site_orders_by_source[].orders": "How many orders.",
    "dashboard_url": "Her orders, in the dashboard.",
}

OUTPUT_DOCS["record_payment"] = _owner_write(
    {
        "will_apply": "Exactly what confirm=true will do.",
        "will_apply.amount_agorot": "What she received, in agorot.",
        "will_apply.method": "How it was paid.",
        "will_apply.paid_on": "The day it was paid.",
        "will_apply.payments_before": "Payments already on the order.",
        "will_apply.paid_before_agorot": "Their sum, in agorot.",
        "effect": "What is left to pay after it, or that the order is marked paid. Tell her.",
        "amount": "This payment.",
        "to_pay": "What the order comes to, delivery included.",
        "paid_before": "Recorded before this payment.",
        "already_applied": "True: this confirmation was used before; not recorded again.",
    }
)

OUTPUT_DOCS["add_order"] = _owner_write(
    {
        **{
            key: text
            for key, text in OUTPUT_DOCS["send_order"].items()
            if key.startswith("items")
        },
        "slots": "Only when slot_start was left out: the first free times.",
        "later_slots": "How many more free times come after these.",
        "slots[].start": "Pass as slot_start, as is.",
        "slots[].end": "When the window ends.",
        "slots[].fulfilment": "pickup, delivery or shipping.",
        "slots[].pickup_point": "The pickup point; null for the main address.",
        "slots[].pickup_location_id": "Pass as pickup_location_id with this slot.",
        "slots[].delivery_zone": "Pass as delivery_zone_name with this slot.",
        "slots[].alcohol_ok": "False on a night hour: no alcohol on this slot.",
        "fulfilment": "pickup, delivery or shipping.",
        "slot_start": "The time, Israel time.",
        "slot_end": "Its end.",
        "time_coordinated": "True: a day order; she agrees the hour with the customer.",
        "handover_from": "The hour she agreed for a day order, HH:MM Israel time; null for an hour order.",
        "place": "The pickup point or delivery zone, when there is more than one.",
        "goods": "The products alone.",
        "delivery_fee": "The delivery fee.",
        "total": "Products and delivery together.",
        "total_is_estimate": "True: weighed goods or a price range; this sum is saved as the total.",
        "effect": "Who is told. Tell her.",
        "already_applied": "True: this confirmation was used before; no second order was made.",
        "dashboard_url": "Her orders, in the dashboard.",
    }
)
