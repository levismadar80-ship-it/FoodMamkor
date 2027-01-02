"""
Module:   site_pages
Purpose:  The one list of site pages the AI assistants may point a visitor
          to — a path and the page's Hebrew name. The chat system prompt is
          built from it, and the chat widget turns exactly these paths (and no
          other text) into links.
Touches:  nothing — pure data.
Does NOT: own the link labels the visitor sees (frontend/messages
          `chat.pages.<key>`), or decide routing (Next.js does).
Related:  frontend/lib/site-pages.js (the widget's copy of the paths) ·
          app/routers/chat.py (`pages_prompt_section`) ·
          tests/test_site_pages_registry.py (fails when the two lists differ,
          when a path has no page in frontend/app, or when the prompt names a
          page instead of writing its path).
History:  20/11 — Sapir saw the assistant mention «מחירון» with no link.

WHY A REGISTRY. A model asked to "add links" invents URLs. Big support bots
(Intercom Fin, Zendesk AI) answer only from known content and cite it as a
link to a real article; the same idea here: the model writes a path only from
this list, and the widget links only paths on this list, so a made-up path
stays plain text and never becomes a broken link.
"""

from __future__ import annotations

from typing import Final

# (key, path, Hebrew name the prompt uses). The key names the label under
# `chat.pages.<key>` in frontend/messages. Order = the order in the prompt.
SITE_PAGES: Final[tuple[tuple[str, str, str], ...]] = (
    ("map", "/map", "המפה של בתי העסק"),
    ("events", "/events", "אירועים: שווקים, ימים פתוחים וסדנאות"),
    ("experiences", "/experiences", "חוויות: סדנאות, סיורים וטעימות"),
    ("group_buys", "/group-buys", "קבוצות רכישה"),
    ("favorites", "/favorites", "המועדפים שלי"),
    ("register", "/register", "הרשמה ללקוחות"),
    ("login", "/login", "כניסה"),
    ("join", "/join", "הצטרפות לבתי עסק"),
    ("register_business", "/register/producer", "טופס ההרשמה לבתי עסק"),
    ("pricing", "/join/pricing", "מחירון לבתי עסק"),
    ("dashboard", "/producer/dashboard", "לוח הבקרה של בית העסק"),
    ("recommend", "/recommend", "המלצה על בית עסק"),
    ("about", "/about", "אודות"),
    ("contact", "/contact", "כתבו לנו: הטופס לפנייה אלינו"),
    ("terms", "/terms", "תנאי השימוש"),
    ("terms_business", "/terms/business", "התנאים לבתי עסק"),
    ("privacy", "/privacy", "מדיניות הפרטיות"),
    ("accessibility", "/accessibility", "הצהרת נגישות"),
    # MEH-4821 (Sapir 01/01/2027): the pages a shopper or a business asks about.
    ("producers", "/producers", "רשימת כל בתי העסק"),
    ("categories", "/categories", "כל הקטגוריות"),
    ("season", "/producers/season", "מה בעונה עכשיו"),
    ("surprise", "/surprise", "הפתיעו אותי: החלקה בין מוצרים, סדנאות ואירועים"),
    ("my_orders", "/my-orders", "ההזמנות שלי (אחרי כניסה לחשבון)"),
    ("cart", "/cart", "העגלות שלי"),
    ("settings", "/settings", "הגדרות החשבון (אחרי כניסה לחשבון)"),
    ("help", "/help", "מרכז העזרה"),
    ("cancel_deal", "/help/cancel", "ביטול עסקה"),
    ("badges", "/about/badges", "מה אומרים התגים"),
    ("process", "/about/process", "איך בודקים ומאשרים בתי עסק"),
    ("join_tools", "/join/tools", "כל הכלים לבתי עסק"),
    ("join_orders", "/join/orders", "לבתי עסק: איך מקבלים הזמנות דרך מהמקור"),
    ("join_group_buys", "/join/group-buys", "לבתי עסק: איך פותחים קבוצת רכישה"),
    (
        "join_compare",
        "/join/compare",
        "לבתי עסק: מה חנות במהמקור מוסיפה לרשתות, לטלפון ולאתר משלהם",
    ),
    ("join_check", "/join/check", "בדיקה חינמית לבתי עסק: כמה קל למצוא אותם ברשת"),
    ("guides", "/about/for-businesses/guides", "כל המדריכים לבתי עסק"),
    (
        "guide_business_story",
        "/about/for-businesses/guides/business-story",
        "מדריך: איך לכתוב סיפור טוב על העסק",
    ),
    (
        "guide_product_photography",
        "/about/for-businesses/guides/product-photography",
        "מדריך: איך לצלם את המוצרים בטלפון",
    ),
    (
        "guide_customer_messages",
        "/about/for-businesses/guides/customer-messages",
        "מדריך: איך להגיב להודעות שמגיעות אליכם",
    ),
    (
        "guide_asking_for_reviews",
        "/about/for-businesses/guides/asking-for-reviews",
        "מדריך: איך לבקש ביקורות מלקוחות",
    ),
    (
        "guide_product_pricing",
        "/about/for-businesses/guides/product-pricing",
        "מדריך: איך לתמחר מוצר",
    ),
    (
        "guide_getting_found",
        "/about/for-businesses/guides/getting-found",
        "מדריך: איך לקוחות מוצאים אתכם",
    ),
    (
        "guide_seasonal_calendar",
        "/about/for-businesses/guides/seasonal-calendar",
        "מדריך, לוח שנה לחגים: מה להכין ומתי",
    ),
    (
        "guide_delivery_days",
        "/about/for-businesses/guides/delivery-days",
        "מדריך: נקודות איסוף וימי משלוח",
    ),
    (
        "guide_whatsapp_replies",
        "/about/for-businesses/guides/whatsapp-replies",
        "מדריך: תשובות מוכנות בוואטסאפ ביזנס",
    ),
    (
        "guide_events_workshops",
        "/about/for-businesses/guides/events-workshops",
        "מדריך: איך מפרסמים סדנה או אירוע באתר",
    ),
    (
        "guide_getting_paid",
        "/about/for-businesses/guides/getting-paid",
        "מדריך: איך מקבלים תשלום מלקוחות",
    ),
    (
        "guide_self_check",
        "/about/for-businesses/guides/self-check",
        "מדריך, בדיקה עצמית: איפה העסק שלכם מופיע",
    ),
)

