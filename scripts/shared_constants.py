#!/usr/bin/env python3
"""
Module:   shared_constants
Purpose:  Writes frontend/lib/server-constants.json: every limit, list
          and status the site's forms must agree on with the server, read from
          the backend modules that own them. The frontend imports the JSON
          instead of keeping its own copy, so a cap changed on the server
          reaches the form with no second edit.
Touches:  frontend/lib/server-constants.json (writes it).
Does NOT: hold any value of its own — each entry names its owner below.
Related:  tests/test_shared_constants.py (fails when the JSON is stale) ·
          scripts/site_route_names.py (the same pattern, the other direction).
History:  03/12/2026 (refs MEH-2109): an audit found ~25 values kept by hand
          on both sides, most compared by nothing but a "mirrors" comment.

Usage: python scripts/shared_constants.py          # rewrite the file
       python scripts/shared_constants.py --check  # exit 1 if it is stale

Direction: backend → frontend. The Vercel build sees only frontend/, so the
frontend reads a checked-in copy.
"""

from __future__ import annotations

import hashlib
import json
import sys
import typing
from dataclasses import asdict
from datetime import timedelta
from typing import get_args
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
OUT = ROOT / "frontend/lib/server-constants.json"


def build() -> dict[str, object]:
    from app import (
        allergens,
        auth,
        constants,
        cuisine_styles,
        kashrut_supervisors,
        limits,
        listing_filters,
        pricing,
        site_pages,
    )
    from app.models import (
        producer_faqs,
        producer_posts,
        product_order_notes,
        product_order_payments,
        product_orders,
        rescue,
        saved_carts,
    )
    from app.routers import (
        alerts,
        google_rating,
        menu_import,
        producer_name_check,
        product_order_business,
    )
    from app.schemas import (
        catalog,
        cities_match,
        delivery_time,
        experiences,
        group_buys_requests,
        market_stands,
        owner_chat,
        page_fill,
        partner_stores,
        payment_link,
        product_order_buy,
        product_order_gift,
        product_order_owner_add,
        product_options,
        product_organize,
        recipes_outreach,
        site,
    )
    from app.schemas import producer as producer_schema
    from app.schemas import product_orders as order_settings
    from app.schemas import rescue_schedule, schemas
    from app.services import (
        listing_extra_filters,
        category_slug,
        course_meetings,
        delivery_validation,
        draft_preview,
        experience_sessions,
        human_check,
        menu_reader,
        password_policy,
        product_daily_stock,
        product_order_copy,
        product_order_create,
        product_order_no_show,
        product_order_custom,
        product_order_outbox,
        product_order_paid,
        product_order_repeat,
        product_order_search,
        request_photos,
        rescue_no_show,
        review_photos,
        one_time_secret,
        share_links,
        submission_gate,
        top_categories,
    )
    from app.slug_utils import LATIN_SLUG_MAX
    from app.utils import hebrew_search, phone

    launch_over = pricing.LAUNCH_OVER_FROM
    launch_end_shown = pricing.LAUNCH_END_PUBLISHED_ON
    values: dict[str, object] = {
        # Which categories ask for a manufacturer licence / a grower declaration.
        "license_required_categories": list(constants.LICENSE_REQUIRED_CATEGORIES),
        "farmer_declaration_categories": list(constants.FARMER_DECLARATION_CATEGORIES),
        "max_gallery_images": limits.MAX_GALLERY_IMAGES,
        "business_description_max": limits.BUSINESS_DESCRIPTION_MAX,
        "owner_bio_max": limits.OWNER_BIO_MAX,
        # The owner's offer headline and «עדכונים» posts (MEH-4443: the
        # last caps the dashboard kept as its own named copies).
        "offer_headline_max": catalog.MAX_OFFER_HEADLINE,
        "post_max_chars": producer_posts.POST_MAX_CHARS,
        "max_live_posts": limits.MAX_LIVE_POSTS,
        # «כרטיסייה ללקוחות»: orders to a gift, and the gift's text.
        "punch_card_min_needed": product_orders.PUNCH_CARD_MIN_NEEDED,
        "punch_card_max_needed": product_orders.PUNCH_CARD_MAX_NEEDED,
        "punch_card_reward_max": product_orders.PUNCH_CARD_REWARD_MAX,
        # MEH-3506: the business's own questions and answers.
        "faq_question_max": producer_faqs.FAQ_QUESTION_MAX,
        "faq_answer_max": producer_faqs.FAQ_ANSWER_MAX,
        "max_faqs": limits.MAX_FAQS,
        "business_tagline_max": limits.BUSINESS_TAGLINE_MAX,
        # Never shown: the page says its own line for a sign-in that is over.
        "sign_in_over_detail": constants.SIGN_IN_OVER_DETAIL,
        "referral_source_keys": list(constants.REFERRAL_SOURCE_KEYS),
        # The main contact button's channels, in fallback order.
        "contact_methods": list(constants.CONTACT_METHODS),
        # MEH-4478: the place features a location can declare, in display order.
        "place_features": list(constants.PLACE_FEATURES),
        # Business categories: [slug, department group], in display order (MEH-3531).
        "category_taxonomy": [list(p) for p in category_slug.CATEGORY_GROUPS.items()],
        # Event / experience categories: [wire value, label key], in form order.
        "event_categories": [list(pair) for pair in constants.EVENT_CATEGORIES],
        "experience_categories": [
            [value, key] for key, value in experiences._EXPERIENCE_CATEGORY_KEYS.items()
        ],
        # The filters of the events / experiences / group buys / surprise bag
        # pages; the assistants' tools are held to the same list.
        "listing_filters": {
            page: {name: list(values) for name, values in filters.items()}
            for page, filters in listing_filters.LISTING_FILTERS.items()
        },
        "rescue_pickup_hours": {
            key: list(hours)
            for key, hours in listing_filters.RESCUE_PICKUP_HOURS.items()
        },
        "rescue_bag_type_by_category": listing_filters.RESCUE_BAG_TYPE_BY_CATEGORY,
        # Pages the chat assistants may link to: path → label key.
        "site_pages": {
            path: key
            for key, path, _ in (*site_pages.SITE_PAGES, site_pages.RESCUE_PAGE)
        },
        # Product allergen codes, canonical order.
        "allergen_codes": list(allergens.ALLERGEN_CODES),
        # «סגנון מטבח»: the closed list and the per-business cap (MEH-4368).
        "cuisine_styles": list(cuisine_styles.CUISINE_STYLES),
        "max_cuisine_styles": cuisine_styles.MAX_CUISINE_STYLES,
        # The categories whose owners are asked for a style.
        "cuisine_category_slugs": list(cuisine_styles.CUISINE_CATEGORY_SLUGS),
        # «מי משגיח»: the bodies the filter offers, and the free-text one (MEH-4467).
        "kashrut_supervisors": list(kashrut_supervisors.SUPERVISOR_CODES),
        # MEH-4467: the allergens and the prices the «סינון» panel offers.
        "filter_allergens": list(allergens.FILTER_ALLERGENS),
        "price_limits": list(listing_extra_filters.PRICE_LIMITS),
        "other_supervisor": kashrut_supervisors.OTHER_SUPERVISOR,
        "max_supervisor_name": kashrut_supervisors.MAX_SUPERVISOR_NAME,
        # Photos on one customer review (MEH-3034).
        "max_review_photos": review_photos.MAX_REVIEW_PHOTOS,
        # Photos on one sample-page request (MEH-4399).
        "max_request_photos": request_photos.MAX_REQUEST_PHOTOS,
        # Why a rescue item is up for grabs, form order (MEH-4421).
        "rescue_reasons": list(rescue.RESCUE_REASONS),
        # How a business takes payment (producers.payment_info).
        "payment_methods": list(schemas.PAYMENT_METHODS),
        "payment_timings": list(schemas.PAYMENT_TIMINGS),
        "payment_note_max": schemas.PAYMENT_NOTE_MAX,
        "payment_link_max": payment_link.PAYMENT_LINK_MAX,
        "prepay_timings": list(payment_link.PREPAY_TIMINGS),
        # Price lists, in agorot (pricing.py; the site shows them in shekels).
        "price_lists": {str(v): asdict(pl) for v, pl in pricing.PRICE_LISTS.items()},
        "billing_phase": pricing.BILLING_PHASE,
        # The price page shows the end of the launch between these two days.
        "launch_last_day": launch_over and str(launch_over - timedelta(days=1)),
        "launch_end_published_on": launch_end_shown and str(launch_end_shown),
        # The approved sentences about charging appear with these switches:
        # business terms §4, the price page, /privacy, the no-show texts (MEH-3180).
        "billing_notices_open": pricing.BILLING_NOTICES_OPEN,
        "unmarked_orders_count": pricing.UNMARKED_ORDERS_COUNT,
        # Sent back with the consent to emailed receipts, so the server knows
        # which wording was on the screen (MEH-3180).
        "receipt_consent_version": pricing.RECEIPT_CONSENT_VERSION,
        "buyer_reports_open": pricing.BUYER_REPORTS_OPEN,
        # Business terms §4 «unpaid»: days to settle after the reminder (MEH-4467).
        "unpaid_settle_days": constants.UNPAID_SETTLE_DAYS,
        # Delivery 422s the dashboard resolves to its own copy: code → the
        # server's Hebrew sentence (he.json carries it word for word).
        "delivery_errors": {
            d["code"]: d["message"]
            for d in (
                delivery_validation.EXCLUDED_REQUIRES_NATIONWIDE_DETAIL,
                delivery_validation.NATIONWIDE_REQUIRES_DELIVERY_DETAIL,
                delivery_validation.LOCATION_MODE_DETAIL,
                delivery_validation.MARKET_STAND_REQUIRED_DETAIL,  # MEH-4423
            )
        },
        # The wording of the cart-reminder opt-in this build shows (MEH-4467):
        # the page sends the key back, the server records only a current one.
        "cart_reminder_consent_versions": saved_carts.CART_REMINDER_CONSENT_VERSIONS,
        # Contact-form topics, in picker order.
        "contact_topics": list(site.CONTACT_TOPIC_LABELS),
        # The submit gate: what a business / an organizer still needs.
        "submission_requirements": list(submission_gate.SUBMISSION_REQUIREMENTS),
        "organizer_submission_requirements": list(
            submission_gate.ORGANIZER_SUBMISSION_REQUIREMENTS
        ),
        "default_producer_descriptions": sorted(
            submission_gate.DEFAULT_PRODUCER_DESCRIPTIONS, reverse=True
        ),
        # Password policy: the floor and the failure codes the server answers.
        "password_min_length": password_policy.MIN_LENGTH,
        "password_failure_codes": list(get_args(password_policy.PolicyFailure)),
        # Orders.
        "order_max_qty_per_item": product_orders.PRODUCT_ORDER_MAX_QTY_PER_ITEM,
        "order_max_lines": product_orders.PRODUCT_ORDER_MAX_LINES,
        # MEH-4518: a line the owner adds that is not on her menu.
        "order_free_name_max": product_order_owner_add.FREE_NAME_MAX,
        "order_free_price_max_agorot": product_order_owner_add.MAX_MIN_ORDER_AGOROT,
        # MEH-4389: the custom request form's guests and day bounds.
        "custom_request_default_lead_days": product_orders.CUSTOM_REQUEST_DEFAULT_LEAD_DAYS,
        "order_horizon_default_days": product_orders.PRODUCT_ORDER_HORIZON_MIN_DAYS,
        "custom_request_max_guests": product_orders.CUSTOM_REQUEST_MAX_GUESTS,
        "custom_request_max_days_ahead": product_order_custom.CUSTOM_MAX_DAYS_AHEAD,
        "order_line_note_max": product_orders.LINE_NOTE_MAX,
        "order_owner_note_max": product_order_notes.OWNER_NOTE_MAX,
        "order_note_max": product_order_buy.ORDER_NOTE_MAX,
        # The letters a name on an order must have (count_letters).
        "order_name_min_letters": product_order_buy._MIN_NAME_LETTERS,
        # MEH-4876: an order sent as a gift.
        "order_gift_name_max": product_order_gift.GIFT_NAME_MAX,
        "order_gift_message_max": product_order_gift.GIFT_MESSAGE_MAX,
        "order_max_cutoff_hours": product_orders.PRODUCT_ORDER_MAX_CUTOFF_HOURS,
        "order_max_lead_hours": product_orders.PRODUCT_ORDER_MAX_LEAD_HOURS,
        "order_payable_statuses": list(product_order_paid.PAYABLE_STATUSES),
        "order_payment_methods": list(
            product_order_payments.PAYMENT_METHODS
        ),  # MEH-3962
        "order_remind_business_after_hours": product_order_outbox.REMIND_BUSINESS_AFTER_HOURS,
        "order_answer_hours": product_order_outbox.ANSWER_HOURS,
        # MEH-4574: a custom request («הזמנה אישית») has its own, longer window.
        "order_custom_answer_hours": int(
            product_order_custom.CUSTOM_ANSWER_WINDOW.total_seconds() // 3600
        ),
        # MEH-4320: numbers the orders guide quotes to businesses.
        "order_day_before_min_notice_hours": int(
            product_order_outbox.DAY_BEFORE_MIN_NOTICE.total_seconds() // 3600
        ),
        "order_no_show_limit": product_order_no_show.NO_SHOW_LIMIT,
        "order_slot_gone_detail": product_order_create.SLOT_GONE_DETAIL["message"],
        "order_repeat_lead_days_max": product_order_repeat.REPEAT_LEAD_DAYS_MAX,
        "order_no_show_window_days": product_order_no_show.NO_SHOW_WINDOW.days,
        "rescue_max_qty_per_offer": rescue.RESCUE_MAX_QTY_PER_OFFER,
        # Per-business caps.
        "max_staff": limits.MAX_STAFF,
        # Numbers the site's texts promise (MEH-4780): TextFactsMatchCode.test.js
        # fails when one of these moves and a sentence still says the old one.
        "no_show_block_at": rescue_no_show.NO_SHOW_BLOCK_AT,
        "no_show_window_days": rescue_no_show.NO_SHOW_WINDOW_DAYS,
        "review_link_days": auth.REVIEW_INVITE_TTL_DAYS,
        "claim_link_days": auth.PRODUCER_CLAIM_TTL_DAYS,
        "draft_preview_link_days": draft_preview.DRAFT_PREVIEW_TTL_DAYS,
        "new_rescue_alert_every_days": alerts._TYPE_CAP_WINDOWS["new_rescue"].days,
        "max_products": limits.MAX_PRODUCTS,
        "max_variants_per_product": limits.MAX_VARIANTS_PER_PRODUCT,
        # MEH-4572: a business's add-on groups.
        "max_option_groups_per_business": limits.MAX_OPTION_GROUPS_PER_BUSINESS,
        "max_option_groups_per_product": product_options.MAX_OPTION_GROUPS,
        "max_options_per_group": product_options.MAX_OPTIONS_PER_GROUP,
        "max_option_group_select": product_options.MAX_GROUP_SELECT,
        "max_per_option": product_options.MAX_PER_OPTION,
        "option_name_max": product_options.OPTION_NAME_MAX,
        "option_price_max_agorot": product_options.OPTION_PRICE_MAX_AGOROT,
        "max_delivery_zones": limits.MAX_DELIVERY_ZONES,
        "max_testimonial_images": limits.MAX_TESTIMONIAL_IMAGES,  # MEH-4271
        # Form fields.
        "max_delivery_money": schemas.MAX_DELIVERY_MONEY,
        "max_producer_categories": schemas.MAX_PRODUCER_CATEGORIES,
        "delivery_min_business_days": delivery_time.MIN_BUSINESS_DAYS,
        "delivery_max_business_days": delivery_time.MAX_BUSINESS_DAYS,
        "delivery_days": list(schemas.DELIVERY_DAYS),
        "pickup_note_max": catalog.PICKUP_NOTE_MAX,
        "max_partner_stores": partner_stores.MAX_PARTNER_STORES,  # MEH-4272
        "location_ways": list(partner_stores.LOCATION_WAYS),  # MEH-4467
        "max_partner_store_name": partner_stores.MAX_PARTNER_STORE_NAME,  # MEH-4467
        "min_partner_store_name": partner_stores.MIN_PARTNER_STORE_NAME,
        "max_market_stands": market_stands.MAX_MARKET_STANDS,  # MEH-4423
        "max_pasted_cities": cities_match.MAX_PASTED_CITIES,
        "max_city_name": cities_match.MAX_CITY_NAME,
        "zone_name_max": catalog.ZONE_NAME_MAX,
        "max_order_ranges_per_day": schemas.MAX_ORDER_RANGES_PER_DAY,
        "max_special_dates": schemas.MAX_SPECIAL_DATES,
        "special_note_max": schemas.SPECIAL_NOTE_MAX_LENGTH,
        "extra_hours_kinds": list(schemas.EXTRA_HOURS_KINDS),  # MEH-4563
        "recipe_max_servings": recipes_outreach.RECIPE_MAX_SERVINGS,
        "recipe_ingredients_max": recipes_outreach.RECIPE_INGREDIENTS_MAX,
        "recipe_instructions_max": recipes_outreach.RECIPE_INSTRUCTIONS_MAX,
        "experience_description_max": experiences.EXPERIENCE_DESCRIPTION_MAX,
        "experience_requirements_max": experiences.EXPERIENCE_REQUIREMENTS_MAX,
        # The forms with a robot check (MEH-4467): the name a form asks for a
        # token under is the one the server expects.
        "human_check_forms": list(typing.get_args(human_check.Form)),
        "claim_code_length": share_links.CODE_LENGTH,
        "latin_slug_max": LATIN_SLUG_MAX,
        "google_min_reviews": google_rating.MIN_REVIEWS,
        # MEH-4443: the maxLength the server enforces on each request field
        # the forms cap, {"<Schema>": {"<field>": n}}, read from the schema's
        # JSON schema (FIELD_MAX_SPEC below). A form reads
        # SHARED.field_max.<Schema>.<field>, never a number of its own.
        "field_max": _field_max(),
        # INSTAGRAM_MAX_LENGTH is a validator, not a Field limit, so the
        # JSON schema does not show it.
        "instagram_max": schemas.INSTAGRAM_MAX_LENGTH,
        # Digits in the one-time code SMS/email (order phone check).
        "one_time_code_digits": one_time_secret.CODE_DIGITS,
        "phone_code_minutes": int(
            one_time_secret.PHONE_CODE_TTL.total_seconds() // 60
        ),
        # The most GET /producers returns at once; the owner's chat the server reads.
        "producers_page_max": limits.PRODUCERS_PAGE_MAX,
        "owner_chat_max_messages": owner_chat.OWNER_CHAT_MAX_MESSAGES,
        "product_name_max": _column_length("products", "name"),
        # MEH-4443: caps a validator enforces, so no JSON schema shows them.
        "address_max": _column_length("producers", "address"),
        "person_name_max": schemas.PERSON_NAME_MAX,
        "description_max": schemas.DESCRIPTION_MAX,
        "custom_question_max": schemas.CUSTOM_QUESTION_MAX_LEN,
        "pickup_code_digits": constants.PICKUP_CODE_DIGITS,
        "google_search_query_max": google_rating.SEARCH_QUERY_MAX,
        # The product-group name check (ProductGroupIn._clean_name), which the
        # group forms save through; its Field cap (200) is looser.
        "product_group_name_max": product_organize.MAX_GROUP_NAME,
        # Limits the site kept as copies of its own beside a "the server's" note:
        # one of them had already drifted (a saved delivery address, 500 here
        # and 300 on the server).
        "order_low_stock_at": product_daily_stock.LOW_STOCK_AT,
        "order_daily_limit_max": product_daily_stock.LIMIT_MAX,
        "order_free_name_min": product_order_owner_add.FREE_NAME_MIN,
        "order_search_min": product_order_search.SEARCH_MIN,
        "order_search_max": product_order_search.SEARCH_MAX,
        "order_list_page_max": product_order_business.MAX_PAGE,
        "weigh_step_grams": product_order_copy.GRAMS_PER_STEP,
        "shipping_transit_days_max": product_orders.SHIPPING_TRANSIT_DAYS_MAX,
        "business_id_digits": order_settings.BUSINESS_ID_DIGITS,
        "business_id_short": order_settings._BUSINESS_ID_SHORT,
        "rescue_skip_days_ahead": rescue_schedule.SKIP_DAYS_AHEAD,
        "rescue_holiday_first_day": rescue_schedule.HOLIDAY_FIRST_DAY,
        "rescue_holiday_days_ahead": rescue_schedule.HOLIDAY_DAYS_AHEAD,
        "experience_sessions_max": experience_sessions.SESSION_MAX,
        "course_meetings_min": course_meetings.MEETINGS_MIN,
        "course_meetings_max": course_meetings.MEETINGS_MAX,
        "max_event_repeat_weeks": limits.MAX_EVENT_REPEAT_WEEKS,
        "group_buy_price_tiers_max": group_buys_requests.PRICE_TIERS_MAX,
        "page_text_min": page_fill.TEXT_MIN,
        "menu_files_per_read": menu_import.MAX_FILES,
        "menu_rows_max": menu_reader.MAX_ROWS,
        "register_name_check_min": producer_name_check.MIN_NAME_LEN,
        "max_producer_resubmissions": constants.MAX_PRODUCER_RESUBMISSIONS,
        "min_established_year": producer_schema.MIN_ESTABLISHED_YEAR,
        "top_categories_shown": top_categories.TOP_CATEGORY_COUNT,
        "phone_min_national_digits": phone._MIN_NATIONAL_LEN,
        "search_stem_min_letters": hebrew_search._MIN_LEN,
        "search_max_variants": hebrew_search.MAX_VARIANTS,
        "product_price_min": int(limits.PRODUCT_PRICE_MIN),
        "product_price_max": int(limits.PRODUCT_PRICE_MAX),
        # {"<Schema>": {"<field>": {"min": n, "max": n}}}: the bounds of a request
        # field (FIELD_RANGE_SPEC below), as SHARED.field_range.<Schema>.<field>.
        "field_range": _field_range(),
    }
    body = dict(sorted(values.items()))
    return {
        "_comment": "GENERATED by scripts/shared_constants.py from the backend modules "
        "that own each value. Do not edit: change the backend, then run the script.",
        "_sha256": _digest(body),
        **body,
    }


