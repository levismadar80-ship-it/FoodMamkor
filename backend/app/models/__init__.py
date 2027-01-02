from app.models.catalog import ProductOptionGroup, ProductOptionLink  # MEH-4572
from app.models.product_order_feeds import ProducerOrderFeed  # noqa: F401  MEH-3962: a business's private calendar link
from app.models.prep_done import PrepDoneMark  # noqa: F401  MEH-4821: «הוכן» in «מה להכין»
from app.models.order_no_show_tombstones import ProductOrderNoShowTombstone  # noqa: F401  MEH-4467: a counted no-show whose order lost its buyer
from app.models.order_handover_links import OrderHandoverLink  # noqa: F401  MEH-4232: the link to one list of orders
from app.models.product_order_slot_alerts import ProductOrderSlotAlert  # noqa: F401  MEH-3216 follow-up: «לעדכן אותי אם יתפנה»
from app.models.favorite_share import FavoriteShareLink  # noqa: F401  MEH-4783: the link that shows a user's saved businesses
from app.models.models import (
    AdminSetting,
    AlertLog,
    Category,
    ContactClick,
    ContactMessage,
    DeliveryArea,
    DeliveryWaitlistEntry,
    Event,
    Experience,
    REGISTRATION_METHODS,
    Registration,
    Favorite,
    FavoriteAlert,
    HomeProduct,
    HomeProductRating,
    HomeProductWhatsAppClick,
    InboundMessage,
    KashrutBadgeRequest,
    NewsletterPastConsent,
    NewsletterSubscriber,
    OutreachLead,
    PhoneOtpToken,
    UserPhoneOtpToken,
    Producer,
    ProducerCategory,
    ProducerLocation,
    ProducerOffer,
    ProducerPageView,
    ProducerRecipe,
    ProducerReview,
    ReviewPhoto,
    ProducerAnalyticsDaily,
    AgentUsageDaily,
    ProducerWhatsAppClick,
    Product,
    ProductTag,
    ProductVariant,
    producer_recipe_products,
    Report,
    RESCUE_MAX_QTY_PER_OFFER,
    RESCUE_MAX_QTY_PER_ORDER,
    RESCUE_OFFER_STATUSES,
    RESCUE_ORDER_STATUSES,
    RescueNoShowTombstone,
    RescueOffer,
    RescueOrder,
    RescueReview,
    RescueTypicalItems,
    RetiredSlug,
    SavedItem,
    SAVED_ITEM_TYPES,
    SearchQuery,
    StaticPage,
    User,
)

# MEH-4610: from analytics directly — models.py is at the file-size cap.
from app.models.analytics import (
    ProducerAgentDaily,
    ProducerSearchTermMonthly,  # MEH-4613
    ProducerItemClickDaily,  # MEH-4623
)
from app.models.ai_visibility import AiVisibilityRun
from app.models.product_orders import (
    PRODUCT_ORDER_ACTORS,
    PRODUCT_ORDER_FULFILMENTS,
    WINDOW_FULFILMENTS,
    PRODUCT_ORDER_PAYMENT_STATUSES,
    PRODUCT_ORDER_STATUSES,
    PRODUCT_PRICE_UNITS,
    ProducerOrderSettings,
    ProducerOrderWindow,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderItem,
    ProductOrderNotification,
    ProductOrderPhoneCode,
)

# MEH-3179: its own module (models.py is at its size baseline). Imported here
# so Base.metadata — and with it Alembic and the test schema — sees the table.
from app.models.billing import (
    BILLABLE_KINDS,
    BILLABLE_STATUSES,
    BILLING_STATES,
    BillableEvent,
    BusinessBilling,
)

# MEH-3180: notices, tracks, statements and corrections, registered here too.
import app.models.billing_accounts
import app.models.billing_payments

# MEH-4467: own module, registered here for the same reason as billing.
from app.models.oauth import EndedSession as EndedSession

# MEH-4568: own module, registered here for the same reason as billing.
from app.models.holiday_hours import HolidayHoursReminder

