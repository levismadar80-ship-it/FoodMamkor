"""
Module:   content_checks
Purpose:  One table of every place a business or a user can send free text or
          a file, and the check that runs on it before anyone else can see it.
          The guard test fails on a new route or a new free-text field that
          is not declared here, so a new input type cannot skip the readers the
          site already has (the kashrut certificate did, MEH-4238).
Touches:  nothing — pure data, read by tests/test_meh4242_content_checks.py.
Does NOT: run any check (services/approved_edit_moderation.py and the
          per-surface moderators do), or prove a declared check really runs —
          the declaration is a claim the rule-5a reviewer reads against the diff.
Related:  app/limits.py (the same "the whole app is accounted for" registry,
          MEH-3022) · services/approved_edit_moderation.py · docs/SECURITY.md.
History:  MEH-4242 (creation; the walk found pickup points, variants, product
          groups, the rescue bag's «בדרך כלל», zone names, payment / special-
          hours notes and the offer headline public with no check — closed in
          the same PR. Images stay a known gap: Sapir 03/12 «תמונות נדחה».)

HOW TO ADD A ROUTE. The test prints the route and its free-text fields. Add a
key "METHOD /path" with one or more `Declared` entries whose `fields` together
are exactly the route's fields. The check is one of CHECKS:
  ai_text      the AI text check runs before the text is public; `via` names it
  ai_read      the AI reads it to suggest something; nothing it reads is
               published without passing another declared check
  admin_review an admin reads it before it is public (or it only reaches her)
  private      only the sender, the business it is for, or the admin sees it;
               SEEN_AT below names the screen, so nothing is kept unseen
  not_content  not free text a person reads: an id, a code, a URL, a city
               from the list, an allergen code, a fixed set of values
  gap          public and unchecked — names its card; GAP_CEILING only goes down
"""

from __future__ import annotations

from dataclasses import dataclass

CHECKS = ("ai_text", "ai_read", "admin_review", "private", "not_content", "gap")

# Field names that are never content anywhere in the app: secrets, tokens,
# one-time codes, phone numbers, external ids and the opening values of an edit
# form. Dropped before the walk.
NOT_CONTENT_FIELDS = frozenset(
    {
        "token",
        "password",
        "current_password",
        "code",
        "id_token",
        "google_id_token",
        "credential",
        "ticket",
        "recovery_code",
        "claim_code",
        "review_token",
        "prefill_token",
        "push_subscription",
        "google_place_id",
        "phone",
        "secondary_phone",
        "business_id_number",
        "group_id",
        # MEH-3625: the values a form was opened with (schemas/seen.py SeenMixin):
        # only compared, excluded from every dump, never stored or shown.
        "seen",
    }
)

_APPROVED_EDIT = "app.services.approved_edit_moderation"
PRODUCER_CHECK = f"{_APPROVED_EDIT}.check_producer"
PRODUCT_CHECK = f"{_APPROVED_EDIT}.check_product"
ITEM_CHECK = f"{_APPROVED_EDIT}.check_item"
LIST_CHECK = f"{_APPROVED_EDIT}.check_list"
PUNCH_CHECK = "app.services.product_order_punch.save_card"
RECIPE_CHECK = "app.services.producer_recipe_moderation.validate_producer_recipe"
EXPERIENCE_CHECK = "app.services.experience_moderation.validate_experience"
REVIEW_CHECK = "app.routers.reviews._moderate_review_body"
REPLY_CHECK = "app.routers.reviews._reply_ai_status"
MENU_READER = "app.services.menu_reader.read_menu"


@dataclass(frozen=True)
class Declared:
    check: str
    fields: frozenset[str]
    why: str
    via: str = ""


def d(check: str, fields: str, why: str, via: str = "") -> Declared:
    return Declared(check, frozenset(fields.split()), why, via)


IMAGES_GAP = (
    "MEH-4242: no AI looks at an uploaded image yet — magic bytes only "
    "(routers/upload.py). Deferred by Sapir 03/12."
)
PERSON_NAME = (
    "a person's own name — known and accepted, not AI-checked: it prints "
    "publicly (reviews show the first name only)"
)
CITY_ETC = "a city from the list, a URL or a fixed value — not prose"
ORDER_NOTE = "an order note, seen only by the buyer and the business"
SUGGEST = "the AI writes a suggestion; the owner's save is checked separately"
PRODUCT_FIXED = "allergen codes (app/allergens.py) and the image URL"

# MEH-4242: the owner MCP consent page (MEH-2109) posts OAuth parameters only.
_OAUTH_PARAMS = "client_id code_challenge code_challenge_method redirect_uri resource response_type scope state"
_OAUTH_WHY = "OAuth parameters (RFC 6749): ids, a redirect URI and tokens, never shown to anyone as prose"

_PRODUCT_TEXT = (
    "description gluten_detail ingredients name nuts_detail price_range storage_info"
)

