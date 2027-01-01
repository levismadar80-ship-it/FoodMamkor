// @ts-check
/**
 * Module:   business-features
 * Purpose:  Single owner of the tools a business gets on mehamakor — what
 *           exists, which group it belongs to, and which file implements it.
 *           The new /join design renders from this (separate PR); nothing
 *           renders from it yet.
 * Touches:  nothing — pure data + pure helpers, no React, no fetch. The one
 *           runtime input is `isRescueEnabled()`, read through a thunk so this
 *           module stays importable without the env being set.
 * Does NOT: own the WORDS — every label, lead and tip lives in
 *           messages/{he,en}.json under `business_features`, read at render
 *           time (the lib/diet-pages + lib/chip-copy pattern). Does NOT decide
 *           who may USE a tool: the code and its flags do that, and this
 *           registry only says what exists and how it is described. Does NOT
 *           carry prices or per-plan tiers — every tool here is open to
 *           every business during the launch period; prices live in
 *           lib/pricing.js (ADR-042, MEH-3166).
 * Related:  lib/diet-pages.js and lib/category-registry.js (the pure-data
 *           module style this follows); lib/rescue.js:39 (rescueBagsEnabled);
 *           __tests__/BusinessFeaturesRegistry.test.js (the drift guard).
 * History:  MEH-2791 (creation, 2026-11-07).
 *
 * WHY A REGISTRY AND WHY IT IS TESTED AGAINST THE CODE.
 * GitLab consolidated the same kind of list into `data/features.yml` in 2017
 * and found it stale in audits in 2020 and again in 2025 — one tool listed
 * four times under different names, basic tools missing — because nothing
 * connected the list to the product. Their October 2026 rebuild added a check
 * that reconciles the registry against the app. That is what `codeRef` is for
 * here: every entry names a file that must exist, so an entry describing a
 * tool that has been removed fails CI instead of quietly going on selling it.
 *
 * A `codeRef` is evidence, not architecture: it is the file a reviewer should
 * open to confirm the tool is real. It is deliberately not exhaustive.
 */
// MEH-2791 cites this as `isRescueEnabled()` at rescue.js:40. The real export
// is `rescueBagsEnabled()` at rescue.js:39 — flagged in the PR rather than
// silently corrected, since the card's name does not exist.
import { ORDERS_GUIDE_PATH } from "./orders-guide";
import { GROUP_BUYS_GUIDE_PATH, RESCUE_GUIDE_PATH } from "./tool-guides";
import { rescueBagsEnabled } from "./rescue";

/**
 * Tab order on /join, locked. Grouped by what the BUSINESS wants, not by our
 * internal subsystems — the Toast "Bring guests in / Bring guests back"
 * shape. Sapir's GO, 07/11.
 */
export const BUSINESS_FEATURE_GROUPS = [
  "page",
  "found",
  "contact",
  "return",
  "trust",
  "insights",
];

/**
 * status:
 *   'live'       — shipped and reachable by a business today.
 *   'soon'       — committed, not yet reachable. Shown, marked as coming.
 *   'unverified' — Phase 0 could not find the implementing code. NEVER shown.
 *                  Kept in the list on purpose so it is visible to the next
 *                  reader instead of being silently dropped.
 *
 * flag: a thunk, not a boolean — the env is read at call time, so importing
 * this module never depends on env ordering.
 */
