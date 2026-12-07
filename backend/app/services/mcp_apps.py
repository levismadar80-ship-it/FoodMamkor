"""
Module:   mcp_apps
Purpose:  The MCP Apps view (the `io.modelcontextprotocol/ui` extension) for
          search_businesses: a `ui://` HTML resource that hosts which support
          MCP Apps (Claude, ChatGPT, VS Code) render as business cards in the
          chat, instead of showing the JSON result.
Touches:  nothing: a constant HTML page (mcp_apps_view.html, read at import). The host fills it from the tool's
          structuredContent over postMessage; the page never fetches.
Does NOT: import the SDK (services/mcp_sdk.py serves it), add copy: every
          label is an existing he.json value (tests/test_meh2109_mcp_apps.py
          holds them equal).
Related:  https://github.com/modelcontextprotocol/ext-apps (spec 2026-01-26) ·
          mcp/server/apps.py in the installed SDK (the constants below).
History:  MEH-2109 phase 2 (07/12/2026).
"""

import json
from pathlib import Path
from typing import Any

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
}
LABELS = {
    "delivery": "משלוח",
    "pickup": "איסוף עצמי",
    "verified": "מאומת",
    "all": "לכל בתי העסק",
    "reviews": "ביקורות",
    "products": "מוצרים",
    "full_page": "לעמוד המלא של {name}",
}

# Images are Cloudinary URLs; the host's sandbox blocks every other origin.
RESOURCE_META: dict[str, Any] = {
    "ui": {
        "csp": {"resourceDomains": ["https://res.cloudinary.com"]},
        "prefersBorder": False,
    }
}

TOOL_META: dict[str, Any] = {"ui": {"resourceUri": RESULTS_URI}}

# The page itself lives beside this file as plain HTML, so the backend's
# email-template scans (tests/test_email_logo.py, test_meh0000_email_frame.py,
# which read *.py) never mistake it for an email.
_HTML = (Path(__file__).with_name("mcp_apps_view.html")).read_text(encoding="utf-8")

RESULTS_HTML = _HTML.replace("__LABELS__", json.dumps(LABELS, ensure_ascii=False))

# uri -> (html, resource _meta). What McpServer.ui_resources holds.
PUBLIC_UI_RESOURCES: dict[str, tuple[str, dict[str, Any]]] = {
    RESULTS_URI: (RESULTS_HTML, RESOURCE_META),
}