# The request fields whose limit a form reads (MEH-4443): schema module ->
# class -> fields. Each field must carry a maxLength in the class's JSON schema
# (a limit kept in a validator does not show there; _schema_max_length stops
# the build on such a field instead of writing a guess).
FIELD_MAX_SPEC: dict[str, dict[str, tuple[str, ...]]] = {
    "app.schemas.billing": {
        "AdminBillingAnswerIn": ("answer",),
        "AdminBillingLowerIn": ("reason",),
        "AdminPaymentIn": ("reference",),
        "BillingReportIn": ("reason",),
        "BillingReceiptDetailsIn": ("payer_name", "email"),
    },
    "app.schemas.producer": {
        "ProducerUpdate": (
            "website",
            "whatsapp_group",
            "facebook",
            "tiktok",
            "external_order_form",
            "reservation_url",
            "contact_email",
            "producer_license_number",
            "secondary_phone_label",
            "price_range",
            "recommended_note",
            "admin_notes",
        ),
        "ProducerAdminCreate": (
            "name",
            "producer_license_number",
            "secondary_phone_label",
        ),
    },
    "app.schemas.product_order_buy": {
        "OrderCreateIn": ("delivery_city", "delivery_address"),
    },
    "app.schemas.producer_video": {"VideoRejectIn": ("reason",)},
    "app.schemas.social_posts": {"SocialPostOutcomeIn": ("error",)},
    "app.schemas.admin_passkey": {"RegisterVerify": ("name",)},
    "app.schemas.admin_review": {
        "AdminChecklistItemIn": ("label", "hint"),
        "ProducerRejectIn": ("reason",),
        "KashrutRejectIn": ("notes",),
        "KashrutRevokeIn": ("notes",),
    },
    "app.schemas.market_stands": {"MarketStandIn": ("label", "opening_hours")},
    "app.schemas.registration": {
        "ProducerRegister": ("producer_name", "referral_source_other", "website"),
        "DraftConsentPublishIn": ("consent_note",),
    },
    "app.schemas.group_buys_requests": {
        "ProducerNameChangeRequestCreate": ("requested_name", "reason"),
        "ProducerNameChangeRequestUpdate": ("reason_for_business",),
        "GroupBuyCreate": (
            "title",
            "description",
            "product_name",
            "unit",
            "pickup_note",
            "delivery_note",
        ),
        "CategoryRequestCreate": ("requested_name", "examples"),
    },
    "app.schemas.recipes_outreach": {
        "BusinessSuggestionCreate": (
            "name",
            "website",
            "reason",
            "suggester_name",
            "extra_links",
        ),
        "ProducerRecipeBase": ("title",),
        "OutreachLeadCreate": ("name", "city", "category", "website", "notes"),
    },
    "app.schemas.events": {"EventCreate": ("title",)},
    "app.schemas.experiences": {
        "ExperienceCreate": ("title", "recurring_schedule"),
        "ExperienceModerationAction": ("feedback",),
        "RegistrationCreate": ("name", "email"),
    },
    "app.schemas.page_fill": {"PageFillIn": ("text",)},
    "app.schemas.site": {
        "BioGenerateIn": ("sells", "area", "special"),
        "ContactIn": ("name", "email", "message"),
    },
    "app.schemas.form_fill": {"PricingFillIn": ("text",)},
    "app.schemas.community": {
        "ReviewReportCreate": ("details", "reporter_email"),
        "ProducerInfoReportCreate": ("message", "reporter_email"),
        "ReportCreate": ("reason",),
        "BusinessReportCreate": ("reason", "reporter_email"),
    },
    "app.schemas.reviews": {
        "ReviewReplyUpdate": ("reply",),
        "ReviewCreateNested": ("body",),
    },
    "app.schemas.product_variants": {"ProductVariantIn": ("name",)},
    "app.schemas.product_orders": {"ProducerOrderSettingsIn": ("business_id_number",)},
    "app.schemas.order_destinations": {"OrderDestinationCreate": ("label",)},
    "app.schemas.rescue": {
        "RescueOfferCreate": ("item_name", "item_description"),
        "RescueReviewCreate": ("comment",),
    },
    "app.schemas.product_describe": {"ProductDescribeIn": ("group",)},
    "app.schemas.catalog": {
        "ProductCreate": (
            "packaging_supervisor",
            "storage_info",
            "gluten_detail",
            "nuts_detail",
        ),
        "ProducerLocationCreate": ("label",),
    },
    "app.schemas.admin_on_behalf": {"AdminOrdersOnBehalfIn": ("business_id_number",)},
}


