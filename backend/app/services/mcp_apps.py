"""
Module:   mcp_apps
Purpose:  The MCP Apps view (the `io.modelcontextprotocol/ui` extension) for
          search_businesses and get_business, and from MEH-4607 the event,
          experience, group-buy and rescue-bag searches and get_order_menu:
          a `ui://` HTML resource that hosts which support MCP Apps (Claude,
          ChatGPT, VS Code) render as cards in the chat, instead of showing
          the JSON result.
Touches:  nothing: a constant HTML page (mcp_apps_view.html, read at import). The host fills it from the tool's
          structuredContent over postMessage; the page never fetches.
Does NOT: import the SDK (services/mcp_sdk.py serves it), add copy: every
          label is an existing he.json value (tests/test_meh2109_mcp_apps.py
          holds them equal).
Related:  https://github.com/modelcontextprotocol/ext-apps (spec 2026-01-26) ·
          mcp/server/apps.py in the installed SDK (the constants below).
History:  MEH-2109 phase 2 (07/12/2026) · MEH-4607 prices with their unit,
          the short description, product lines, white button text (11/12/2026).
          Fullscreen map view (13/12/2026), layout after OpenAI's Pizzaz map
          example (MIT), Leaflet in place of Mapbox so no token or paid tiles.
"""

import json
from pathlib import Path
from typing import Any

from app.market import MARKET
from app.services.chat_business_extras import PRICE_UNIT_HE

EXTENSION_ID = "io.modelcontextprotocol/ui"
APP_MIME_TYPE = "text/html;profile=mcp-app"
RESULTS_URI = "ui://mehamakor/businesses.html"

# he.json key -> the value used in the view. Copied, not new copy.
LABEL_KEYS = {
    "delivery": "auth.register.producer.fields.fulfilment.delivery",
    "pickup": "producer.detail.order_sheet.pickup",
    "verified": "producer.badge.verified_label",
    "all": "holiday_pages.back_to_hub",
    "reviews": "producer.detail.tabs.reviews_label",
    "products": "producer.detail.tabs.products",
    "full_page": "recipes.detail.producer_cta_link",
    "units": "price_unit",  # MEH-4607: the word after a price, as on the site
    "more_count": "admin.copy.more_screens",
    # MEH-4607 part 2: the order button, chips, and the activity and menu cards.
    "order": "producer.detail.order_cart.cta",
    "order_form": "contact_cta.external_order_form",
    "order_site": "contact_cta.external_order",
    "kosher": "badges.kosher.label",
    "no_cert": "filter_axes.no_kashrut_certificate.label",
    "grass_fed": "dashboard.producer.grassFed.heading",
    "free_above": "producer.offer.text_with.free_delivery_above",
    "areas": "whatsapp.question_chips.delivery_areas",
    "areas_more": "whatsapp.question_chips.delivery_areas_more",
    "nationwide": "group_buys.delivery.nationwide",
    "by": "group_buys.card.by_producer",
    "free": "events.list.free",
    "on_request": "product_price.varies",
    "by_arrangement": "experiences.detail.by_arrangement",
    "minutes": "experiences.detail.duration_minutes_mcp",
    "unit_prefix": "group_buys.card.unit_prefix",
    "progress": "group_buys.card.progress_label",
    "until": "rescue.row.until",
    "worth_price": "rescue.row.worth_and_price",
    "pickup_window": "rescue.row.pickup",
    "all_events": "events.detail.all_events",
    "all_experiences": "experiences.detail.all_experiences",
    "all_group_buys": "group_buys.list.hero_title",
    "all_rescue": "rescue.home.title",
    "open_line": "producer.detail.order_cart.open_line",
    "sold_out": "restock.sold_out",
    "min_order": "group_buys.delivery.min_order",
    "map": "producers.title.map_link",
}
LABELS: dict[str, Any] = {
    "delivery": "משלוח",
    "pickup": "איסוף עצמי",
    "verified": "מאומת",
    "all": "לכל בתי העסק",
    "reviews": "ביקורות",
    "products": "מוצרים",
    "full_page": "לעמוד המלא של {name}",
    "units": PRICE_UNIT_HE,
    "more_count": "ועוד {count}",
    "order": "להזמנה",
    "order_form": "להזמנה בטופס של בית העסק",
    "order_site": "להזמנה באתר של בית העסק",
    "kosher": "כשרות מאומתת",
    "no_cert": "בלי תעודת כשרות",
    "grass_fed": "גידול במרעה",
    "free_above": "משלוח חינם בהזמנה מעל {amount}",
    "areas": "משלוחים ל: {cities}",
    "areas_more": "משלוחים ל: {cities} + עוד {count}",
    "nationwide": "משלוחים לכל הארץ",
    "by": "מאת {name}",
    "free": "כניסה חופשית",
    "on_request": "מחיר בפנייה",
    "by_arrangement": "מועד בתיאום מראש",
    "minutes": "{count} דקות",
    "unit_prefix": "/ {unit}",
    "progress": "{commits} מתוך {min} הצטרפו",
    "until": "עד {time}",
    "worth_price": "שווי {worth}, משלמים {price}",
    "pickup_window": "איסוף \u2066{from}–{until}\u2069",
    "all_events": "כל האירועים ←",
    "all_experiences": "כל החוויות ←",
    "all_group_buys": "קבוצות רכישה",
    "all_rescue": "טוב שנשאר",
    "open_line": "אפשר להזמין באתר",
    "sold_out": "אזל כרגע",
    "min_order": "מינימום",
    "map": "הצגה במפה",
}

