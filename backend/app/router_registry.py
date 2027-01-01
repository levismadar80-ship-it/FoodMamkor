from fastapi import FastAPI

from app.routers import (
    admin,
    admin_business_content,
    admin_order_on_behalf,
    admin_decisions,
    admin_draft_merge,
    admin_owned_merge,
    admin_experiences,
    admin_ai_visibility,
    admin_checklist,
    admin_extra,
    admin_kashrut,
    admin_emails,  # MEH-3404
    admin_holiday_campaigns,
    admin_outreach,
    admin_producer_locations,
    admin_product_import,
    admin_approvals,  # MEH-2359
    admin_product_stamps,  # MEH-4254
    admin_product_organize,
    admin_recipes,
    admin_requests,  # MEH-4467
    admin_review_link,
    admin_test_business,
    admin_whatsapp,
    alerts,
    admin_passkey,
    auth,
    auth_register_producer,
    auth_google_code,
    business_push,  # MEH-4650
    business_suggestions,
    catalog_connections,  # ADR-044 phase 2
    category_requests,
    chat,
    chat_owner,
    chat_owner_photo,
    cities,
    partner_stores,
    events,
    experiences,
    favorites,
    favorites_share,
    google_rating,
    group_buys,
    group_buy_capacity,
    group_buy_mine,
    group_buy_pickup,
    my_orders_any,
    health,
    holiday_mode,
    marketing,
    mcp,
    mcp_admin,
    mcp_customer,
    mcp_owner,
    newsletter_one_click,
    oauth,
    order_destination_unsubscribe,
    organizers,
    producer_claim,
    producer_draft_preview,
    producer_me,
    producer_me_analytics,
    producer_me_locations,
    producer_me_order_destinations,  # MEH-4432
    producer_me_review,
    producer_me_weekly_summary,
    owner_email_unsubscribe,
    owner_passkey,  # MEH-4467
    producer_name_check,
    producer_access_request,
    producer_identity_check,
    producer_name_requests,
    producer_social,
    admin_social_posts,
    producer_video,
    producer_owner_invite,
    producer_owner_invite_existing,
    producer_owner_detach,
    producer_recipes,
    producer_posts,
    producer_faqs,
    public_openapi,
    billing,
    billing_payments,
    billing_statements,
    product_organize,
    testimonials,
    producer_google_profile,
    product_describe,
    menu_import,
    signup_import,
    page_fill,
    form_fill,
    product_order_business,
    product_order_owner_add,
    product_order_edit,
    product_order_practice,
    product_order_notes,
    product_order_month_report,
    product_order_feed,
    order_handover,  # MEH-4232
    product_order_payments,
    product_order_punch,
    producer_staff,
    product_order_buyer,
    product_order_offer,
    product_restock,  # MEH-4000 follow-up: «לעדכן אותי»
    saved_carts,  # Refs MEH-4069: cart mirror + cart reminder
    product_order_slot_alerts,  # MEH-3216 follow-up: «לעדכן אותי אם יתפנה»
    product_options,  # MEH-4572
    product_variants,
    product_sale,  # sale price «במקום X» (26/12)
    product_orders,
    rescue,
    rescue_pilot,
    producers,
    registrations,
    page_freshness,
    holiday_hours,  # MEH-4568
    report_info,
    reports,
    reviews,
    review_reply_suggest,
    writing_help,
    saved_items,
    search,
    system,
    upload,
    users_me,
    resend_webhook,
    whatsapp_webhook,
    leads_sync,
)