# The request fields whose bounds a form reads: a number's ge / le, a text's
# min_length / max_length.
FIELD_RANGE_SPEC: dict[str, dict[str, tuple[str, ...]]] = {
    "app.schemas.catalog": {"ProductCreate": ("cost_materials_agorot",)},
    "app.schemas.experiences": {"ExperienceCreate": ("duration_minutes",)},
    "app.schemas.form_fill": {"PricingFillIn": ("text",)},
    "app.schemas.group_buys_requests": {
        "GroupBuySettingsUpdate": (
            "max_participants",
            "outside_participants",
            "outside_units",
        ),
    },
    "app.schemas.product_order_buy": {"BuyerRefIn": ("token",)},
    "app.schemas.product_sale": {
        "MultiBuyIn": ("qty", "price_agorot"),
        "QtyDiscountIn": ("steps",),
        "QtyDiscountStep": ("min_qty", "percent"),
    },
    "app.schemas.recipes_outreach": {
        "ProducerRecipeBase": ("prep_time_min", "cook_time_min", "servings"),
    },
}


def _field_range() -> dict[str, dict[str, dict[str, int]]]:
    import importlib

    out: dict[str, dict[str, dict[str, int]]] = {}
    for module, classes in FIELD_RANGE_SPEC.items():
        mod = importlib.import_module(module)
        for cls_name, fields in classes.items():
            model = getattr(mod, cls_name)
            out[cls_name] = {f: _schema_range(model, f) for f in fields}
    return dict(sorted(out.items()))