# The host's sandbox blocks every origin not listed here. Images are our R2
# copies (img.<site>) or Cloudinary URLs. The fullscreen map loads Leaflet
# 1.9.4 from unpkg (pinned, with SRI in the page) and OpenStreetMap tiles, as
# the site's own map does (frontend/components/MapComponent.jsx) and as the
# spec's map example does (ext-apps examples/map-server).
LEAFLET_ORIGIN = "https://unpkg.com"
TILE_ORIGIN = "https://tile.openstreetmap.org"
RESOURCE_META: dict[str, Any] = {
    "ui": {
        "csp": {
            "resourceDomains": [
                # MEH-4190: our R2 copies; a copy not written yet is a 302 to
                # Cloudinary, which stays listed for that reason.
                f"https://img.{MARKET.site_domain}",
                "https://res.cloudinary.com",
                LEAFLET_ORIGIN,
                TILE_ORIGIN,
            ]
        },
        "prefersBorder": False,
    }
}

TOOL_META: dict[str, Any] = {"ui": {"resourceUri": RESULTS_URI}}

# The page itself lives beside this file as plain HTML, so the backend's
# email-template scans (tests/test_email_logo.py, test_meh0000_email_frame.py,
# which read *.py) never mistake it for an email.
_HTML = (Path(__file__).with_name("mcp_apps_view.html")).read_text(encoding="utf-8")

# MEH-4607: how the page writes money, dates and times (backend/app/market.py).
_MARKET = {
    "locale": MARKET.locale,
    "tz": MARKET.time_zone,
    "symbol": MARKET.currency_symbol,
    # MEH-4190: where the result card's photos come from (r2_image_url).
    "img": f"https://img.{MARKET.site_domain}/",
}

RESULTS_HTML = _HTML.replace(
    "__LABELS__", json.dumps(LABELS, ensure_ascii=False)
).replace("__MARKET__", json.dumps(_MARKET, ensure_ascii=False))

# uri -> (html, resource _meta). What McpServer.ui_resources holds.
PUBLIC_UI_RESOURCES: dict[str, tuple[str, dict[str, Any]]] = {
    RESULTS_URI: (RESULTS_HTML, RESOURCE_META),
}