def _include_producer_me(app: FastAPI) -> None:
    """One /producers/me prefix, four files by area so each can be read whole."""
    app.include_router(producer_me.router)
    app.include_router(producer_me_analytics.router)
    app.include_router(producer_me_review.router)
    app.include_router(producer_me_locations.router)
    app.include_router(catalog_connections.router)
    # MEH-4432: owner adds order destinations; staff confirm (ADR-045).
    app.include_router(producer_me_order_destinations.router)
    app.include_router(producer_me_order_destinations.public_router)
    app.include_router(producer_me_weekly_summary.router)  # MEH-3212
    app.include_router(menu_import.router)  # MEH-3430: /producers/me/menu-import
    app.include_router(signup_import.router)  # MEH-297: /register/producer/import
    # MEH-3479: owner + admin «הצעת תיאור» (no /producers/me prefix on the router)
    app.include_router(product_describe.router)
    # MEH-3480: owner «הצעת תשובה» to a review (/reviews/{id}/reply/suggest),
    # here beside its sibling AI suggestion to keep register_routers short.
    app.include_router(review_reply_suggest.router)
    # MEH-4467: owner «הצעת ניסוח» for an update, an answer and the owner story
    app.include_router(writing_help.router)
    # MEH-3483: «ספרו לנו על העסק» — owner + admin draft of the page fields
    app.include_router(page_fill.router)
    # MEH-4271: praise screenshots, owner (/producers/me/testimonials) + admin
    # queue (/admin/testimonials); here to keep register_routers short.
    app.include_router(testimonials.router)
    app.include_router(testimonials.admin_router)
    # owner assistant (26/11): POST /chat/owner, the dashboard's own assistant
    app.include_router(chat_owner.router)
    # MEH-4013: POST /chat/owner/product-photo, a product photo in the assistant
    app.include_router(chat_owner_photo.router)
    # MEH-3740: «יש לכם מתכון כתוב?» — one draft route for every dashboard form
    app.include_router(form_fill.router)
    # MEH-3641: «הפרופיל שלכם בגוגל» — /producers/me/google-profile
    app.include_router(producer_google_profile.router)


def _include_owner_links(app: FastAPI) -> None:
    """The routers a business owner reaches from a signed link in a message."""
    # MEH-2322: owner-claim link (admin claim-link, public preview, claim).
    app.include_router(producer_claim.router)
    # MEH-3377: read-only preview link for an ownerless draft, and the admin's
    # «פרסום בהסכמה» for it.
    app.include_router(producer_draft_preview.router)
    # MEH-2974: two routers, one module — the admin half carries
    # `require_admin`, the public half is reached with the invite token alone.
    # Same split, same reason, as admin_outreach's `prefill_router` below.
    app.include_router(producer_owner_invite.router)
    app.include_router(producer_owner_invite.public_router)
    app.include_router(producer_owner_invite_existing.router)  # MEH-3256
    app.include_router(producer_owner_detach.router)  # MEH-3256 (D9)
    # MEH-3212: the List-Unsubscribe one-click target of the weekly summary.
    app.include_router(producer_me_weekly_summary.one_click_router)
    # 10/12 notifications audit: the «להפסקת…» link of every owner email category.
    app.include_router(owner_email_unsubscribe.router)
    # MEH-4429: the way out of a business's order copies, by email link.
    app.include_router(order_destination_unsubscribe.router)
    # Page freshness: the «כן, הכול נכון» link in the monthly owner email.
    app.include_router(page_freshness.router)
    # MEH-4568: the pre-holiday hours question (dashboard row + email link).
    app.include_router(holiday_hours.router)


def _include_search(app: FastAPI) -> None:
    """The two ways to search the catalog from outside the pages."""
    app.include_router(search.router)
    # MEH-2109: the public read-only MCP server for AI assistants. Here only
    # to keep register_routers under the statement limit.
    app.include_router(mcp.router)
    # MEH-2109 (07/12): the public subset of the OpenAPI spec, /openapi.json.
    app.include_router(public_openapi.router)
    # Owner MCP (03/12/2026, refs MEH-2109): the OAuth 2.1 server and the
    # token-protected MCP server a business owner connects to Claude/ChatGPT.
    app.include_router(oauth.router)
    app.include_router(mcp_owner.router)
    app.include_router(mcp_customer.router)
    # Admin MCP (10/12/2026, refs MEH-2109): off unless MCP_ADMIN_ENABLED.
    app.include_router(mcp_admin.router)