def _schema_range(model: type, field: str) -> dict[str, int]:
    """The bounds the server enforces on one field, from its JSON schema."""
    prop = model.model_json_schema(mode="validation")["properties"][field]  # type: ignore[attr-defined]
    found: dict[str, int] = {}
    for part in (prop, *prop.get("anyOf", [])):
        for end, names in (
            ("min", ("minimum", "minLength", "minItems")),
            ("max", ("maximum", "maxLength", "maxItems")),
        ):
            for name in names:
                if name in part:
                    found[end] = int(part[name])
    if not found:
        raise SystemExit(f"shared_constants: {model.__name__}.{field} has no bounds")
    return dict(sorted(found.items()))


def _field_max() -> dict[str, dict[str, int]]:
    import importlib

    out: dict[str, dict[str, int]] = {}
    for module, classes in FIELD_MAX_SPEC.items():
        mod = importlib.import_module(module)
        for cls_name, fields in classes.items():
            model = getattr(mod, cls_name)
            out[cls_name] = {f: _schema_max_length(model, f) for f in fields}
    return dict(sorted(out.items()))


def _schema_max_length(model: type, field: str) -> int:
    """The maxLength the server enforces on one field, from its JSON schema."""
    prop = model.model_json_schema(mode="validation")["properties"][field]  # type: ignore[attr-defined]
    for part in (prop, *prop.get("anyOf", [])):
        if "maxLength" in part:
            return int(part["maxLength"])
    raise SystemExit(f"shared_constants: {model.__name__}.{field} has no max length")