ROUTES: dict[str, tuple[Declared, ...]] = {
    # ── the business's own page ─────────────────────────────────────────
    "PUT /producers/me": (
        d(
            "ai_text",
            "description short_description owner_bio secondary_phone_label "
            "top_product_name price_range partner_stores custom_questions "
            "active_offer.headline delivery_zones.name payment_info "
            "special_hours",
            "public text of an approved business; pending ones are read by the "
            "admin at approval",
            PRODUCER_CHECK,
        ),
        d(
            "not_content",
            "active_offer.offer_type active_offer.threshold_unit availability_state "
            "city delivery_area_cities delivery_areas.city "
            "delivery_areas.delivery_day delivery_areas.delivery_days "
            "delivery_cities delivery_excluded_cities delivery_zones.cities "
            "delivery_zones.delivery_days delivery_zones.order_cutoff_day "
            "delivery_zones.order_cutoff_time delivery_zones.previous_name "
            "primary_contact_method vegan_scope vegetarian_scope "
            "gluten_free_facility lactose_free_facility order_window extra_hours images "
            "logo_url owner_photo_url website instagram facebook tiktok whatsapp_group "
            "external_order_form reservation_url producer_license_number contact_name",
            "fixed values, cities, times, URLs (a swapped link pings the admin: "
            "SENSITIVE_FIELDS) and the owner's own name (prints on her page — known "
            "and accepted, not AI-checked, like PERSON_NAME); image files are "
            "declared at the upload routes",
        ),
        d(
            "admin_review",
            "name slug status admin_notes kosher opening_hours address recommended_note",
            "not in the owner's writable set (_PRODUCER_WRITABLE_FIELDS): the "
            "admin's own fields, or changed through their own reviewed route",
        ),
    ),
    "POST /auth/register/producer": (
        d(
            "admin_review",
            "producer_name description short_description address instagram "
            "website external_order_form import_source_url referral_source "
            "referral_source_other producer_license_number market_stands.label market_stands.opening_hours "
            "partner_stores",
            "a new business is pending until the admin approves it (LOCK)",
        ),
        d(
            "not_content",
            "name city delivery_areas.city delivery_areas.delivery_day "
            "delivery_areas.delivery_days delivery_cities primary_contact_method "
            "market_stands.city",
            f"{PERSON_NAME}; {CITY_ETC}",
        ),
    ),
    "POST /producers/me/billing/receipt-details": (  # MEH-3180
        d("not_content", "consent_version", "the id of the wording that was ticked"),
    ),
    "POST /producers/me/name-change-requests": (
        d(
            "ai_text",
            "requested_name",
            "a new business name goes live at once only when the AI approves it; "
            "any other answer, a failed check, a checked document or a name "
            "another business has waits for the admin (Sapir 30/12/2026)",
            "app.services.approved_edit_moderation.name_reads_as_same_business",
        ),
        d("private", "reason", "read by the admin only"),
    ),
    "POST /auth/me/delete": (
        d("private", "reason", "MEH-4467: why she left, for the admin only, no name"),
    ),
    "POST /producers/me/answer": (
        d(
            "private",
            "text",
            "MEH-4467: her answer to one question, for the admin only",
        ),
    ),
    "POST /producers/me/availability-state": (
        d("not_content", "state", "one of the fixed availability states"),
    ),
    "POST /producers/me/kashrut-request": (
        d(
            "admin_review",
            "badge_code cert_url supervisor_name",
            "the badge shows only after the admin approves the certificate "
            "(the AI read of the certificate is MEH-4238)",
        ),
    ),
    "POST /producers/me/locations": (
        d(
            "ai_text",
            "label address opening_hours pickup_note",
            "printed on the map and the business page",
            ITEM_CHECK,
        ),
        d(
            "not_content",
            "city order_cutoff_day order_cutoff_time pickup_days place_features",
            CITY_ETC,
        ),
    ),
    "PUT /producers/me/locations/{location_id}": (
        d(
            "ai_text",
            "label address opening_hours pickup_note",
            "printed on the map and the business page",
            ITEM_CHECK,
        ),
        d(
            "not_content",
            "city order_cutoff_day order_cutoff_time pickup_days place_features",
            CITY_ETC,
        ),
    ),
    # ── products ───────────────────────────────────────────────────────
    "POST /producers/me/products": (
        d("ai_text", _PRODUCT_TEXT, "a product's public text", PRODUCT_CHECK),
        d("not_content", "allergens may_contain image_url", PRODUCT_FIXED),
        d(
            "admin_review",
            "packaging_stamp_url packaging_supervisor",
            "the kashrut stamp on the package (MEH-4254): public only once the "
            "admin approved it; the supervisor text refuses the word «כשר»",
        ),
    ),
    "PUT /producers/me/products/{product_id}": (
        d("ai_text", _PRODUCT_TEXT, "a product's public text", PRODUCT_CHECK),
        d("not_content", "allergens may_contain image_url", PRODUCT_FIXED),
        d(
            "admin_review",
            "packaging_stamp_url packaging_supervisor",
            "the kashrut stamp on the package (MEH-4254): public only once the "
            "admin approved it; the supervisor text refuses the word «כשר»",
        ),
    ),
    "POST /producers/me/menu-import/publish": (
        d(
            "ai_text",
            " ".join(f"products.{f}" for f in _PRODUCT_TEXT.split()),
            "one AI call for the whole menu before the publish",
            PRODUCT_CHECK,
        ),
        d(
            "ai_text",
            "products.section",
            "a menu heading becomes a public product-group chip",
            LIST_CHECK,
        ),
        # MEH-4554: a size name is public (the size picker); it joins the
        # product names in the same one-call batch check.
        d(
            "ai_text",
            "products.variants.name",
            "size names ride in the product-name text of the batch check",
            PRODUCT_CHECK,
        ),
        d(
            "not_content",
            "products.allergens products.may_contain products.image_url",
            PRODUCT_FIXED,
        ),
        d(
            "admin_review",
            "products.packaging_stamp_url products.packaging_supervisor",
            "the kashrut stamp on the package (MEH-4254): public only once the "
            "admin approved it; the supervisor text refuses the word «כשר»",
        ),
    ),
    "POST /producers/me/menu-import/read": (
        d(
            "ai_read",
            "<file>",
            "the AI reads a menu photo into rows the owner then publishes "
            "through menu-import/publish",
            MENU_READER,
        ),
    ),
    "POST /register/producer/import/read": (
        d(
            "ai_read",
            "<file>",
            "the AI reads a menu photo into rows the owner looks over; nothing "
            "is saved, and she publishes them from the dashboard",
            MENU_READER,
        ),
    ),
    "POST /register/producer/import/scan": (
        d("not_content", "url", f"the owner's own website, only read; {CITY_ETC}"),
    ),
    # ── catalog sync (ADR-044) ──────────────────────────────────────────
    "POST /producers/me/catalog-connections/sheet": (
        d("not_content", "url", CITY_ETC),  # its rows: the csv route below
    ),
    "POST /producers/me/catalog-connections/csv": (
        d(
            "ai_text",
            "<file>",
            "rows become draft products; on an approved page the AI reads each "
            "name and description and only what it approved goes live, the rest "
            "waits for an admin; on a live product only price and stock change, "
            "and a rename is skipped (services/catalog_ingest.py)",
            "app.services.catalog_ingest.publish_approved_drafts",
        ),
    ),
    "PUT /products/{product_id}/variants": (
        d("ai_text", "variants.name", "a size or flavour name, public", LIST_CHECK),
    ),
    "POST /producers/me/option-groups": (  # MEH-4572
        d("ai_text", "name", "an add-on group name, public", LIST_CHECK),
        d("ai_text", "options.name", "an add-on or removal name, public", LIST_CHECK),
        d(
            "not_content",
            "options.size_prices",
            "prices keyed by the dish's own size names",
        ),
    ),
    "PUT /producers/me/option-groups/{group_id}": (  # MEH-4572
        d("ai_text", "name", "an add-on group name, public", LIST_CHECK),
        d("ai_text", "options.name", "an add-on or removal name, public", LIST_CHECK),
        d(
            "not_content",
            "options.size_prices",
            "prices keyed by the dish's own size names",
        ),
    ),
    "PUT /producers/me/punch-card": (
        d(
            "ai_text",
            "reward",
            "the gift of the customers' card, public on the business page",
            PUNCH_CHECK,
        ),
    ),
    "PUT /producers/me/product-groups": (
        d("ai_text", "groups.name", "a public chip on the business page", LIST_CHECK),
        d("not_content", "groups.id", "the id of an existing group"),
        # MEH-4572 chunk D: serving hours, HH:MM or a 422 (GroupHoursIn).
        d(
            "not_content",
            "groups.hours.start groups.hours.end",
            "HH:MM times, anything else is a 422",
        ),
    ),
    "PUT /producers/me/rescue/typical-items": (
        d("ai_text", "items", "«בדרך כלל: …» on the public bag page", LIST_CHECK),
        d("not_content", "allergens", PRODUCT_FIXED),
    ),
    # Refs MEH-4069: the buyer's own cart, kept for the reminder email.
    "PUT /users/me/saved-carts/{producer_id}": (
        d(
            "not_content",
            "picks",
            "product line keys and counts; the email names only the business's own products",
        ),
    ),
    "PUT /producers/me/dismissed-hints": (
        d(
            "not_content",
            "key",
            "one key from a closed list (is_allowed_hint), anything else is a 422; never shown",
        ),
    ),
    # MEH-4424: one more place her orders go. Seen only by the business, the
    # person on it (who confirms it first) and the admin.
    "POST /producers/me/order-destinations": (
        d(
            "not_content",
            "address",
            "a phone number or an email address, normalized or refused (canonical_address)",
        ),
        d(
            "private",
            "label",
            "the business's own name for a destination, never public",
        ),
    ),
    "PUT /producers/me/order-windows": (
        d(
            "not_content",
            "windows.zone_name",
            "points at a zone named on PUT /producers/me, where the name is checked",
        ),
    ),
    # ── AI helpers: the owner asks, the AI suggests, her save is checked ─
    "POST /producers/me/bio/generate": (
        d(
            "ai_read",
            "area instagram sells special",
            SUGGEST,
            f"{_APPROVED_EDIT}.check_producer",
        ),
    ),
    "POST /producers/me/product-description/suggest": (
        d("ai_read", "description group name price_unit", SUGGEST, PRODUCT_CHECK),
    ),
    "POST /producers/me/writing-help": (
        d("ai_read", "question text", SUGGEST, f"{_APPROVED_EDIT}.check_or_reject"),
    ),
    "POST /producers/me/page-fill/read": (
        d("ai_read", "text", SUGGEST, PRODUCER_CHECK),
    ),
    "POST /producers/me/ai-fill/{form}": (d("ai_read", "text", SUGGEST, ITEM_CHECK),),
    # MEH-4242 (train 1.5.35): photo readers that landed after the declarations.
    "POST /producers/me/ai-fill-image": (d("ai_read", "<file>", SUGGEST, ITEM_CHECK),),
    "POST /chat/owner/product-photo": (d("ai_read", "<file>", SUGGEST, PRODUCT_CHECK),),
    "PUT /producers/me/video": (
        d(
            "not_content",
            "url",
            "a link to one video on YouTube, Instagram or Facebook only; it "
            "shows at once and the admin gets a line to remove it (Sapir "
            "30/12/2026)",
        ),
    ),
    "POST /chat/owner": (
        d(
            "private",
            "messages.content section",
            "the owner's conversation with her assistant",
        ),
    ),
    # MEH-2109: her press under a change the assistant prepared. `tool` is a
    # tool name from a fixed list and `confirm_token` a signed token. The text
    # in `arguments` is saved only through the dashboard's own saves
    # (mcp_owner_page_writes and its siblings), which run the same AI review as
    # PUT /producers/me and the product routes.
    "POST /chat/owner/confirm": (
        d(
            "not_content",
            "arguments confirm_token tool",
            "a tool name from a fixed list and a signed token; the text in arguments is checked by the dashboard save it runs (same AI review as PUT /producers/me)",
        ),
    ),
    "POST /chat": (
        d("private", "messages.content", "a visitor's conversation with the site chat"),
    ),
    # MEH-4124: the pricing calculator's text box; nothing is stored or shown
    # to anyone else, the reply goes back to the visitor who wrote it.
    "POST /pricing/ai-fill": (
        d(
            "private",
            "text",
            "a visitor's costs for her own calculator, not stored",
        ),
    ),
    "POST /pricing/ai-fill-image": (
        d(
            "private",
            "<file>",
            "a visitor's photo read to text for her calculator, not stored",
        ),
    ),
    # ── events, workshops, recipes, group buys ──────────────────────────
    "POST /events": (
        d(
            "ai_text",
            "title description location city",
            "an event's public text",
            ITEM_CHECK,
        ),
        d("not_content", "category image_url registration_url", CITY_ETC),
    ),
    "PUT /events/{event_id}": (
        d(
            "ai_text",
            "title description location city",
            "an event's public text",
            ITEM_CHECK,
        ),
        d("not_content", "category image_url registration_url", CITY_ETC),
    ),
    "POST /experiences/validate": (
        d(
            "ai_text",
            "title description category city location_type",
            "the AI verdict the form shows before submit",
            EXPERIENCE_CHECK,
        ),
    ),
    "POST /experiences": (
        d(
            "ai_text",
            "title description address requirements included recurring_schedule",
            "a workshop's public text",
            EXPERIENCE_CHECK,
        ),
        d("not_content", "category city image_url registration_url", CITY_ETC),
        d("not_content", "allergens", PRODUCT_FIXED),
    ),
    "PUT /experiences/{experience_id}": (
        d(
            "ai_text",
            "title description address requirements included recurring_schedule",
            "a workshop's public text",
            EXPERIENCE_CHECK,
        ),
        d("not_content", "category city image_url registration_url", CITY_ETC),
        d("not_content", "allergens", PRODUCT_FIXED),
    ),
    "POST /producers/me/recipes": (
        d(
            "ai_text",
            "title description ingredients instructions",
            "a recipe's public text",
            RECIPE_CHECK,
        ),
        d("not_content", "image_url", "the image URL"),
    ),
    "PATCH /producers/me/recipes/{recipe_id}": (
        d(
            "ai_text",
            "title description ingredients instructions",
            "a recipe's public text",
            RECIPE_CHECK,
        ),
        d("not_content", "image_url", "the image URL"),
    ),
    # MEH-4569: every business, approved or not (its posts go public at
    # approval); FLAGGED sends no follower alert.
    "POST /producers/me/posts": (
        d(
            "ai_text",
            "body",
            "an update on the business page",
            f"{_APPROVED_EDIT}.check_or_reject",
        ),
        d("not_content", "image_url", "the image URL"),
    ),
    # MEH-3506: every business, approved or not, like an update; an edit sends
    # both texts again.
    "POST /producers/me/faqs": (
        d(
            "ai_text",
            "question answer",
            "a question and answer on the business page and in the chat",
            f"{_APPROVED_EDIT}.check_or_reject",
        ),
    ),
    "PUT /producers/me/faqs/{faq_id}": (
        d(
            "ai_text",
            "question answer",
            "a question and answer on the business page and in the chat",
            f"{_APPROVED_EDIT}.check_or_reject",
        ),
    ),
    "POST /group-buys": (
        d(
            "ai_text",
            "title description product_name unit city fulfillment_note "
            "pickup_note delivery_note",
            "a group buy's public text",
            ITEM_CHECK,
        ),
        d("not_content", "allergens", PRODUCT_FIXED),
    ),
    "POST /group-buys/{group_buy_id}/commit": (
        d("private", "note", "a member's note, read by the business at pickup"),
    ),
    "PATCH /group-buys/{group_buy_id}/settings": (
        d("not_content", "allergens", PRODUCT_FIXED),
    ),
    # ── reviews and reports ──────────────────────────────────────────────
    "POST /producers/{producer_id}/reviews": (
        d("ai_text", "body", "a review, public", REVIEW_CHECK),
        d(
            "not_content",
            "photo_urls",
            "URLs of the author's own uploads, each AI-checked by "
            "POST /upload/review-photo (MEH-3034)",
        ),
    ),
    "PUT /reviews/{review_id}/reply": (
        d("ai_text", "reply", "the business's public reply", REPLY_CHECK),
    ),
    "POST /rescue/offers": (
        d(
            "ai_text",
            "item_name item_description",
            "a single item's name and text, public (MEH-4421)",
            ITEM_CHECK,
        ),
        d(
            "not_content",
            "item_image_url",
            "the item's image URL, the caller's own upload",
        ),
    ),
    "POST /rescue/orders/{order_id}/review": (
        d(
            "private",
            "comment contents_tags contents_text",
            "the business sees the ticks as sums and what was written of the "
            "contents, without a name; the words "
            "are public through the review writer, which checks them",
        ),
        d("gap", "photo_url", IMAGES_GAP),
    ),
    "POST /producers/{producer_id}/report": (
        d("admin_review", "reason", "a report reaches only the admin"),
    ),
    "POST /reports/{kind}/{item_id}": (
        d("admin_review", "reason", "a report reaches only the admin"),
    ),
    "POST /reports/producer-info": (
        d("admin_review", "message producer_slug", "a report reaches only the admin"),
    ),
    "POST /reports/review": (
        d("admin_review", "details producer_slug", "a report reaches only the admin"),
    ),
    "POST /contact": (
        d(
            "admin_review",
            "message name topic",
            "the contact form reaches only the admin",
        ),
    ),
    "POST /business-suggestions": (
        d(
            "admin_review",
            "city company extra_links facebook instagram name photo_urls reason suggester_name website",
            "a suggestion reaches only the admin",
        ),
    ),
    "POST /category-requests": (
        d(
            "admin_review",
            "examples requested_name",
            "a new category exists only after the admin adds it",
        ),
    ),
    # ── accounts ────────────────────────────────────────────────────────
    "POST /oauth/authorize/check": (d("not_content", _OAUTH_PARAMS, _OAUTH_WHY),),
    "POST /oauth/authorize/approve": (d("not_content", _OAUTH_PARAMS, _OAUTH_WHY),),
    "POST /oauth/authorize/deny": (d("not_content", _OAUTH_PARAMS, _OAUTH_WHY),),
    "POST /auth/register": (
        d("not_content", "name city", f"{PERSON_NAME}; {CITY_ETC}"),
    ),
    "POST /auth/apple": (d("not_content", "name", PERSON_NAME),),
    # The name of a device on its owner's own list: no one else is shown it.
    "POST /auth/owner-passkey/register/verify": (
        d("not_content", "name", "the name of a device, shown only to its owner"),
    ),
    "POST /auth/register/producer/oauth": (d("not_content", "name", PERSON_NAME),),
    "POST /producer-access-request": (
        d("admin_review", "name", "an access request reaches only the admin"),
    ),
    "POST /auth/logout-all-devices": (
        d(
            "not_content",
            "keep_endpoint",
            "this browser's push address, compared and never stored or shown",
        ),
    ),
    "PATCH /users/me": (d("not_content", "name city", f"{PERSON_NAME}; {CITY_ETC}"),),
    "POST /events/{event_id}/registrations": (
        d("private", "name note", "a sign-up, seen only by the organiser"),
    ),
    "POST /experiences/{experience_id}/registrations": (
        d("private", "name note", "a sign-up, seen only by the organiser"),
    ),
    # ── orders ──────────────────────────────────────────────────────────
    "POST /product-orders": (
        d(
            "private",
            "customer_name delivery_address delivery_city delivery_zone_name "
            "gift.message gift.recipient_name gift.recipient_phone "
            "items.note note",
            ORDER_NOTE,
        ),
        # MEH-4575: where the buyer came from; a value outside
        # PRODUCT_ORDER_CHANNELS is dropped to None, never stored.
        d("not_content", "channel", "one of a fixed set of values, else dropped"),
    ),
    # MEH-4390: a custom request. The text is seen only by the buyer and the
    # business, like an order note; the photo is her own upload (is_own_upload).
    "POST /product-orders/custom": (
        d(
            "private",
            "customer_name delivery_address delivery_city text",
            ORDER_NOTE,
        ),
        d(
            "not_content",
            "image_url",
            "the buyer's own upload, private to the business",
        ),
    ),
    "POST /product-orders/quote": (
        d("private", "delivery_city items.note", ORDER_NOTE),
    ),
    "POST /producers/me/product-orders/manual": (
        d(
            "private",
            "customer_name delivery_address delivery_city delivery_zone_name "
            "free_items.name gift.message gift.recipient_name "
            "gift.recipient_phone items.note note",
            ORDER_NOTE,
        ),
        # MEH-4575: inherited from the buyer's body; an owner-added order
        # stores no channel (product_order_create passes None).
        d(
            "not_content",
            "channel",
            "ignored on an owner-added order; a fixed set of values",
        ),
    ),
    "POST /producers/me/product-orders/manual/quote": (
        d("private", "delivery_city free_items.name items.note", ORDER_NOTE),
    ),
    "PUT /producers/me/product-orders/{order_id}/lines": (
        d("private", "free_items.name items.note", ORDER_NOTE),
    ),
    # MEH-4882: a practice order is read back to its own sender and never kept.
    "POST /producers/me/product-orders/practice": (
        d(
            "private",
            "order.customer_name order.delivery_address order.delivery_city "
            "order.delivery_zone_name order.gift.message "
            "order.gift.recipient_name order.gift.recipient_phone "
            "order.items.note order.note steps.note",
            ORDER_NOTE,
        ),
        d(
            "not_content",
            "order.channel",
            "a fixed set of values, and the order is never kept",
        ),
    ),
    "POST /producers/me/product-orders/practice/quote": (
        d("private", "delivery_city items.note", ORDER_NOTE),
    ),
    "POST /producers/me/product-orders/{order_id}/cancel": (
        d("private", "note", ORDER_NOTE),
    ),
    "POST /producers/me/product-orders/{order_id}/decline": (
        d("private", "note", ORDER_NOTE),
    ),
    "POST /producers/me/product-orders/{order_id}/propose-change": (
        d("private", "note", ORDER_NOTE),
    ),
    "POST /producers/me/product-orders/{order_id}/ready": (
        d("private", "note", ORDER_NOTE),
    ),
    "POST /producers/me/orders/handover-link": (
        d(
            "private",
            "place",
            "names which of the business's own day lists the link opens",
        ),
    ),
    "PUT /producers/me/product-orders/customers/note": (
        d("private", "note", "the business's own note on a customer"),
    ),
    "PUT /producers/me/product-orders/{order_id}/owner-note": (
        d("private", "note", "the business's own note on an order"),
    ),
    # ── telemetry and lookups ────────────────────────────────────────────
    "POST /cities/match": (
        d("not_content", "names", "city names matched to the list"),
    ),
    "POST /producers/{producer_id}/view": (
        d("not_content", "referrer", "a page-view analytics value"),
        d(
            "private",
            "search_term",
            "MEH-4613: normalized query is stored only as a business-level aggregate",
        ),
    ),
    "POST /producers/{producer_id}/item-click": (
        d(
            "not_content",
            "item",
            "a product id or a photo URL; counted only if it is the business's own",
        ),
    ),
    "POST /producers/{producer_id}/whatsapp-click": (
        d("not_content", "city", "a page-view analytics value"),
        d(
            "private",
            "search_term",
            "MEH-4613: normalized query is stored only as a business-level aggregate",
        ),
    ),
    "POST /producers/{producer_id}/contact-click": (
        d("not_content", "method", "a page-view analytics value"),
        d(
            "private",
            "search_term",
            "MEH-4613: normalized query is stored only as a business-level aggregate",
        ),
    ),
    "POST /search/miss": (
        d(
            "private",
            "q",
            "MEH-4467: words of a search that found nothing, for the admin only; none with a digit, @ or /",
        ),
    ),
    "POST /producers/search-impressions": (
        d(
            "private",
            "search_term",
            "MEH-4613: normalized query is stored only as a business-level aggregate",
        ),
    ),
    "POST /producers/{producer_id}/delivery-waitlist": (
        d("not_content", "city", "a city from the list"),
    ),
    "PUT /producers/{producer_id}/slot-alert": (
        d(
            "not_content",
            "zone_name",
            "MEH-3216: must equal a zone on the business's menu, else 404",
        ),
    ),
    # ── uploads ─────────────────────────────────────────────────────────
    "POST /upload/image": (d("gap", "<file>", IMAGES_GAP),),
    "POST /upload/avatar": (d("gap", "<file>", IMAGES_GAP),),
    "POST /upload/owner-photo": (d("gap", "<file>", IMAGES_GAP),),
    "POST /upload/review-photo": (
        d(
            "ai_text",
            "<file>",
            "a review photo, public: the AI image check runs before it is kept "
            "(MEH-3034)",
            "app.services.review_photos.moderate_photo",
        ),
    ),
    "POST /producers/me/testimonials": (
        d(
            "admin_review",
            "<file>",
            "MEH-4271: a praise screenshot shows nowhere until an admin approves "
            "it in /admin/testimonials",
        ),
    ),
    "POST /upload/person-photo/orders": (
        d(
            "private",
            "<file>",
            "the buyer's photo on a custom order: only the buyer and that "
            "business see it (MEH-4390)",
        ),
    ),
    "POST /upload/request-photo": (
        d(
            "admin_review",
            "<file>",
            "a photo with a sample-page request (MEH-4399): only the admin "
            "sees it, in the lead's notes; never shown on the site",
        ),
    ),
    "POST /upload/kashrut-cert": (
        d(
            "admin_review",
            "<file>",
            "only the admin opens a certificate (signed proxy); MEH-4238 adds the "
            "AI read",
        ),
    ),
}

