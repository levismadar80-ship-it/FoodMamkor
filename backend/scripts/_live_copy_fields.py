"""
Module:   _live_copy_fields
Purpose:  The closed list of what copy_live_businesses.py takes from a public
          business page. Every field of the public answer is in exactly one
          set, so a field added to the site is not copied until someone
          decides here.
Touches:  nothing, data only.
Does NOT: copy anything (copy_live_businesses.py does).
Related:  app/schemas/producer_out.py ProducerDetailOut, the answer it lists ·
          tests/test_meh4878_live_copies.py, which fails on a field that is in
          no set, or on one that left the site.
History:  MEH-4878 (Sapir 27/12/2026: published businesses only, no contact
          details, no owner material, no photos of theirs).

COPIED goes to the column of the same name, every text through the scrub.
BUILT is written by the script: replaced contacts, new ids, demo photos.
LEFT_OUT is never read into a row.
"""

COPIED: dict[str, frozenset[str]] = {
    "ProducerDetailOut": frozenset(
        """
        name description short_description city lat lng kind price_range
        grass_fed organic_certified reservist_owned vegan_scope
        vegetarian_scope gluten_free_facility lactose_free_facility
        has_delivery pickup_points opening_hours availability_state
        vacation_until opening_date availability_confirmed_at order_window
        special_hours extra_hours is_recommended phone_verified kashrut_badges
        kashrut_verified_at kashrut_expires_at kashrut_dairy
        kashrut_none_declared_at cuisine_styles has_physical_location
        offers_delivery by_arrangement delivery_nationwide
        delivery_excluded_cities partner_stores sells_at_markets delivery_fee
        free_delivery_above delivery_days_min delivery_days_max
        delivery_min_order verified_at verification_doc_type
        coverage_cta_enabled order_lead_days custom_questions established_year
        """.split()
    ),
    "ProductOut": frozenset(
        """
        name description price_range price_min price_max price_unit
        is_gluten_free is_vegan is_vegetarian is_lactose_free
        is_no_added_sugar is_low_carb ingredients allergens may_contain
        storage_info gluten_detail nuts_detail no_allergens available_weekdays
        available_from available_until min_order_qty order_qty_step
        lead_days position contains_alcohol alcohol_strong
        """.split()
    ),
    "ProductVariantOut": frozenset({"name", "price_agorot", "in_stock"}),
    "ProductOptionGroupOut": frozenset(
        {"name", "min_select", "max_select", "max_per_option"}
    ),
    "ProductOptionOut": frozenset(
        {"name", "price_agorot", "in_stock", "is_default", "size_prices"}
    ),
    "ProductGroupOut": frozenset({"name", "hours", "icon"}),
    "DeliveryAreaOut": frozenset(
        """
        city min_order delivery_day delivery_fee delivery_days zone_name
        free_delivery_above delivery_days_min delivery_days_max
        order_cutoff_day order_cutoff_time
        """.split()
    ),
    "ProducerLocationOut": frozenset(
        """
        kind label city lat lng is_primary opening_hours pickup_days
        order_cutoff_day order_cutoff_time pickup_note place_features
        """.split()
    ),
}

BUILT: dict[str, frozenset[str]] = {
    "ProducerDetailOut": frozenset(
        """
        id slug status images categories products product_groups
        delivery_areas locations top_product_id top_product_name
        primary_contact_method phone secondary_phone contact_email website
        external_order_form reservation_url verification_tier
        """.split()
    ),
    "ProductOut": frozenset(
        {"id", "image_url", "group_id", "variants", "option_groups"}
    ),
    "ProductVariantOut": frozenset({"id"}),
    "ProductOptionGroupOut": frozenset({"id", "options"}),
    "ProductOptionOut": frozenset({"id"}),
    "ProductGroupOut": frozenset({"id"}),
    "ProducerLocationOut": frozenset({"phone", "location_precision"}),
    "CategoryOut": frozenset({"slug"}),
}

LEFT_OUT: dict[str, frozenset[str]] = {
    "ProducerDetailOut": frozenset(
        # Contacts and links that lead to the real business or its people.
        """
        instagram facebook tiktok whatsapp_group google_place_id payment_info
        contact_name secondary_phone_label
        """.split()
        # The owner's and customers' own material.
        + """
        logo_url story_card_url owner_bio owner_photo_url testimonial_images
        video posts faqs reviews_count avg_rating favorites_count
        """.split()
        # Offers, orders and certificates: rows of their own, not the page.
        + """
        active_offer rescue_today rescued_recently bulk_offer
        has_open_group_buy has_upcoming_event has_listed_experience
        takes_site_orders custom_request_lead_days order_cancel_cutoff_hours
        popular_product_ids site_order_minimum_agorot
        kashrut_certs
        """.split()
        # Worked out by the site from the fields above.
        + """
        has_gluten_free_products has_vegan_products has_vegetarian_products
        has_lactose_free_products has_no_added_sugar_products
        has_low_carb_products cert_badges kashrut_supervision in_season
        delivers offers_pickup sells_on_site days_since_created updated_at
        products_count delivery_count distance_km date_match trust_tier
        ambassador no_kashrut_certificate has_current_kashrut
        has_producer_license open_saturday noindex
        can_request_ownership
        created_at plan
        """.split()
    ),
    # A sale and a price for a quantity are the owner's offers: they end, and the
    # answer shows them worked out, not as she typed them.
    "ProductOut": frozenset(
        {
            "source_producer",
            "packaging_stamp",
            "sale",
            "multi_buy",
            "qty_discounts",
            "sold_out",  # worked out from the stock on every read
        }
    ),
    "DeliveryAreaOut": frozenset({"id", "upcoming"}),
    "ProducerLocationOut": frozenset({"pickup_group_url", "upcoming"}),
    "CategoryOut": frozenset(
        {"id", "name", "emoji", "is_system", "requires_license", "producer_count"}
    ),
}

# Whose values must not appear in any copied text.
PHONE_FIELDS = ("phone", "secondary_phone")
HANDLE_FIELDS = (
    "contact_email",
    "website",
    "external_order_form",
    "reservation_url",
    "instagram",
    "facebook",
    "tiktok",
    "whatsapp_group",
    "google_place_id",
)