export const BUSINESS_FEATURES = [
  // ── page ────────────────────────────────────────────────────────────────
  { id: "gallery_story", group: "page", status: "live", tile: true, codeRef: ["frontend/app/[locale]/producer/[id]/components/OwnerCard.jsx", "frontend/components/ImageGallery.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/ImagesCard.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/OwnerStoryCard.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/LogoCard.jsx"] },
  // MEH-339: one video link per business, approved by the admin first.
  { id: "video", group: "page", status: "live", codeRef: ["frontend/components/VideoChip.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/VideoCard.jsx", "backend/app/routers/producer_video.py"] },
  // MEH-3483: «ספרו לנו על העסק» — the page drafted from the owner's own text, on the edit hub.
  { id: "page_fill", group: "page", status: "live", codeRef: ["frontend/components/PageFillPanel.jsx", "frontend/lib/page-fill.js"] },
  // MEH-3902: the dashboard assistant — answers, fills the page, adds products, sends for review from the chat.
  { id: "owner_assistant", group: "page", status: "live", codeRef: ["frontend/components/owner-assistant/OwnerAssistant.jsx", "frontend/components/owner-assistant/OwnerAssistantPanel.jsx", "frontend/components/owner-assistant/OwnerAssistantPhotoCard.jsx"] },
  { id: "product_details", group: "page", status: "live", tile: true, codeRef: ["frontend/components/ProductsSection.jsx", "frontend/components/public/ProductSheet.jsx", "frontend/components/MenuImport.jsx", "frontend/components/CatalogSync.jsx"] },
  // MEH-4896 (27/12): live tools that were missing from the list (Sapir: «מאשרת אז תוסיף את הכל»).
  { id: "menu_photo_import", group: "page", status: "live", codeRef: ["frontend/components/MenuImport.jsx", "backend/app/routers/menu_import.py"] },
  { id: "top_product", group: "page", status: "live", codeRef: ["frontend/app/[locale]/producer/[id]/components/ProducerSections.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/PricingCard.jsx"] },
  { id: "hours", group: "page", status: "live", tile: true, codeRef: ["frontend/lib/hours.js", "frontend/app/[locale]/producer/[id]/lib/order-status.js", "frontend/app/[locale]/producer/dashboard/edit/HoursCard.jsx", "frontend/app/[locale]/producer/dashboard/edit/LocationHoursField.jsx", "frontend/app/[locale]/producer/dashboard/edit/OrderWindowEditor.jsx", "frontend/app/[locale]/producer/dashboard/edit/SpecialHoursEditor.jsx", "frontend/app/[locale]/producer/dashboard/edit/ExtraHoursEditor.jsx", "frontend/lib/extra-hours.js"] },
  { id: "vacation_mode", group: "page", status: "live", codeRef: ["frontend/app/[locale]/producer/[id]/components/ProducerHeader.jsx", "frontend/components/dashboard/OpeningDateField.jsx"] },
  { id: "map_precision", group: "page", status: "live", tip: true, codeRef: ["frontend/lib/producer-points.js", "frontend/app/[locale]/producer/dashboard/edit/LocationsEditor.jsx"] },
  { id: "multi_locations", group: "page", status: "live", codeRef: ["frontend/app/[locale]/producer/dashboard/edit/LocationsEditor.jsx", "frontend/app/[locale]/producer/dashboard/edit/PickupScheduleField.jsx", "frontend/app/[locale]/producer/dashboard/edit/OrderCutoffPicker.jsx", "frontend/app/[locale]/producer/dashboard/edit/PlaceFeaturesField.jsx"] },
  { id: "draft_claim", group: "page", status: "live", tile: true, codeRef: ["backend/app/routers/producer_claim.py", "frontend/components/admin/ClaimLinkPanel.jsx"] },
  { id: "ai_writer", group: "page", status: "live", codeRef: ["backend/app/services/bio_generator.py", "frontend/app/[locale]/producer/dashboard/edit/cards/DescriptionCard.jsx"] },
  { id: "guides", group: "page", status: "live", codeRef: ["frontend/app/[locale]/about/for-businesses/guides/page.js"] },
  { id: "social_signup", group: "page", status: "live", codeRef: ["backend/app/routers/auth.py", "frontend/app/[locale]/register/RegisterClient.jsx"] },
  { id: "wa_approval", group: "page", status: "live", codeRef: ["backend/app/services/whatsapp_templates.py"] },
  { id: "onboarding_emails", group: "page", status: "live", codeRef: ["backend/app/services/pending_nudge.py"] },

  // ── found ───────────────────────────────────────────────────────────────
  { id: "vanity_link", group: "found", status: "live", tile: true, codeRef: ["frontend/components/producer/VanityLinkCard.jsx"] },
  { id: "discovery", group: "found", status: "live", tile: true, codeRef: ["frontend/app/[locale]/producers/diet/[dietSlug]/page.js", "frontend/app/sitemap.js", "frontend/app/[locale]/producer/dashboard/edit/cards/CategoriesCard.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/CuisineStylesField.jsx"] },
  { id: "similar_businesses", group: "found", status: "live", codeRef: ["frontend/app/[locale]/producer/[id]/components/ProducerSections.jsx"] },
  { id: "share_cards", group: "found", status: "live", tile: true, codeRef: ["frontend/components/StoryCardCanvas.jsx", "frontend/components/ReviewCardCanvas.jsx", "frontend/components/producer/FeedPostCanvas.jsx", "frontend/components/producer/LinkEverywhere.jsx"] },
  // MEH-2791 said 'soon' "until MEH-2785 merges". It merged on 07/11 (PR
  // #4104), so this is live — see the PR body.
  { id: "qr_code", group: "found", status: "live", tile: true, codeRef: ["frontend/components/producer/BusinessQrCard.jsx", "frontend/lib/qr.js", "frontend/components/producer/print-kit/PrintKitLayouts.jsx"], dashboard: { home: "tools", href: "/producer/dashboard/share" } },
  // MEH-3641: «הפרופיל שלכם בגוגל» — guide, owner self-link of the place_id,
  // live check. Copy chosen by Claude on Sapir's delegation (21/11). No tile:
  // «found» already has its 4.
  { id: "google_profile", group: "found", status: "live", codeRef: ["frontend/components/dashboard/google-profile/GoogleProfileTool.jsx", "backend/app/routers/producer_google_profile.py", "backend/app/services/google_profile.py"], dashboard: { home: "edit", href: "/producer/dashboard/google-profile" } },
  { id: "structured_data", group: "found", status: "live", tip: true, codeRef: ["frontend/lib/seo.js"] },

  // ── contact ─────────────────────────────────────────────────────────────
  { id: "primary_cta", group: "contact", status: "live", tile: true, codeRef: ["frontend/app/[locale]/producer/[id]/components/ContactCard.jsx", "frontend/app/[locale]/producer/[id]/components/StickyContactBar.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/ContactChannelsCard.jsx", "frontend/components/BusinessChatAfterAnswer.jsx"] },
  { id: "wa_prefill", group: "contact", status: "live", tile: true, codeRef: ["frontend/app/[locale]/producer/[id]/components/ContactCard.jsx"] },
  { id: "product_wa", group: "contact", status: "live", codeRef: ["frontend/components/public/ProductSheet.jsx"] },
  { id: "faq_answers", group: "contact", status: "live", tip: true, codeRef: ["frontend/app/[locale]/producer/dashboard/edit/page.js", "frontend/app/[locale]/producer/dashboard/edit/cards/CustomQuestionsCard.jsx", "frontend/app/[locale]/producer/[id]/components/ProducerSections.jsx", "frontend/app/[locale]/producer/dashboard/edit/PaymentInfoEditor.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/FaqCard.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/UnansweredTopics.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/ReadyQuestions.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/FaqConflict.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/FaqStale.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/FaqFromSite.jsx", "backend/app/routers/producer_faqs.py"] },
  { id: "delivery_areas", group: "contact", status: "live", codeRef: [
    "frontend/app/[locale]/producer/dashboard/edit/LocationsEditor.jsx",
    "frontend/app/[locale]/producer/dashboard/edit/OrderCutoffPicker.jsx",
    "frontend/app/[locale]/producer/dashboard/edit/cards/CityDayField.jsx",
    "frontend/app/[locale]/producer/dashboard/edit/cards/DeliveryBulkDay.jsx",
    "frontend/app/[locale]/producer/dashboard/edit/cards/DeliveryCard.jsx",
    "frontend/app/[locale]/producer/dashboard/edit/cards/DeliveryDefaultTerms.jsx",
    "frontend/app/[locale]/producer/dashboard/edit/cards/DeliveryFill.jsx",
    "frontend/app/[locale]/producer/dashboard/edit/cards/DeliveryFromCatalog.jsx",
    "frontend/app/[locale]/producer/dashboard/edit/cards/DeliveryTimeFields.jsx",
    "frontend/app/[locale]/producer/dashboard/edit/cards/DeliveryZonesEditor.jsx",
    "frontend/app/[locale]/producer/dashboard/edit/cards/OrderHoursDays.jsx",
    "frontend/app/[locale]/producer/dashboard/edit/cards/OrderLeadField.jsx",
    "frontend/app/[locale]/producer/dashboard/edit/cards/use-order-side.js",
    "frontend/lib/delivery-coverage.js",
  ] },
  { id: "delivery_checker", group: "contact", status: "live", tile: true, codeRef: ["frontend/components/DeliveryChecker.jsx"] },
  // MEH-3216: on-site ordering («בקשת הזמנה»). he/en copy approved word for word
  // by Sapir 19/11. Live: she approved turning PRODUCT_ORDERS_ENABLED on in
  // production (19/11 11:37Z); the flag is set right after the release that
  // carries this entry. Each business still opts in from its dashboard.
  { id: "product_orders", group: "contact", status: "live", tip: true, codeRef: ["frontend/components/public/OrderSheet.jsx", "frontend/components/dashboard/orders/OrderSettingsCard.jsx", "backend/app/routers/product_order_buyer.py", "frontend/components/dashboard/staff/StaffCard.jsx", "frontend/components/dashboard/orders/LeadDaysField.jsx", "frontend/components/dashboard/orders/OrderDaySheet.jsx", "frontend/components/dashboard/orders/OrderWindowsCard.jsx", "frontend/components/dashboard/orders/OrderDestinationsCard.jsx"], guide: ORDERS_GUIDE_PATH },
  // MEH-4896 (27/12): live tools that were missing from the list (Sapir: «מאשרת אז תוסיף את הכל»).
  { id: "dish_options", group: "contact", status: "live", codeRef: ["frontend/components/dashboard/options/ProductOptionGroupsField.jsx", "frontend/components/public/DishChoiceBlock.jsx"] },
  { id: "manual_orders", group: "contact", status: "live", codeRef: ["frontend/app/[locale]/producer/dashboard/orders/new/ManualOrderClient.jsx"] },
  { id: "order_calendar", group: "contact", status: "live", codeRef: ["frontend/components/dashboard/orders/OrderCalendarFeedCard.jsx"] },
  { id: "orders_from_ai", group: "contact", status: "live", tip: true, codeRef: ["frontend/app/[locale]/mcp/page.js", "backend/app/services/mcp_owner_orders.py"] },
  // MEH-4506 (09/12 audit): live tools that were never on the list. Copy
  // approved by Sapir 09/12 14:50Z («מאשרת תוסיף הכל»).
  { id: "prepay_deposit", group: "contact", status: "live", codeRef: ["frontend/components/ui/PrepayButton.jsx", "frontend/app/[locale]/producer/dashboard/edit/PaymentInfoEditor.jsx"] },
  { id: "staff_accounts", group: "contact", status: "live", codeRef: ["frontend/components/dashboard/staff/StaffCard.jsx", "frontend/app/[locale]/staff-invite/StaffInviteClient.jsx"] },
  { id: "partner_stores", group: "contact", status: "live", codeRef: ["frontend/components/PartnerStoresField.jsx", "frontend/components/PartnerStoresLine.jsx"] },
  { id: "wa_group", group: "contact", status: "live", codeRef: ["frontend/app/[locale]/producer/[id]/components/ContactCard.jsx"] },
  { id: "nav_buttons", group: "contact", status: "live", tile: true, codeRef: ["frontend/components/NavAppGlyphs.jsx"] },
  { id: "save_share", group: "contact", status: "live", codeRef: ["frontend/components/ShareButton.jsx", "frontend/app/[locale]/favorites/FavoritesClient.jsx"] },

  // ── return ──────────────────────────────────────────────────────────────
  // MEH-3785: the offer has its own page under «כלים» (it was a card in עריכה › מוצרים ומחירים).
  { id: "offer", group: "return", status: "live", tip: true, codeRef: ["frontend/components/OfferBadge.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/OffersCard.jsx", "frontend/app/[locale]/producer/dashboard/offer/page.js"], dashboard: { home: "tools", href: "/producer/dashboard/offer" } },
  // MEH-4896 (27/12): live tools that were missing from the list (Sapir: «מאשרת אז תוסיף את הכל»).
  { id: "product_discounts", group: "return", status: "live", tip: true, codeRef: ["frontend/components/dashboard/ProductDiscountField.jsx", "backend/app/services/product_sale.py", "backend/app/services/product_multi_buy.py"] },
  { id: "order_customers", group: "return", status: "live", codeRef: ["frontend/components/dashboard/orders/OrderCustomersCard.jsx", "backend/app/services/product_order_customers.py"] },
  // MEH-4569: short updates a business writes on its page; the people who
  // saved it hear through the bell. Same page as the offer («עדכונים והטבות»).
  { id: "posts", group: "return", status: "live", tip: true, codeRef: ["frontend/app/[locale]/producer/dashboard/offer/PostsCard.jsx", "backend/app/routers/producer_posts.py"], dashboard: { home: "tools", href: "/producer/dashboard/offer" } },
  // Sapir 26/12/2026: a gift after a number of orders handed over.
  { id: "punch_card", group: "return", status: "live", tip: true, codeRef: ["frontend/app/[locale]/producer/dashboard/punch-card/page.js", "frontend/components/public/PunchCard.jsx", "frontend/components/dashboard/orders/OrderPunchGift.jsx", "backend/app/services/product_order_punch.py"], dashboard: { home: "tools", href: "/producer/dashboard/punch-card" } },
  { id: "group_buys", group: "return", status: "live", highlight: true, tip: true, tile: true, codeRef: ["frontend/app/[locale]/group-buys/GroupBuysClient.jsx", "frontend/app/[locale]/producer/dashboard/group-buys"], dashboard: { home: "tools", href: "/producer/dashboard/group-buys" }, guide: GROUP_BUYS_GUIDE_PATH },
  { id: "events", group: "return", status: "live", highlight: true, tile: true, codeRef: ["frontend/app/[locale]/events/EventsClient.jsx", "frontend/app/[locale]/producer/dashboard/events"], dashboard: { home: "tools", href: "/producer/dashboard/events" } },
  // MEH-2885: experiences (hosted visits) — he copy approved word for word by Sapir 10/11.
  { id: "experiences", group: "return", status: "live", codeRef: ["frontend/app/[locale]/(whats-on)/experiences/page.js", "frontend/app/[locale]/producer/dashboard/experiences/page.js"], dashboard: { home: "tools", href: "/producer/dashboard/experiences" } },
  { id: "recipes", group: "return", status: "live", highlight: true, tile: true, codeRef: ["frontend/app/[locale]/[slug]/recipes/[recipe_id]/page.jsx", "backend/app/routers/producer_recipes.py"], dashboard: { home: "tools", href: "/producer/dashboard/recipes" } },
  { id: "follower_updates", group: "return", status: "live", codeRef: ["frontend/app/[locale]/producer/dashboard/insights/page.js"], dashboard: { home: "insights", href: "/producer/dashboard/insights" } },
  { id: "standing_orders", group: "return", status: "live", codeRef: ["frontend/components/public/OrderSheetRepeat.jsx", "frontend/components/dashboard/orders/OrderRepeatControl.jsx"] }, // MEH-4506
  { id: "restock_alerts", group: "return", status: "live", codeRef: ["frontend/components/public/RestockControl.jsx"] }, // MEH-4506
  { id: "cart_reminder", group: "return", status: "live", codeRef: ["frontend/components/public/OrderSheetCartReminder.jsx", "backend/app/services/cart_reminder.py"] }, // Refs MEH-4069: Sapir 30/12, word for word
  { id: "waitlist", group: "return", status: "live", codeRef: ["backend/app/services/delivery_waitlist.py", "frontend/components/DeliveryWaitlistForm.jsx"] },
  { id: "rescue_bags", group: "return", status: "live", highlight: true, tip: true, flag: () => rescueBagsEnabled(), tile: true, codeRef: ["frontend/components/rescue/RescueSection.jsx", "frontend/components/dashboard/RescueTab.jsx", "frontend/lib/rescue.js"], dashboard: { home: "tools", href: "/producer/dashboard/rescue" }, guide: RESCUE_GUIDE_PATH },
  // MEH-3703: a sub-page of the rescue tab (DASHBOARD_SUBPAGES), so no `dashboard` of its own.
  { id: "rescue_schedule", group: "return", status: "live", tip: true, flag: () => rescueBagsEnabled(), codeRef: ["frontend/components/dashboard/RescueScheduleForm.jsx", "frontend/components/dashboard/RescueRoutineEditor.jsx", "backend/app/services/rescue_schedule.py"] },

  // ── trust ───────────────────────────────────────────────────────────────
  { id: "verified_badge", group: "trust", status: "live", tile: true, codeRef: ["frontend/lib/badges.js", "frontend/app/[locale]/producer/dashboard/edit/cards/LicenseCard.jsx"] },
  { id: "kashrut_verified", group: "trust", status: "live", tile: true, codeRef: ["frontend/app/[locale]/admin/kashrut/page.js", "frontend/lib/badges.js", "frontend/app/[locale]/producer/dashboard/edit/cards/KashrutCard.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/KashrutKitchenField.jsx"] },
  // MEH-4159: organic certificate, olive-oil lab test, Olive Board approval.
  { id: "certificate_badges", group: "trust", status: "live", codeRef: ["frontend/app/[locale]/producer/dashboard/edit/cards/CertBadgesCard.jsx", "frontend/app/[locale]/producer/dashboard/edit/cards/BadgeRequestForm.jsx", "backend/app/services/cert_badges.py", "frontend/lib/badges.js"] },
  { id: "kashrut_supervisor", group: "trust", status: "live", codeRef: ["frontend/app/[locale]/producer/dashboard/edit/cards/CertBadgesCard.jsx", "frontend/components/KashrutSupervision.jsx", "backend/app/services/kashrut_supervision.py"] },
  { id: "editor_pick", group: "trust", status: "live", tile: true, codeRef: ["frontend/lib/featured-producer.js", "frontend/lib/badges.js"] },
  { id: "reservist_diet_tags", group: "trust", status: "live", codeRef: ["frontend/app/[locale]/producer/[id]/components/ProducerHeader.jsx", "frontend/lib/badges.js", "frontend/app/[locale]/producer/dashboard/edit/ReservistOwnedCard.jsx", "frontend/app/[locale]/producer/dashboard/edit/TagsCard.jsx"] },
  { id: "reviews_contacted", group: "trust", status: "live", tile: true, codeRef: ["backend/app/routers/reviews.py", "frontend/components/ReviewsSection.jsx", "frontend/components/ReviewReportMenu.jsx", "frontend/app/[locale]/producer/dashboard/reviews/page.js"], dashboard: { home: "tools", href: "/producer/dashboard/reviews" } },
  { id: "review_request", group: "trust", status: "live", codeRef: ["frontend/components/producer/RequestReviewCard.jsx"] },
  // MEH-4271: customer-praise screenshots, admin-approved, under «עליי».
  { id: "testimonial_screenshots", group: "trust", status: "live", codeRef: ["frontend/components/producer/TestimonialsCard.jsx", "frontend/app/[locale]/producer/[id]/components/TestimonialShots.jsx", "backend/app/routers/testimonials.py"] },

  // ── insights ────────────────────────────────────────────────────────────
  { id: "views", group: "insights", status: "live", tile: true, codeRef: ["frontend/app/[locale]/producer/dashboard/insights/page.js", "backend/app/routers/producer_me.py"] },
  // MEH-4896 (27/12): live tools that were missing from the list (Sapir: «מאשרת אז תוסיף את הכל»).
  { id: "month_summary", group: "insights", status: "live", codeRef: ["frontend/components/dashboard/orders/OrderMonthCard.jsx", "frontend/components/dashboard/ProductCostFields.jsx", "backend/app/services/product_order_month_report.py"] },
  { id: "search_impressions", group: "insights", status: "live", codeRef: ["backend/app/routers/producer_me.py", "frontend/app/[locale]/producer/dashboard/insights/page.js"] },
  { id: "contact_clicks", group: "insights", status: "live", tile: true, codeRef: ["backend/app/routers/producer_me.py", "frontend/app/[locale]/producer/dashboard/insights/page.js"] },
  { id: "favorites_rating", group: "insights", status: "live", codeRef: ["backend/app/routers/producer_me.py"] },
  { id: "top_cities", group: "insights", status: "live", tile: true, codeRef: ["backend/app/routers/producer_me.py", "frontend/app/[locale]/producer/dashboard/insights/page.js"] },
  { id: "demand_cities", group: "insights", status: "live", tile: true, codeRef: ["frontend/app/[locale]/producer/dashboard/insights/page.js"] },
  { id: "drop_point_hosts", group: "insights", status: "live", tip: true, codeRef: ["frontend/app/[locale]/producer/dashboard/insights/page.js", "backend/app/services/delivery_waitlist.py"] },
  { id: "weekly_summary", group: "insights", status: "live", codeRef: ["backend/app/services/weekly_owner_summary.py"] }, // MEH-4506
  { id: "email_alerts", group: "insights", status: "live", codeRef: ["backend/app/services/email.py"] },
  { id: "completeness", group: "insights", status: "live", codeRef: ["frontend/lib/producer-completeness.js", "frontend/components/ProfileCompletenessCard.jsx"] },
];