# Known gaps, counted as Declared entries with check "gap". Only goes down.
GAP_CEILING = 4


# MEH-4467: where a person reads each `private` field, "<file>::<text in it>".
# A bag rating was collected for weeks and no screen showed it to anyone; a
# field with no reader fails tests/test_meh4242_content_checks.py. "none: …"
# says why nobody reads it: not kept, or never typed by a person on a screen.
_ORDERS = "frontend/components/dashboard/orders"
_ORDER_SEEN = {
    "customer_name": f"{_ORDERS}/OrderCard.jsx::order.customer_name",
    "delivery_address": f"{_ORDERS}/OrderCard.jsx::order.delivery_address",
    "delivery_city": f"{_ORDERS}/OrderCard.jsx::order.delivery_city",
    "delivery_zone_name": "none: picks the delivery fee; the card shows the city",
    "gift.message": f"{_ORDERS}/GiftFacts.jsx::gift.message",
    "gift.recipient_name": f"{_ORDERS}/GiftFacts.jsx::gift.recipient_name",
    "gift.recipient_phone": f"{_ORDERS}/GiftFacts.jsx::gift.recipient_phone",
    "items.note": f"{_ORDERS}/OrderCard.jsx::line.note",
    "free_items.name": f"{_ORDERS}/OrderCard.jsx::line.name",
    "note": f"{_ORDERS}/OrderCard.jsx::order.note",
    # A custom order keeps its request as the order's note.
    "text": f"{_ORDERS}/OrderCard.jsx::order.note",
}
_NOT_KEPT = "none: answered on the spot and not kept"
_BUYER_PAGE = "frontend/app/[locale]/order/[id]/OrderStatusClient.jsx"
_QUOTE = dict.fromkeys(("delivery_city", "free_items.name", "items.note"), _NOT_KEPT)
_PRACTICE = dict.fromkeys(
    [*(f"order.{field}" for field in _ORDER_SEEN), "steps.note"], _NOT_KEPT
)
_CLOSING_NOTE = {"note": f"{_BUYER_PAGE}::order.business_note"}
_CHAT = {"messages.content": _NOT_KEPT, "section": _NOT_KEPT}
_SEARCH = {
    "search_term": "frontend/app/[locale]/producer/dashboard/insights/page.js::search_terms"
}
_SIGN_UP = {
    "name": "frontend/components/RegistrationsList.jsx::r.name",
    "note": "frontend/components/RegistrationsList.jsx::r.note",
}
_OWN_ORDERS = "/producers/me/product-orders"
SEEN_AT: dict[str, dict[str, str]] = {
    "POST /producers/me/order-destinations": {
        "label": f"{_ORDERS}/OrderDestinationsCard.jsx::dest.label"
    },
    "POST /chat/owner": _CHAT,
    "POST /chat": _CHAT,
    "POST /pricing/ai-fill": {"text": _NOT_KEPT},
    "POST /pricing/ai-fill-image": {"<file>": _NOT_KEPT},
    "POST /rescue/orders/{order_id}/review": {
        "contents_tags": "frontend/components/dashboard/RescueRatings.jsx::ratings.contents",
        "contents_text": "frontend/components/dashboard/RescueRatings.jsx::ratings.written",
        "comment": "frontend/components/ReviewsSection.jsx::review.body",
    },
    "POST /events/{event_id}/registrations": _SIGN_UP,
    "POST /experiences/{experience_id}/registrations": _SIGN_UP,
    "POST /group-buys/{group_buy_id}/commit": {
        "note": "frontend/components/group-buy/GroupBuyPickupList.jsx::p.note"
    },
    "POST /product-orders": _ORDER_SEEN,
    "POST /product-orders/custom": _ORDER_SEEN,
    f"POST {_OWN_ORDERS}/manual": _ORDER_SEEN,
    f"PUT {_OWN_ORDERS}/{{order_id}}/lines": _ORDER_SEEN,
    "POST /product-orders/quote": _QUOTE,
    f"POST {_OWN_ORDERS}/manual/quote": _QUOTE,
    f"POST {_OWN_ORDERS}/practice/quote": _QUOTE,
    f"POST {_OWN_ORDERS}/practice": _PRACTICE,
    f"POST {_OWN_ORDERS}/{{order_id}}/ready": {
        "note": "none: no screen sends one with «ready», and the buyer is not shown it"
    },
    f"POST {_OWN_ORDERS}/{{order_id}}/cancel": _CLOSING_NOTE,
    f"POST {_OWN_ORDERS}/{{order_id}}/decline": _CLOSING_NOTE,
    f"POST {_OWN_ORDERS}/{{order_id}}/propose-change": {
        "note": f"{_BUYER_PAGE}::p.note"
    },
    "POST /producers/me/orders/handover-link": {
        "place": "frontend/app/[locale]/order/handover/HandoverListClient.jsx::list.place_label"
    },
    f"PUT {_OWN_ORDERS}/customers/note": {
        "note": f"{_ORDERS}/OrderCustomersCard.jsx::saveCustomerNote"
    },
    f"PUT {_OWN_ORDERS}/{{order_id}}/owner-note": {
        "note": f"{_ORDERS}/OrderCard.jsx::order.owner_note"
    },
    "POST /producers/{producer_id}/view": _SEARCH,
    "POST /producers/{producer_id}/whatsapp-click": _SEARCH,
    "POST /producers/{producer_id}/contact-click": _SEARCH,
    "POST /producers/search-impressions": _SEARCH,
    "POST /upload/person-photo/orders": {
        "<file>": f"{_BUYER_PAGE}::order.inspiration_image_url"
    },
}