def _column_length(table: str, column: str) -> int:
    from app.models.models import Base

    length = Base.metadata.tables[table].c[column].type.length
    if not length:
        raise SystemExit(f"shared_constants: {table}.{column} has no length")
    return int(length)


def _digest(body: dict[str, object]) -> str:
    return hashlib.sha256(
        json.dumps(body, ensure_ascii=False, sort_keys=True).encode()
    ).hexdigest()


def verify_hash() -> int:
    """Stdlib only, no backend import: a hand edit of the JSON (a frontend-only
    PR, where pytest does not run) breaks the digest. Run by
    scripts/checks/server-constants-guard.sh on every PR."""
    data = json.loads(OUT.read_text(encoding="utf-8"))
    body = {k: v for k, v in data.items() if not k.startswith("_")}
    if data.get("_sha256") != _digest(body):
        print(
            f"{OUT.relative_to(ROOT)} was edited by hand — change the backend value and run: python scripts/shared_constants.py"
        )
        return 1
    print("server-constants: digest OK")
    return 0


def render() -> str:
    return json.dumps(build(), ensure_ascii=False, indent=2) + "\n"


def main(argv: list[str]) -> int:
    if "--verify-hash" in argv:
        return verify_hash()
    text = render()
    if "--check" in argv:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != text:
            print(
                f"{OUT.relative_to(ROOT)} is stale — run: python scripts/shared_constants.py"
            )
            return 1
        print("shared_constants: up to date")
        return 0
    OUT.write_text(text, encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
