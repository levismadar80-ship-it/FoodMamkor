"""MEH-2109 (14/12/2026): a field the owner's dashboard gains is decided for
the owner's AI tools too.

The owner MCP server lets a connected assistant edit part of the business
page (update_page_details, PAGE_FIELDS) and the products (update_product /
create_product, PRODUCT_FIELDS) in services/mcp_owner_page_writes.py. Nothing
held those lists to the dashboard: a field added to ProducerUpdate or
ProductUpdate (the schemas the dashboard saves through) was editable on the
site and not by the assistant, and no test asked whether that was meant.

Every field of the two schemas is now either writable by the assistant, in
NOT_WRITABLE with a reason, or in the frozen list of 14/12, which only
shrinks. Read as data (MEH-3531): the lists are configuration.
"""

from app.schemas.catalog import ProductCreate, ProductUpdate
from app.schemas.producer import ProducerUpdate
from app.services.mcp_owner_page_writes import PAGE_FIELDS, PRODUCT_FIELDS
from app.services.mcp_owner_product_setup import _SETTING_FIELDS
from app.services.mcp_owner_profile import PROFILE_FIELDS

# Fields decided against for the assistant, with the reason. A decision moves
# a name from the frozen list below to here (or into PAGE_FIELDS /
# PRODUCT_FIELDS); a new dashboard field goes straight to one of those.
_SEEN = "MEH-3625: what a form was opened with, not a detail of the record"
PAGE_NOT_WRITABLE: dict[str, str] = {"seen": _SEEN}
_CLAIM = "a health claim to the customer; the owner ticks it herself in the dashboard"
PRODUCT_NOT_WRITABLE: dict[str, str] = {
    "seen": _SEEN,
    "is_gluten_free": _CLAIM,
    "is_lactose_free": _CLAIM,
    "is_no_added_sugar": _CLAIM,
    "is_low_carb": _CLAIM,
    "packaging_supervisor": "kashrut: only from the stamp she photographs, checked by the admin",
    "packaging_stamp_url": "kashrut: only from the stamp she photographs, checked by the admin",
    "image_url": "photos stay in the dashboard (Sapir 13/12/2026)",
    "cost_materials_agorot": "her private cost sheet; the dashboard's calculator fills it",
    "cost_labour_agorot": "her private cost sheet; the dashboard's calculator fills it",
    "price_range": "legacy text, being removed (MEH-2064); price_min_ils replaces it",
}

# The schema fields the assistant could not write on 14/12/2026 and that
# nobody had decided for. Remove names as decisions land; never add one.
PAGE_UNDECIDED = frozenset(
    {
        "active_offer",
        "address",
        "admin_notes",
        "availability_state",
        "by_arrangement",
        "category_ids",
        "city",
        "contact_name",
        "coverage_cta_enabled",
        "cuisine_styles",
        "custom_questions",
        "delivery_area_cities",
        "delivery_areas",
        "delivery_cities",
        "delivery_days_max",
        "delivery_days_min",
        "delivery_excluded_cities",
        "delivery_nationwide",
        "delivery_zones",
        "established_year",
        "external_order_form",
        "extra_hours",
        "farmer_declaration_accepted",
        "gluten_free_facility",
        "google_place_id",
        "grass_fed",
        "has_delivery",
        "has_physical_location",
        "images",
        "is_recommended",
        "kashrut_dairy",
        "kosher",
        "lactose_free_facility",
        "lat",
        "license_expires_at",
        "lng",
        "logo_url",
        "name",
        "offers_delivery",
        "opening_date",
        "opening_hours",
        "organic_certified",
        "owner_photo_url",
        "partner_stores",
        "pickup_points",
        "price_range",
        "producer_license_number",
        "recommended_note",
        "reservation_url",
        "reservist_owned",
        "sells_at_markets",
        "slug",
        "status",
        "top_product_id",
        "top_product_name",
        "vacation_until",
        "vegan_scope",
        "vegetarian_scope",
        "whatsapp_group",
    }
)
# Empty since 27/12/2026: every product field is decided. Never add one.
PRODUCT_UNDECIDED: frozenset[str] = frozenset()


def _check(schema_fields, writable, not_writable, undecided, what):
    assert len(schema_fields) >= 10  # control: the schema was read
    missing = sorted(schema_fields - writable - set(not_writable) - undecided)
    assert not missing, (
        f"{what}: the dashboard saves {missing}, the owner's AI tools can't, "
        "and nobody decided. Add each to the tool's field map in "
        "services/mcp_owner_page_writes.py or to the NOT_WRITABLE list here "
        "with a reason."
    )
    overlap = sorted(
        (writable & set(not_writable))
        | (writable & undecided)
        | (set(not_writable) & undecided)
    )
    assert not overlap, f"{what}: listed twice: {overlap}"
    # A writable name may come from another dashboard route (in_stock is the
    # stock switch, not a ProductUpdate field), so only the two lists here are
    # checked for names that are gone.
    stale = sorted((set(not_writable) | undecided) - schema_fields)
    assert not stale, f"{what}: names no schema field: {stale}"
    assert all(len(r) > 10 for r in not_writable.values()), f"{what}: empty reason"


def test_every_page_field_the_dashboard_saves_is_decided_for_the_assistant():
    _check(
        set(ProducerUpdate.model_fields),
        set(PAGE_FIELDS.values()) | set(PROFILE_FIELDS),
        PAGE_NOT_WRITABLE,
        PAGE_UNDECIDED,
        "Business page",
    )


def test_every_product_field_the_dashboard_saves_is_decided_for_the_assistant():
    _check(
        set(ProductUpdate.model_fields) | set(ProductCreate.model_fields),
        # The sale days are saved by update_product_settings.
        set(PRODUCT_FIELDS.values()) | set(_SETTING_FIELDS.values()),
        PRODUCT_NOT_WRITABLE,
        PRODUCT_UNDECIDED,
        "Product",
    )


def test_the_frozen_lists_only_shrink():
    # The sizes on 14/12/2026; 23/12: the profile tool's fields count as
    # writable, so they left the page list. Lower them as decisions land; never raise.
    assert len(PAGE_UNDECIDED) <= 59
    assert not PRODUCT_UNDECIDED