# MEH-4467 (Sapir 30/12/2026): the bag rating asked with ticks alone, and three
# sign-ups had no line to write in. Every form a customer sends to a business
# names the field she writes in, in her own words, or says why it needs none.
# tests/test_meh4242_content_checks.py finds the forms: a request that takes a
# choice (an amount, a tick, a date, contact details) and not only an id.
_CLICK = "none: counts a tap, nobody fills it in"
OWN_WORDS: dict[str, str] = {
    "POST /product-orders": "note",
    "POST /product-orders/custom": "text",
    "POST /events/{event_id}/registrations": "note",
    "POST /experiences/{experience_id}/registrations": "note",
    "POST /group-buys/{group_buy_id}/commit": "note",
    "PATCH /group-buys/{group_buy_id}/commit": "none: changes only the amount "
    "of a join that already has its note",
    "POST /group-buys/{group_buy_id}/waitlist": "none: holds no place; she "
    "writes when she joins",
    "POST /rescue/orders": "none: a bag is ready as it is and nothing in it "
    "can be changed; its page links to the business",
    "POST /rescue/orders/{order_id}/review": "contents_text",
    "POST /producers/{producer_id}/reviews": "body",
    "POST /producers/{producer_id}/report": "reason",
    "POST /reports/{kind}/{item_id}": "reason",
    "POST /reports/producer-info": "message",
    "POST /reports/review": "details",
    "POST /contact": "message",
    "POST /business-suggestions": "reason",
    "POST /category-requests": "examples",
    "POST /producers/{producer_id}/delivery-waitlist": "none: asks only for "
    "word when a town gets delivery; no order to talk about yet",
    "PUT /producers/{producer_id}/slot-alert": "none: asks only for word when "
    "an hour frees up",
    "POST /product-orders/status/report": "none: answers one question, "
    "whether the order arrived; the page has the business's WhatsApp",
    "POST /product-orders/quote": "none: reads the price while she fills the "
    "order itself",
    "POST /producers/{producer_id}/item-click": _CLICK,
    "POST /producers/{producer_id}/view": _CLICK,
    "POST /producers/{producer_id}/contact-click": _CLICK,
    "POST /producers/{producer_id}/whatsapp-click": _CLICK,
}