/**
 * MEH-2885 — WHERE each tool lives in the owner dashboard. A tool with a page
 * under /producer/dashboard carries `dashboard: { home, href }` above: `home`
 * is the tab it hangs off («home» | «edit» | «insights» | «tools»), `href` its
 * landing page. __tests__/DashboardPlacementGuard.test.js checks, against the
 * real files, that every dashboard page is accounted for here, that every
 * entry's page has a link pointing at it, and that it is at most 2 taps from
 * the dashboard home (tab = 1, a link inside a tab = 2).
 *
 * Pages that are not one tool's landing page are listed here, each with why.
 */
export const DASHBOARD_FRAME_PAGES = {
  // The four tabs (DashboardLayoutClient.jsx TABS) — 1 tap, or 0 for home.
  "/producer/dashboard": "tab: overview (home)",
  "/producer/dashboard/edit": "tab: edit",
  "/producer/dashboard/insights": "tab: insights",
  "/producer/dashboard/tools": "tab: tools",
  // MEH-3316: «הזמנות», a fifth tab (ORDERS_TAB), shown only while the server
  // has on-site ordering on. Approved placement 14/11 (option B, with a counter).
  "/producer/dashboard/orders": "tab: orders",
  // MEH-2884: redirect stub to insights, kept for old links.
  "/producer/dashboard/followers": "redirect → insights",
};

