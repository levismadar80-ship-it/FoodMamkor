"""
Module:   listing_filters
Purpose:  The filters a visitor has on each listing page that is not the
          business list: events, experiences, group buys, surprise bags. ONE
          list. The site's chips are read from it (through
          scripts/shared_constants.py -> frontend/lib/server-constants.json)
          and the assistants' tools are held to it (services/mcp_activities.py
          LISTING_ARGS), so a filter added to a page reaches the assistants
          too, or a test fails.
Touches:  Nothing — data only.
Does NOT: filter anything, or cover the business list
          (services/search_service.py SearchFilters, mcp_search_args.py).
Related:  tests/test_meh2109_mcp_activity_parity.py ·
          frontend/__tests__/ListingFilters.test.js.
History:  MEH-2109 (26/12: «תיקון שורשי» — the bags page had five filters
          and the assistant had the town only).
"""

from app.constants import GROUP_BUY_LIVE_STATUSES

# The status tabs of /group-buys (routers/group_buys.py reads this).
PUBLIC_STATUS_TABS: tuple[str, ...] = (*GROUP_BUY_LIVE_STATUSES, "fulfilled")

# The date shortcuts of /events and /experiences (lib/event-date-filter.js).
WHEN_KEYS: tuple[str, ...] = ("today", "tomorrow", "weekend")

# /rescue (lib/rescue-filters.js, lib/rescue-sort.js).
RESCUE_DAYS: tuple[str, ...] = ("today", "tomorrow")
RESCUE_DIETS: tuple[str, ...] = ("kosher", "vegan")
# Pickup hours in Israel time, (from, until); a side that is None is open.
RESCUE_PICKUP_HOURS: dict[str, tuple[str | None, str | None]] = {
    "until_12": (None, "12:00"),
    "12_to_16": ("12:00", "16:00"),
    "16_to_20": ("16:00", "20:00"),
    "from_20": ("20:00", None),
}
RESCUE_BAG_TYPES: tuple[str, ...] = ("meal", "bakery", "deli", "produce")
RESCUE_SORTS: tuple[str, ...] = ("time", "near", "cheap", "rating")

# A bag has no type of its own, so the business's main category stands for
# it. A category not listed (care products, an admin-made one) has no type.
RESCUE_BAG_TYPE_BY_CATEGORY: dict[str, str] = {
    "prepared": "meal",
    "cooked-to-order": "meal",
    "bread": "bakery",
    "cakes-desserts": "bakery",
    "chocolate": "bakery",
    "dairy": "deli",
    "eggs": "deli",
    "meat": "deli",
    "fish": "deli",
    "ferments": "deli",
    "oil": "deli",
    "spices": "deli",
    "honey": "deli",
    "drinks": "deli",
    "coffee": "deli",
    "veg": "produce",
    "fruit": "produce",
}

# page -> filter -> its fixed values, () where the values are data (a town, a
# category, typed words). "business" is the list of one business, which its
# own page shows (the list route's producer_id).
LISTING_FILTERS: dict[str, dict[str, tuple[str, ...]]] = {
    "events": {
        "city": (),
        "category": (),
        "when": WHEN_KEYS,
        "search": (),
        "business": (),
    },
    "experiences": {
        "city": (),
        "category": (),
        "when": WHEN_KEYS,
        "search": (),
        "business": (),
    },
    "group-buys": {
        "city": (),
        "status": PUBLIC_STATUS_TABS,
        "search": (),
        "business": (),
    },
    "rescue": {
        "city": (),
        "day": RESCUE_DAYS,
        "pickup_hours": tuple(RESCUE_PICKUP_HOURS),
        "diet": RESCUE_DIETS,
        "bag_type": RESCUE_BAG_TYPES,
        "sort": RESCUE_SORTS,
        "search": (),
        "business": (),
    },
}
