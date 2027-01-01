"""
Module:   chat_feature_coverage
Purpose:  For every tool in frontend/lib/business-features.js, say whether the
          site chat's knowledge covers it — so a new tool cannot ship while the
          chat still answers as if it did not exist (the MEH-3004 bug).
Touches:  nothing — pure data, read by tests/test_meh3012_chat_feature_coverage.py.
Does NOT: hold the chat's words (routers/chat.py SYSTEM_PROMPT and
          RESCUE_KNOWLEDGE_TEMPLATE do), or decide what a business may use
          (business-features.js and the code's flags do).
Related:  frontend/lib/business-features.js:63 (BUSINESS_FEATURES, the list
          this mirrors); frontend/__tests__/DashboardPlacementGuard.test.js
          (the same "registry must account for everything" pattern).
History:  MEH-3012 (creation, after MEH-3004).
          MEH-3528: every live tool now also reaches the prompt by name from
          the registry (services/chat_site_knowledge.py) — that list is the
          safety net; COVERED here is the detailed Q&A for the tools visitors
          ask about.

HOW TO ADD A TOOL. When you add an entry to BUSINESS_FEATURES, add its id to
exactly one of the three maps below, or the guard test fails:
  COVERED       — the chat knows it: the value is a string that must appear
                  in the chat's knowledge (the anchor of its Q&A line).
  PENDING_COPY  — visitors will ask about it, and the chat's wording waits for
                  Sapir's word-for-word approval (workflow rule 22). The value
                  says why. Move it to COVERED when the copy lands.
  NOT_FOR_CHAT  — visitors don't ask the chat about it (a dashboard detail,
                  an insight only the owner sees). The value says why.
"""

COVERED: dict[str, str] = {
    "events": "איפה רואים שווקים ואירועים?",
    "multi_locations": "«דוכן שוק»",
    "primary_cta": "איך יוצרים קשר עם בית עסק?",
    "discovery": "איך מוצאים בתי עסק קרובים",
    "social_signup": "Google/Apple",
    "group_buys": "**מה זה קבוצת רכישה?**",
    # Only while the pilot is on (routers/chat.py _rescue_knowledge).
    "rescue_bags": "**מה זה סל הפתעה?**",
    # MEH-3012: copy approved word for word by Sapir 12/11 («מאשרת הכל»).
    "experiences": "**איפה מוצאים סדנאות וסיורים?**",
    "recipes": "**איפה יש מתכונים?**",
    "offer": "**יש הטבות?**",
    "delivery_areas": "**יש משלוחים?**",
    "delivery_checker": "«בדיקת משלוח לפי עיר»",
    "waitlist": "אפשר להצטרף לרשימת המתנה ולקבל מייל",
    "save_share": "**איך שומרים בית עסק ומקבלים עדכונים?**",
    "follower_updates": "אפשר גם לבחור שם לקבל עדכונים",
    "reviews_contacted": "**מי יכול לכתוב ביקורת?**",
    "verified_badge": "«מאומת» אומר שמישהי מהצוות בדקה",
    "kashrut_verified": "«כשרות מאומתת» אומר",
    "reservist_diet_tags": "«עסק של מילואימניקים»",
    "hours": "**מתי בית עסק פתוח?**",
    "vacation_mode": "כשבית עסק בחופשה",
}

PENDING_COPY: dict[str, str] = {
    # Empty since 12/11: every visitor-facing tool has approved chat copy.
}

_DASHBOARD = "business dashboard detail; the chat sends businesses to the dashboard"
_OWNER_INSIGHT = "an insight only the owner sees"
_ON_THE_PAGE = "self-explanatory where it appears; visitors don't ask the chat"

NOT_FOR_CHAT: dict[str, str] = {
    "product_orders": _DASHBOARD,
    "video": _ON_THE_PAGE,
    "testimonial_screenshots": _ON_THE_PAGE,  # MEH-4271
    "gallery_story": _DASHBOARD,
    "page_fill": _DASHBOARD,
    "owner_assistant": _DASHBOARD,
    "product_details": _DASHBOARD,
    "top_product": _DASHBOARD,
    "map_precision": _DASHBOARD,
    "draft_claim": "admin-led claim flow, reached by a link we send",
    "ai_writer": _DASHBOARD,
    "guides": _DASHBOARD,
    "wa_approval": "automatic message, nothing to ask",
    "onboarding_emails": "automatic emails, nothing to ask",
    "vanity_link": _DASHBOARD,
    "similar_businesses": _ON_THE_PAGE,
    "share_cards": _DASHBOARD,
    "qr_code": _DASHBOARD,
    "google_profile": _DASHBOARD,  # MEH-3641
    "structured_data": "search-engine markup, invisible to visitors",
    "wa_prefill": _ON_THE_PAGE,
    "product_wa": _ON_THE_PAGE,
    "faq_answers": _ON_THE_PAGE,
    "wa_group": _ON_THE_PAGE,
    "nav_buttons": _ON_THE_PAGE,
    "editor_pick": "editorial choice, not something a visitor or business requests",
    "review_request": _DASHBOARD,
    "rescue_schedule": _DASHBOARD,  # MEH-3703: the weekly bag routine
    "views": _OWNER_INSIGHT,
    "search_impressions": _OWNER_INSIGHT,
    "contact_clicks": _OWNER_INSIGHT,
    "favorites_rating": _OWNER_INSIGHT,
    "top_cities": _OWNER_INSIGHT,
    "demand_cities": _OWNER_INSIGHT,
    "drop_point_hosts": _OWNER_INSIGHT,
    "email_alerts": "automatic emails to the owner",
    "completeness": _DASHBOARD,
    # MEH-4569: the updates show on the business page and reach followers by
    # the bell; the registry line (chat_site_knowledge) names the tool.
    "posts": _ON_THE_PAGE,
    # MEH-4506: live tools added to the registry after the 09/12 audit. The
    # visitor-facing ones show where they are used (the order sheet, the
    # product, the business page), and the registry line (chat_site_knowledge)
    # names each tool, as for "posts" above.
    "prepay_deposit": _ON_THE_PAGE,
    "staff_accounts": _DASHBOARD,
    "partner_stores": _ON_THE_PAGE,
    "standing_orders": _ON_THE_PAGE,
    "restock_alerts": _ON_THE_PAGE,
    "cart_reminder": "an email customers get",
    "weekly_summary": "automatic emails to the owner",
    # MEH-4159: the badge carries its own explanation where it appears.
    "certificate_badges": _ON_THE_PAGE,
    # MEH-4467: the line on the page says who supervises and what is missing.
    "kashrut_supervisor": _ON_THE_PAGE,
    # MEH-4896: live owner tools added to the registry on 27/12.
    "menu_photo_import": _DASHBOARD,
    "dish_options": _ON_THE_PAGE,
    "manual_orders": _DASHBOARD,
    "order_calendar": _DASHBOARD,
    "orders_from_ai": _DASHBOARD,
    "product_discounts": _ON_THE_PAGE,
    "punch_card": _ON_THE_PAGE,
    "order_customers": _OWNER_INSIGHT,
    "month_summary": _OWNER_INSIGHT,
}