/** Forms and print views inside one tool — reached from the tool's own page. */
export const DASHBOARD_SUBPAGES = {
  "/producer/dashboard/events/new": "/producer/dashboard/events",
  "/producer/dashboard/events/[id]/edit": "/producer/dashboard/events",
  "/producer/dashboard/experiences/new": "/producer/dashboard/experiences",
  "/producer/dashboard/experiences/[id]/edit": "/producer/dashboard/experiences",
  "/producer/dashboard/recipes/[id]/edit": "/producer/dashboard/recipes",
  "/producer/dashboard/rescue/counter-card": "/producer/dashboard/rescue",
  // MEH-3703: the weekly bag routine, from the publish card and the strip.
  "/producer/dashboard/rescue/schedule": "/producer/dashboard/rescue",
  // MEH-3749: the print view of the QR card, opened from the «שיתוף» page
  // (that page is the qr_code tool's landing page now).
  "/producer/dashboard/qr-card": "/producer/dashboard/share",
  // MEH-2916: a view of an existing surface (her own business page), not a new
  // tool — so a sub-page entry rather than a registry tool with its own copy.
  // Reached in 1 tap from anywhere in the dashboard: the «צפייה בדף» link in
  // the tab row points here while the business is unapproved.
  "/producer/dashboard/preview": "/producer/dashboard",
  // MEH-3746: the order form as a buyer sees it — a view of the orders tab,
  // reached from the link beside its title.
  "/producer/dashboard/orders/preview": "/producer/dashboard/orders",
  "/producer/dashboard/orders/day": "/producer/dashboard/orders", // MEH-4201: the day sheet
  "/producer/dashboard/orders/new": "/producer/dashboard/orders", // MEH-4200
  "/producer/dashboard/orders/practice": "/producer/dashboard/orders", // MEH-4882
  // MEH-3180: the track of the business once billing starts. Not a tool: the
  // home's «מה ממתין לטיפול» row and the notice email open it while a written
  // notice runs, and nothing links to it before one is sent.
  "/producer/dashboard/billing": "/producer/dashboard",
  // MEH-3200: the «מה חדש» release archive — not a tool, a page about the
  // site itself. Reached from the home's top card and fixed row (1 tap).
  "/producer/dashboard/whats-new": "/producer/dashboard",
};