def _include_admin(app: FastAPI) -> None:
    """admin_decisions FIRST: its static GET /admin/producers/pending and
    /admin/producers/rejection-presets must match before admin.router's
    GET /admin/producers/{producer_id} (the order they had in one file)."""
    app.include_router(admin_decisions.router)
    app.include_router(admin.router)
    # MEH-3472: admin product groups + order (drafts included); same rules
    # as the owner's routes via services/product_organize.py. Here, not in
    # register_routers, to keep that function under the statement limit.
    app.include_router(admin_product_organize.router)
    # MEH-3865: move a prepared draft to the owner who registered herself.
    app.include_router(admin_draft_merge.router)
    app.include_router(admin_owned_merge.router)  # MEH-3885
    # MEH-2952 chunk 4: the «עסק בדיקה» switch. Here for the same reason.
    app.include_router(admin_test_business.router)
    # MEH-4026: the admin's «request a review» link. Here for the same reason.
    app.include_router(admin_review_link.router)
    # MEH-4254: review of a product's package stamp. Here for the same reason.
    app.include_router(admin_product_stamps.router)
    # MEH-2359: one list of all that waits for approval. Here for the same reason.
    app.include_router(admin_approvals.router)
    # MEH-3690: POST /auth/google/code, our own Google button's code swap.
    # Here only to keep register_routers under the statement limit.
    app.include_router(auth_google_code.router)


def _register_flagged_features(app: FastAPI) -> None:
    """Features behind a switch that is off by default. Split out of
    register_routers only to keep that function under the statement limit
    (MEH-3218); the order of registration carries no meaning."""
    # MEH-2646: the rescue-bags pilot. Every route inside answers 404 while
    # RESCUE_BAGS_ENABLED is off, which is its default — registering the
    # routers does not expose the feature.
    # Registered last simply to keep the pilot's two lines together; the
    # position carries no meaning. (It was briefly believed to shrink the
    # openapi.json diff — measured, it does not: the ~450 apparent deletions
    # there are JSON key reflow, and a semantic compare against HEAD shows
    # exactly 8 paths and 10 schemas added and nothing else changed.)
    app.include_router(rescue.router)
    app.include_router(rescue.admin_router)
    # MEH-2649: GET /producers/me/rescue/orders — the business's own counter
    # list, beside /producers/me/group-buys.
    app.include_router(rescue.me_router)
    # MEH-2921: which of the business's pickup points are in a pilot town.
    app.include_router(rescue_pilot.router)
    # MEH-3218: on-site ordering, stage 1 — the business's ordering settings.
    # Every route answers 404 while PRODUCT_ORDERS_ENABLED is off (the default).
    app.include_router(product_orders.me_router)
    app.include_router(product_orders.admin_router)
    app.include_router(admin_order_on_behalf.router)  # MEH-4022
    # MEH-3262: stage 2a — the business's weekly windows, a product's ordering
    # fields, and the public order menu. Same flag, same 404 while off.
    app.include_router(product_order_offer.me_router)
    app.include_router(product_order_offer.public_router)
    # MEH-3617: a product's sizes or flavours (owner or admin). Not behind
    # the ordering flag: the business page shows them either way.
    app.include_router(product_options.router)  # MEH-4572
    app.include_router(product_variants.router)
    app.include_router(product_sale.router)
    app.include_router(product_restock.router)
    app.include_router(saved_carts.router)
    app.include_router(product_order_slot_alerts.router)
    # MEH-3263: stage 2b — the order itself: the buyer sends and follows it,
    # the business acts on it. Same flag, same 404 while off.
    app.include_router(product_order_buyer.router)
    app.include_router(product_order_punch.me_router)
    app.include_router(product_order_punch.orders_router)
    app.include_router(product_order_business.router)
    app.include_router(product_order_owner_add.router)  # MEH-4200
    # 26/12/2026: the business changes the lines of an open order, or its hour (MEH-4035).
    app.include_router(product_order_edit.router)
    app.include_router(product_order_practice.router)  # MEH-4882
    # MEH-4038: the business's private notes on an order and on a customer.
    app.include_router(product_order_notes.router)
    # MEH-4650: the owner's «new order» Web Push switch. Same flag.
    app.include_router(business_push.router)
    # MEH-3962: the business's payment log on an order (deposit, balance).
    app.include_router(product_order_payments.router)
    # MEH-3962: «סיכום החודש», the owner's month and the accountant's file.
    app.include_router(product_order_month_report.router)
    # MEH-3962: the owner's private calendar link and its feed.
    app.include_router(product_order_feed.router)
    # MEH-4232: the link to one list of orders, for a pickup host or a driver.
    app.include_router(order_handover.router)
    # MEH-3526: order staff — invite, accept, remove, leave.
    app.include_router(producer_staff.owner_router)
    app.include_router(producer_staff.invite_router)
    app.include_router(producer_staff.member_router)
    # MEH-3592: quantity edit, waitlist, the business's caps / stop switch.
    app.include_router(group_buy_capacity.router)
    # MEH-3609: «הקבוצות שלי», the caller's own group buys. Like MEH-3592's
    # line above, it has no flag: it sits here beside its group-buy siblings.
    app.include_router(group_buy_mine.router)
    # MEH-3735: pickup codes, «נמסר» / «לא הגיע», the admin block release.
    app.include_router(group_buy_pickup.router)
    app.include_router(group_buy_pickup.admin_router)
    # MEH-3698: does «ההזמנות שלי» have anything? One read for the menu gate.
    app.include_router(my_orders_any.router)