# MEH-3004: /rescue answers 404 while the pilot is off, so it joins the
# prompt's list only when the rescue paragraph does (chat._base_system_prompt).
# The businesses' page about bags answers 404 with it (lib/tool-guides.js).
RESCUE_PAGES: Final = (
    ("rescue", "/rescue", "סלי הפתעה"),
    ("join_rescue", "/join/rescue", "לבתי עסק: איך מוכרים סלי הפתעה"),
)

PATHS: Final = frozenset(path for _, path, _ in (*SITE_PAGES, *RESCUE_PAGES))

# MEH-3528: every static page on the site is either on the list above or here,
# with the reason the assistant does not send visitors to it.
# tests/test_site_pages_registry.py fails on a new page that is in neither, so
# nobody has to remember to tell the assistant about a new page.
# Not checked: pages with a [param] segment (one per business, event, token),
# and the /admin, /dev and /producer/dashboard/* subtrees (the assistant
# points to /producer/dashboard itself).
_FLOW = "reached from an email or a step in a flow, not a place to send a visitor"
_ABOUT = "a content page under /about; the assistant points to /about or /join"
NOT_FOR_ASSISTANT: Final[dict[str, str]] = {
    "/about/for-businesses": _ABOUT,
    "/about/why-local": _ABOUT,
    "/account-deleted": _FLOW,
    "/business-gone": _FLOW,
    # MEH-4232: the handover list, opened only from the owner's private link.
    "/order/handover": _FLOW,
    # MEH-2109: docs for developers connecting an AI assistant, not for a shopper.
    "/mcp": "developer documentation of the public MCP server, not a page for a visitor",
    "/claim": "a business owner claims a listing from its business page",
    "/delivery-waitlist/host-confirm": _FLOW,
    "/delivery-waitlist/unsubscribe": _FLOW,
    "/forgot-password": "reached from /login",
    "/freshness/confirm": _FLOW,
    "/holiday-hours/confirm": _FLOW,  # MEH-4568
    "/messages": "redirects to the questions on /about; the site has no inbox",
    "/my-group-buys": "the signed-in visitor's own group buys, reached from the header menu",
    "/newsletter/confirm": _FLOW,
    "/newsletter/unsubscribe": _FLOW,
    "/owner-invite": _FLOW,
    "/register/organizer": "event organizers are outside the assistant's knowledge",
    "/reset-password": _FLOW,
    "/staff-invite": _FLOW,
    "/oauth/authorize": _FLOW,  # owner MCP consent, opened by Claude/ChatGPT
    "/order-destinations/verify": _FLOW,  # MEH-4432: the e-mailed confirm link
    "/unsubscribe/order-copies": _FLOW,  # MEH-4424: stop order copies
    "/unsubscribe/cart-reminders": _FLOW,  # Refs MEH-4069: stop cart reminders
    "/unsubscribe/weekly": _FLOW,
    "/unsubscribe/owner": _FLOW,
    "/verify-email": _FLOW,
}


def pages_prompt_section(*, include_rescue: bool = False) -> str:
    pages = (*SITE_PAGES, *RESCUE_PAGES) if include_rescue else SITE_PAGES
    lines = "\n".join(
        f"{path} — {name}"  # dash-ok: a prompt line, no reader sees it
        for _, path, name in pages
    )
    return (
        "**עמודים באתר**\n"
        "כשאת מפנה לעמוד באתר, כתבי את הכתובת שלו בדיוק כמו ברשימה, למשל "
        "/join/pricing, והיא תופיע לגולשים כקישור עם שם העמוד. אל תכתבי גם "
        "את שם העמוד ליד הכתובת. אל תכתבי כתובת שאינה ברשימה, ואל תמציאי "
        "כתובות או קישורים לאתרים אחרים.\n"
        f"{lines}"
    )
