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

# The status tabs of /group-buys (routers/group_buys.py reads this).
PUBLIC_STATUS_TABS: tuple[str, ...] = ("open", "funded", "fulfilled")

# The date shortcuts of /events and /experiences (lib/event-date-filter.js).
WHEN_KEYS: tuple[str, ...] = ("today", "tomorrow", "weekend")

# /rescue (lib/rescue-filters.js, lib/rescue-sort.js).
RESCUE_DAYS: tuple[str, ...] = ("today", "tomorrow")
RESCUE_DIETS: tuple[str, ...] = ("kosher", "vegan")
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
        "diet": RESCUE_DIETS,
        "bag_type": RESCUE_BAG_TYPES,
        "sort": RESCUE_SORTS,
        "search": (),
    },
}