# MEH-4569: registered here, not at the foot of models.py (that file is at its
# 1500-line cap); the package import runs before any `from app.models.models`.
from app.models.producer_posts import ProducerPost as ProducerPost

# MEH-4467: registered here for the same reason.
import app.models.alert_waiting  # noqa: E402,F401 — registers its tables, as above

# MEH-3506: registered here for the same reason.
from app.models.producer_faqs import ProducerFaq as ProducerFaq
import app.models.unanswered_topics

# MEH-4424: own module (ADR-045), registered here like holiday_hours
# (models.py is at its 1500-line cap).
import app.models.order_destinations

# Refs MEH-4069: saved carts + the cart reminder's consent, own module.
import app.models.saved_carts

# MEH-4650: a business's browsers that hear a new order (Web Push).
import app.models.business_push

# MEH-3218: marks a drink by its name when a product is written (ORM events).
import app.models.product_alcohol  # noqa: F401 — imported for its ORM events, never read

__all__ = [
    "BillableEvent",
    "HolidayHoursReminder",
    "BusinessBilling",
    "BILLING_STATES",
    "BILLABLE_KINDS",
    "BILLABLE_STATUSES",
    "Producer",
    "User",
    "Category",
    "ProducerCategory",
    "Product",
    "ProductOptionGroup",
    "ProductOptionLink",
    "ProductTag",
    "ProductVariant",
    "DeliveryArea",
    "DeliveryWaitlistEntry",
    "Favorite",
    "FavoriteAlert",
    "HomeProduct",
    "Report",
    "HomeProductWhatsAppClick",
    "HomeProductRating",
    "AdminSetting",
    "RescueOffer",
    "RescueOrder",
    "RescueReview",
    "RescueTypicalItems",
    "RESCUE_OFFER_STATUSES",
    "RESCUE_ORDER_STATUSES",
    "RESCUE_MAX_QTY_PER_OFFER",
    "RESCUE_MAX_QTY_PER_ORDER",
    "RetiredSlug",
    "RescueNoShowTombstone",
    "SavedItem",
    "SAVED_ITEM_TYPES",
    "StaticPage",
    "NewsletterPastConsent",
    "NewsletterSubscriber",
    "ContactClick",
    "ContactMessage",
    "Event",
    "Experience",
    "REGISTRATION_METHODS",
    "Registration",
    "ProducerReview",
    "ReviewPhoto",
    "ProducerPageView",
    "ProducerAnalyticsDaily",
    "AgentUsageDaily",
    "ProducerAgentDaily",
    "ProducerSearchTermMonthly",
    "ProducerItemClickDaily",
    "ProducerWhatsAppClick",
    "OutreachLead",
    "PhoneOtpToken",
    "UserPhoneOtpToken",
    "KashrutBadgeRequest",
    "SearchQuery",
    # MEH-588 — producer recipes (chunk 1/4)
    "ProducerRecipe",
    "producer_recipe_products",
    # MEH-509 PR2b — inbound WhatsApp messages (watchdog consumer)
    "InboundMessage",
    # MEH-1338 — favorite-alert frequency-cap ledger
    "AlertLog",
    # MEH-1395 (MEH-1388 chunk 1) — physical presence points (Expand-phase)
    "ProducerLocation",
    # MEH-1823 (chunk 1) — one typed, expiring offer per business
    "ProducerOffer",
    # MEH-3218 — on-site ordering (stage 1 of MEH-3216)
    "ProducerOrderSettings",
    "ProducerOrderWindow",
    "ProductOrder",
    "ProductOrderItem",
    "ProductOrderEvent",
    "ProductOrderNotification",
    "ProductOrderPhoneCode",
    "PRODUCT_ORDER_STATUSES",
    "PRODUCT_ORDER_FULFILMENTS",
    "WINDOW_FULFILMENTS",
    "PRODUCT_ORDER_PAYMENT_STATUSES",
    "PRODUCT_ORDER_ACTORS",
    "PRODUCT_PRICE_UNITS",
    "AiVisibilityRun",
]