def _include_webhooks(app: FastAPI) -> None:
    """Inbound webhooks from outside services; each one checks a signature."""
    # MEH-509 PR2c: Meta WhatsApp webhook receiver. /webhook/whatsapp.
    app.include_router(whatsapp_webhook.router)
    # MEH-3839: Resend delivery events. /webhook/resend.
    app.include_router(resend_webhook.router)
    # MEH-4310: the leads Google Sheet pulls this (shared secret). /internal/leads-sync.
    app.include_router(leads_sync.router)


def _register_admin_on_behalf(app: FastAPI) -> None:
    """Admin writes made on a business's behalf. Its own function because
    register_routers sits at ruff's 50-statement cap (PLR0915)."""
    # MEH-3333: admin CRUD for a business's locations (pickup points).
    app.include_router(admin_producer_locations.router)
    # MEH-3873: admin writes a business's events + experiences, with consent.
    app.include_router(admin_business_content.router)


def _include_signup_checks(app: FastAPI) -> None:
    """The sign-up form's read-only «already on the site?» lookups. Their own
    function because register_routers sits at ruff's 50-statement cap."""
    app.include_router(producer_name_check.router)  # MEH-3086
    app.include_router(producer_identity_check.router)  # MEH-3884
    app.include_router(producer_access_request.router)  # MEH-4096


def _include_admin_kashrut_and_campaigns(app: FastAPI) -> None:
    """Kept together so register_routers stays under the statement cap
    (PLR0915); order is unchanged: kashrut where it was, campaigns after."""
    app.include_router(admin_kashrut.router)
    app.include_router(admin_requests.router)  # MEH-4467
    # MEH-4210: holiday email campaigns (admin writes, approves, cancels).
    app.include_router(admin_holiday_campaigns.router)
    app.include_router(newsletter_one_click.router)  # MEH-4210 one-click


def _include_admin_checklist_and_ai_visibility(app: FastAPI) -> None:
    """Kept together so register_routers stays under the statement cap
    (PLR0915); order is unchanged: checklist, then the AI-visibility test."""
    app.include_router(admin_checklist.router)
    app.include_router(admin_ai_visibility.router)  # AI-visibility test


def _include_moderated_owner_edits(app: FastAPI) -> None:
    """Owner edits that wait for an admin before they reach the page."""
    # MEH-1872: the re-moderated name-change route. Deliberately NOT part of
    # producer_me — that router's writable-field set is what MEH-1851 closed.
    app.include_router(producer_name_requests.router)
    # MEH-339: the business video (owner + admin).
    app.include_router(producer_social.router)
    app.include_router(admin_social_posts.router)  # MEH-3327
    app.include_router(producer_video.router)


def _include_owner_page_texts(app: FastAPI) -> None:
    """Texts a business writes on its page (owner + admin take-down)."""
    app.include_router(producer_posts.router)  # MEH-4569: updates
    app.include_router(producer_faqs.router)  # MEH-3506: questions + answers


def _include_group_buys(app: FastAPI) -> None:
    """Group buys: public, admin and the owner's list, in their old order
    (moved out of register_routers for the PLR0915 statement cap)."""
    app.include_router(group_buys.router)
    app.include_router(group_buys.admin_router)
    # MEH-2437: GET /producers/me/group-buys.
    app.include_router(group_buys.me_router)