/**
 * A tool page with NO registry entry yet, and why. Same placement checks as
 * an entry (linked, ≤ 2 taps) — only the registry entry is missing. Adding one
 * is a launch-tier א׳ change: it needs approved he/en copy (workflow.md
 * «Launch tier»), so it is not invented here.
 */
export const DASHBOARD_PAGES_WITHOUT_ENTRY = {};

/**
 * MEH-3416 — every editor file under producer/dashboard/edit/ is either named
 * in some tool's `codeRef` above, or listed here with why it is not a tool.
 * __tests__/BusinessFeaturesRegistry.test.js fails on an editor file that is
 * neither, so a new editor cannot ship without a decision about the tool list.
 * A real new tool does NOT go here: it needs an entry, which needs approved
 * copy (workflow.md «Launch tier» א׳).
 */
export const EDITOR_FILES_WITHOUT_TOOL = {
  "frontend/app/[locale]/producer/dashboard/edit/cards/BusinessNameCard.jsx": "account detail: a name-change request, not a tool",
  "frontend/app/[locale]/producer/dashboard/edit/cards/ViewOnPageLink.jsx": "UI helper: back-link inside a card",
  "frontend/app/[locale]/producer/dashboard/edit/cards/ContactPreview.jsx": "UI helper: live preview inside the contact card (MEH-3999), part of primary_cta",
  "frontend/app/[locale]/producer/dashboard/edit/OrganizerCityCard.jsx": "organizers only, not shown to a business",
  "frontend/app/[locale]/producer/dashboard/edit/cards/KashrutNoneSwitch.jsx": "UI helper: the no-certificate switch inside KashrutCard (MEH-4476); feeds a filter, not a tool of its own",
  "frontend/app/[locale]/producer/dashboard/edit/cards/CardSaveButton.jsx": "UI helper: the save button the edit cards share, with its working and saved states",
  "frontend/app/[locale]/producer/dashboard/edit/ProfileNotReady.jsx": "not an editor: what the page shows while the shop's details load, or when that read failed (MEH-4406)",
};

/** The four cards above the tabs. */
export const HIGHLIGHT_FEATURE_IDS = BUSINESS_FEATURES.filter((f) => f.highlight).map(
  (f) => f.id,
);

/**
 * What /join may render: live + soon, minus anything its flag turns off.
 * 'unverified' is never returned — an entry we cannot point at code for is not
 * something to promise a business.
 */
export function visibleBusinessFeatures() {
  return BUSINESS_FEATURES.filter((feature) => {
    if (feature.status !== "live" && feature.status !== "soon") return false;
    return feature.flag ? feature.flag() === true : true;
  });
}

/** The number in the total line. Derived — never write the count as copy. */
export function countVisibleBusinessFeatures() {
  return visibleBusinessFeatures().length;
}

/**
 * MEH-3723: the dashboard tab that holds a tool, by its landing href — so the
 * «חדש» dot lands on the tab where the new tool actually lives (the Google
 * profile moved from «כלים» to «עריכה»). An href no entry claims stays on «כלים».
 * @param {string} href
 * @returns {string} a tab key: "tools", "edit", "insights", …
 */
export function dashboardTabForHref(href) {
  const feature = BUSINESS_FEATURES.find((f) => f.dashboard?.href === href);
  return feature?.dashboard?.home || "tools";
}