def _include_admin_sent_messages(app: FastAPI) -> None:
    """What we sent and whether it arrived (its own function for the PLR0915
    statement cap)."""
    # MEH-771 Chunk C: admin view of undelivered WhatsApp sends.
    app.include_router(admin_whatsapp.router)
    # MEH-3404: the emails we sent, whether each arrived, and send again.
    app.include_router(admin_emails.router)


def _include_favorites(app: FastAPI) -> None:
    """What a customer saved, and the link that shows it to others."""
    app.include_router(favorites.router)
    app.include_router(favorites_share.router)  # MEH-4783
    app.include_router(saved_items.router)  # MEH-2557


def _include_passkeys(app: FastAPI) -> None:
    """/auth/passkey/*: the admin second factor (MEH-3305) and a business's sign-in (MEH-4467)."""
    app.include_router(admin_passkey.router)
    app.include_router(owner_passkey.router)


def _include_billing(app: FastAPI) -> None:
    """What a business is charged, its monthly statements, and its payments."""
    app.include_router(billing.router)  # MEH-3181
    app.include_router(billing_statements.router)  # MEH-3180
    app.include_router(billing_payments.router)  # MEH-3180


def register_routers(app: FastAPI) -> None:
    """Register every router in the same order they appeared in main.py.

    Order is preserved to keep the diff small; FastAPI matches by path, not
    registration order, so order is not safety-critical. The two new routers
    (system, holiday_mode) are appended last to mirror the original layout
    where `/`, `/health`, `/push-vapid-key`, and `/holiday-mode` were defined
    inline AFTER the `app.include_router(...)` block.
    """
    app.include_router(auth.router)
    app.include_router(auth_register_producer.router)  # MEH-3293: split out of auth.py
    _include_passkeys(app)
    app.include_router(cities.router)
    app.include_router(partner_stores.router)  # MEH-4272
    _include_signup_checks(app)
    _include_producer_me(app)
    app.include_router(product_organize.router)  # MEH-3055
    _include_billing(app)
    _include_owner_links(app)
    app.include_router(producers.router)
    app.include_router(organizers.router)  # MEH-2461
    _include_favorites(app)
    _include_admin(app)
    app.include_router(admin_extra.router)
    # MEH-3646 (MEH-796): the home_products router was deleted. It was unmounted
    # since MEH-1406 (the brand rule of that time, changed by ADR-022) with two open
    # security defects (MEH-1739, MEH-1740; MEH-1743). Do not bring it back.
    # TestHomeProductsKillSwitch keeps every /home-products route a 404.
    app.include_router(reports.router)
    # MEH-1443: email-only "report wrong info" (distinct from the DB-backed
    # abuse reports above — see routers/report_info.py "Does NOT").
    app.include_router(report_info.router)
    app.include_router(upload.router)
    app.include_router(marketing.router)
    app.include_router(events.router)
    app.include_router(experiences.router)
    app.include_router(admin_experiences.router)
    # MEH-2763: on-site sign-ups for events + experiences.
    app.include_router(registrations.router)
    # MEH-589: producer recipes chunk 2/4
    app.include_router(producer_recipes.router)
    _include_owner_page_texts(app)
    app.include_router(admin_recipes.router)
    _register_admin_on_behalf(app)
    # MEH-2312: admin catalog import → drafts → approve.
    app.include_router(admin_product_import.router)
    app.include_router(reviews.router)
    # MEH-1490: live-fetch Google-rating trust line (read-only proxy; no
    # persistence). Registered near reviews — it's the external counterpart to
    # the native review block, but a separate router (ToS visual separation).
    app.include_router(google_rating.router)
    _include_search(app)
    app.include_router(users_me.router)
    app.include_router(admin_outreach.router)
    app.include_router(admin_outreach.prefill_router)
    _include_admin_sent_messages(app)
    app.include_router(chat.router)
    # MEH-2633: public community suggestions (POST /business-suggestions).
    app.include_router(business_suggestions.router)
    app.include_router(category_requests.router)
    _include_moderated_owner_edits(app)
    _include_group_buys(app)
    app.include_router(alerts.router)
    _include_admin_kashrut_and_campaigns(app)
    _include_admin_checklist_and_ai_visibility(app)
    app.include_router(health.router)
    app.include_router(system.router)
    app.include_router(holiday_mode.router)
    _include_webhooks(app)
    _register_flagged_features(app)
