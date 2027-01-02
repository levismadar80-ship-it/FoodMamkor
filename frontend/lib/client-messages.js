// @ts-check
/**
 * MEH-2233: which message namespaces the ROOT client provider ships.
 *
 * A bare <NextIntlClientProvider> serializes the whole catalog into the RSC
 * payload of every page — 287 KB of JSON at the top of each HTML document,
 * parsed before first paint, on a business page that reads a few dozen keys.
 *
 * ROUTE_SCOPED: read by client components only inside their own routes, which
 * add them back (components/i18n/RouteMessagesProvider.jsx) —
 * /admin, /producer/dashboard, and /register/producer for the one admin
 * subtree its form reuses.
 * SERVER_ONLY: read only through getTranslations() in server pages, which
 * reads the request config directly and never needs the client copy.
 *
 * __tests__/ClientMessagesScope.test.jsx fails when a client component outside
 * those routes starts reading a namespace left out here.
 *
 * MEH-4088: the root set itself is CORE_NAMESPACES, and every other client
 * namespace is added by the route that reads it (ROUTE_NAMESPACES). A new
 * read on a page fails __tests__/RouteMessagesScope.test.jsx, which names
 * the route folder and the namespace to add.
 *
 * MEH-4519: the namespaces in CORE_SUBTREES (auth, join, producer…) reach the
 * root only in part, the keys listed there; a route that reads more of
 * one lists the whole namespace in ROUTE_NAMESPACES.
 */
export const ROUTE_SCOPED_NAMESPACES = ["admin", "dashboard"];
export const SERVER_ONLY_NAMESPACES = [
  "guides",
  "about_business",
  "diet_pages",
  "about_why_local",
  "organizers",
  // MEH-3981: /join/orders, a server page.
  "orders_guide",
  // MEH-4316: /join/rescue and /join/group-buys, server pages.
  "rescue_guide",
  // MEH-4467: the questions under /events and /experiences (HubFaq, a server component).
  "listing_questions",
  "group_buys_guide",
  // MEH-4088: page metadata, the accessibility statement and the region pages
  // are all read through getTranslations() in server files (~4 KB gzipped off
  // every page's payload, measured 02/12).
  "seo",
  "accessibility",
  "region_pages",
  // MEH-4285: the holiday pages, a server page.
  "holiday_pages",
  // MEH-4406: the season hub, a server page.
  "season_page",
  // MEH-2109: the /mcp docs page, a server page.
  "mcp_docs",
  // MEH-4406: the shopper FAQ on /about, rendered by the server HubFaq.
  "shopper_faq",
];

/**
 * MEH-4088: the root provider ships only what the site chrome reads — the
 * root layout, its error / not-found / loading, and everything they import.
 * Each page adds its own namespaces through ROUTE_NAMESPACES below. Before
 * this, every page shipped the whole catalog (~77 KB gzipped on home, most of
 * it read by other pages).
 */
// The global search runs from hub pages too, including its cuisine,
// kosher and category suggestion/filter labels when a user searches the site.
export const CORE_NAMESPACES = [
  "a11y",
  "account",
  "appearance",
  "auth",
  "cart", // MEH-4821: only its title, a link of the site assistant (CORE_SUBTREES)
  "category_names",
  "chat",
  "common",
  "contact_cta",
  "cuisine",
  "error",
  "errors",
  "favorites", // MEH-4785: a guest's heart on any business card (CORE_SUBTREES)
  "filter_axes",
  "filters", // MEH-3080: only its button (CORE_SUBTREES)
  "forms", // MEH-4821: the words of EmailField and PhoneField (CORE_SUBTREES)
  "footer",
  "home",
  "join",
  "kashrut",
  "map", // MEH-4467: only «משלוח לכל הארץ» of the filter (CORE_SUBTREES)
  "map_category_chips",
  "modals",
  "my_orders",
  "nav",
  "opening_hours", // MEH-4300: only its heading (CORE_SUBTREES)
  "place_features", // MEH-4467: only the filter's own words (CORE_SUBTREES)
  "pricing",
  "privacy",
  "producer",
  "producers",
  "search",
  "share",
  "share_page",
  "sweep_tail",
  "terms", // MEH-4815: nothing of it (CORE_SUBTREES); listed so `auth…terms.*` reads stay core
  "terms_business", // nothing of it: the page renders on the server (CORE_SUBTREES)
  "whatsapp", // MEH-4467: one question of the site assistant (CORE_SUBTREES)
];

/**
 * MEH-4088: what each route adds over CORE_NAMESPACES, keyed by its folder
 * under app/[locale] ("/" is the home page). The folder's layout.js provides
 * it (routeMessagesLayout in components/i18n/RouteMessagesProvider.jsx), so
 * the route's loading, error and not-found screens get it too. A nested
 * route lists only what its parent folders do not already provide.
 * __tests__/RouteMessagesScope.test.jsx fails when a route's files read a
 * namespace that neither CORE nor its folders provide, and says which.
 * Long lists go one entry per line: tests/test_one_line_lists_guard.py fails
 * a one-line list over 400 characters.
 */
export const ROUTE_NAMESPACES = {
  "(whats-on)": [
    "badges",
    "common",
    "empty_pages",
    "events",
    "experiences",
    "favorites",
    "filters",
    "home", // DiscoveryEntryRow (MEH-3080)
    "hub_faq",
    "map",
    "product_price",
    "price_unit",
  ],
  "/": [
    "list_view",
    "badges",
    "common",
    "events",
    "experiences",
    "favorites",
    "filters",
    "group_buys",
    "holidays",
    "home",
    "map",
    "opening_hours",
    "order_again",
    "order_status",
    // 22/12/2026: the «היכרות» band shows ProductPrice (price_unit, product_variants).
    "price_unit",
    "process",
    "product_price",
    "product_variants",
    "recipes",
    "recommend",
    "rescue",
    "reviews",
    "stories",
    "surprise", // 02/01/2027: the entry to /surprise
    "trust",
  ],
  "[slug]": [
    "badges",
    "cart",
    "choice_disclosure",
    "common",
    "directory",
    "events",
    "experiences",
    "favorites",
    "filters",
    "forms",
    "gallery",
    "group_buys",
    "handover_choice",
    "map",
    "opening_hours",
    "order_again",
    "order_repeat",
    "partner_stores",
    "phone_verify",
    "place_features", // MEH-4478
    "price_unit",
    "process",
    "product_price",
    "product_price_filter",
    "product_variants",
    "dish_choice", // MEH-4572
    "product_weekdays",
    "recipes",
    "report",
    "rescue",
    "restock",
    "reviews",
    "settings",
    "time_of_day",
    "trust",
    "whatsapp",
    "producer",
    "sweep_tail",
  ],
  // MEH-4088: the recipe page used to inherit the whole business-page set.
  "[slug]/recipes/[recipe_id]": ["events", "product_price", "restock", "product_weekdays", "favorites", "forms", "group_buys", "handover_choice", "opening_hours", "price_unit", "product_variants", "dish_choice", "recipes", "report", "producer"],
  "about": ["about", "about_badges", "badges", "common", "contact", "process", "story", "trust"],
  "about/badges": ["rescue"],
  // MEH-4519: the page imports JOIN_TOOLS_PATH from components/join/JoinBenefits.jsx, which reads `join`.
  "about/for-businesses": ["join"],
  "about/for-businesses/guides/asking-for-reviews": ["google_profile", "settings", "whats_this"],
  "about/for-businesses/guides/business-story": ["google_profile", "settings", "whats_this"],
  "about/for-businesses/guides/customer-messages": ["google_profile", "settings", "whats_this"],
  "about/for-businesses/guides/delivery-days": ["google_profile", "settings", "whats_this"],
  "about/for-businesses/guides/events-workshops": ["google_profile", "settings", "whats_this"],
  "about/for-businesses/guides/getting-found": ["google_profile", "settings", "whats_this"],
  "about/for-businesses/guides/getting-paid": ["google_profile", "settings", "whats_this"],
  "about/for-businesses/guides/product-photography": ["google_profile", "settings", "whats_this"],
  "about/for-businesses/guides/product-pricing": ["forms", "google_profile", "long_wait", "settings", "whats_this"],
  "about/for-businesses/guides/seasonal-calendar": ["google_profile", "settings", "whats_this"],
  // MEH-4519: the page's own guides.self_check keys under a `terms` subtree read as the `terms` namespace to the scope test.
  "about/for-businesses/guides/self-check": ["google_profile", "settings", "terms", "whats_this"],
  "about/for-businesses/guides/whatsapp-replies": ["google_profile", "settings", "whats_this"],
  "account-deleted": ["account_deleted"],
  "cart": ["badges", "cart", "common", "empty_pages", "group_buys", "handover_choice", "home", "map", "opening_hours", "price_unit", "producer", "product_variants", "product_weekdays"],
  "c/[token]": ["auth", "choice_disclosure", "claim", "phone_verify", "social_consent"], // MEH-4370: the WhatsApp-code step
  "claim": ["auth", "choice_disclosure", "claim", "phone_verify", "social_consent"], // MEH-4370: the WhatsApp-code step
  // Owner MCP: the consent page for connecting Claude / ChatGPT.
  "oauth": ["auth", "oauth_authorize"],
  "contact": ["contact", "forms", "registration"],
  // lib/help-topics.js names FAQ paths of these three; the scope test reads a path as a read.
  "help": ["group_buys", "help", "join", "rescue"],
  "delivery-waitlist/host-confirm": ["delivery_waitlist_host_confirm"],
  "delivery-waitlist/unsubscribe": ["delivery_waitlist_unsubscribe"],
  "dev/components": ["common", "group_buys", "process", "rescue", "reviews", "time_of_day"],
  // MEH-4347: the home page with the iPhone viewport readout over it.
  "dev/viewport-home": [
    "badges",
    "common",
    "events",
    "experiences",
    "favorites",
    "filters",
    "group_buys",
    "holidays",
    "home",
    "list_view",
    "map",
    "opening_hours",
    "order_again",
    "order_status",
    "process",
    "price_unit",
    "product_price",
    "product_variants",
    "recipes",
    "recommend",
    "rescue",
    "reviews",
    "stories",
    "surprise",
    "trust",
  ],
  "draft-preview/[token]": [
    "badges",
    "cart",
    "choice_disclosure",
    "common",
    "filters",
    "product_price_filter",
    "directory",
    "draft_preview",
    "events",
    "experiences",
    "favorites",
    "forms",
    "gallery",
    "group_buys",
    "handover_choice",
    "join",
    "map",
    "opening_hours",
    "order_again",
    "order_repeat",
    "partner_stores",
    "phone_verify",
    "place_features", // MEH-4478
    "price_unit",
    "pricing",
    "process",
    "product_price",
    "product_variants",
    "dish_choice", // MEH-4572
    "product_weekdays",
    "recipes",
    "report",
    "rescue",
    "restock",
    "reviews",
    "settings",
    "time_of_day",
    "trust",
    "whatsapp",
    "producer",
    "sweep_tail",
  ],
  "events/[id]": ["badges", "common", "directory", "events", "experiences", "favorites", "forms", "map", "product_price", "registration", "report", "price_unit", "ticket"],
  "experiences/[id]": ["badges", "common", "directory", "events", "experiences", "favorites", "forms", "map", "price_unit", "product_price", "registration", "report", "rescue", "settings", "ticket"],
  "favorites": ["badges", "choice_disclosure", "common", "empty_pages", "events", "experiences", "favorites", "group_buys", "home", "map", "opening_hours", "phone_verify", "process", "product_price", "recipes", "rescue", "trust", "sweep_tail", "price_unit", "product_variants"],
  "freshness/confirm": ["page_freshness", "claim"],
  "holiday-hours/confirm": ["page_freshness", "producer"], // MEH-4568: reuses its «שומרים…»
  "group-buys": ["badges", "common", "empty_pages", "events", "filters", "group_buys", "home", "hub_alert_hint", "hub_faq", "map", "process", "rescue"],
  "group-buys/[id]": ["badges", "ticket", "common", "directory", "experiences", "favorites", "forms", "opening_hours", "order_status", "prepay", "product_price", "report", "settings", "whatsapp", "producer", "price_unit"],
  // MEH-4407: /join/check, the free presence check (a client quiz).
  "join/check": ["join", "long_wait", "presence_check"],
  // MEH-4619: /join/for/<type>, one page per kind of food business.
  "join/for/[type]": ["join_types"],
  "join/pricing": ["process", "rescue"],
  "join/tools": ["business_features", "process", "rescue", "whats_this"],
  "map": ["badges", "choice_disclosure", "common", "favorites", "filters", "group_buys", "home", "list_view", "map", "opening_hours", "phone_verify", "process", "rescue", "producer", "sweep_tail"], // MEH-4622: favorites + phone_verify for the picked card's heart
  "messages": [], // a redirect to /about#faq, draws nothing
  "my-orders": ["choice_disclosure", "common", "forms", "group_buys", "home", "phone_verify", "punch_card", "rescue"],
  "newsletter/confirm": ["newsletter_confirm", "newsletter_unsubscribe"],
  "order-destinations/verify": ["order_destination_verify", "newsletter_unsubscribe"],
  "newsletter/unsubscribe": ["newsletter_unsubscribe"],
  "order/handover": ["common", "map", "order_handover", "order_status"], // MEH-4232
  "order/[id]": ["choice_disclosure", "common", "directory", "events", "favorites", "group_buys", "handover_choice", "map", "opening_hours", "order_again", "order_repeat", "order_status", "phone_verify", "prepay", "process", "product_weekdays", "punch_card", "rescue", "producer", "sweep_tail"],
  "organizers/[slug]": ["badges", "common", "events", "experiences", "favorites", "gallery", "group_buys", "handover_choice", "opening_hours", "product_price", "producer", "price_unit"],
  "owner-invite": ["auth", "forms", "owner_invite"],
  "producer/[id]": [
    "badges",
    "cart",
    "choice_disclosure",
    "common",
    "directory",
    "events",
    "experiences",
    "favorites",
    "filters",
    "forms",
    "gallery",
    "group_buys",
    "handover_choice",
    "map",
    "opening_hours",
    "order_again",
    "order_repeat",
    "partner_stores",
    "phone_verify",
    "place_features", // MEH-4478
    "price_unit",
    "process",
    "product_price",
    "product_price_filter",
    "product_variants",
    "dish_choice", // MEH-4572
    "product_weekdays",
    "recipes",
    "report",
    "rescue",
    "restock",
    "reviews",
    "settings",
    "time_of_day",
    "trust",
    "whatsapp",
    "producer",
    "sweep_tail",
  ],
  "producers": ["badges", "cart", "common", "filters", "group_buys", "home", "list_view", "map", "opening_hours", "price_unit", "product_price_filter", "product_variants", "trust"],
  // MEH-4285: the holiday page's name, heading and tagline (server-read, but
  // its loading / not-found screens sit under the same layout).
  "producers/holiday": ["holidays"],
  // MEH-4406: the season hub; RecipeCard reads `recipes`, the page `holidays`.
  "producers/season": ["holidays", "recipes"],
  "recommend": ["common", "contact", "contact_fields", "home", "join", "recommend", "reviews", "whats_this", "producer", "sweep_tail"],
  "register": ["auth", "forms"],
  "register/organizer": ["badges", "long_wait", "map", "market_stands", "partner_stores", "screenshot_import", "social_consent"],
  "register/producer": ["badges", "long_wait", "map", "market_stands", "partner_stores", "screenshot_import", "social_consent"],
  "registration/[token]": ["common", "experiences", "registration"],
  "rescue": ["badges", "common", "empty_pages", "events", "filters", "group_buys", "home", "hub_alert_hint", "hub_faq", "map", "process", "rescue"],
  "rescue/[offerId]": ["badges", "ticket", "directory", "map", "order_status", "prepay", "reviews", "settings", "producer", "sweep_tail"],
  "reset-password": ["auth", "forms"],
  "settings": ["auth", "choice_disclosure", "common", "forms", "settings"],
  "staff-invite": ["staff_invite"],
  "stories/[slug]": [
    "badges",
    "common",
    "google_profile",
    "group_buys",
    "map",
    "opening_hours",
    "price_unit",
    "product_variants",
    "rescue",
    "settings",
    "stories",
    "trust",
    "whats_this",
  ],
  "surprise": ["common", "events", "filters", "home", "experiences", "map", "price_unit", "product_price", "product_variants", "surprise"],
  "unsubscribe/cart-reminders": ["cart_reminder_unsubscribe", "weekly_summary_unsubscribe"],
  "unsubscribe/order-copies": ["order_copies_unsubscribe", "weekly_summary_unsubscribe"],
  "unsubscribe/weekly": ["weekly_summary_unsubscribe"],
  "unsubscribe/owner": ["owner_email_unsubscribe", "weekly_summary_unsubscribe"],
  "v/[token]": [
    "badges",
    "cart",
    "choice_disclosure",
    "common",
    "filters",
    "product_price_filter",
    "directory",
    "draft_preview",
    "events",
    "experiences",
    "favorites",
    "forms",
    "gallery",
    "group_buys",
    "handover_choice",
    "join",
    "map",
    "opening_hours",
    "order_again",
    "order_repeat",
    "partner_stores",
    "phone_verify",
    "place_features", // MEH-4478
    "price_unit",
    "pricing",
    "process",
    "product_price",
    "product_variants",
    "dish_choice", // MEH-4572
    "product_weekdays",
    "recipes",
    "report",
    "rescue",
    "restock",
    "reviews",
    "settings",
    "time_of_day",
    "trust",
    "whatsapp",
    "producer",
    "sweep_tail",
  ],
  // MEH-4519: the sign-in and /join pages read all of `auth` / `join`, which
  // the root ships only in part (CORE_SUBTREES).
  "forgot-password": ["auth", "forms"],
  // MEH-4619: the live demo product card (SearchProductCard) reads `cart`, `price_unit`, `product_variants`; JoinTypeLinks reads `join_types`.
  "join": ["join", "cart", "join_types", "price_unit", "product_variants"],
  login: ["auth", "forms"],
  "verify-email": ["auth", "common"],
};

/**
 * MEH-4519: core namespaces the site chrome reads only a few subtrees of. The
 * root provider ships just these subtrees (the sign-up privacy link, the
 * collection notice, the verify banner…); a route that reads anything else in
 * the namespace lists the namespace in ROUTE_NAMESPACES and gets all of it
 * (the merge is shallow, so the route's copy replaces the root's partial one).
 * MEH-3080 adds common and home for the header search sheet; search and
 * category_names (HeroSearch, ~2 KB) ship whole.
 * Measured 09/12 on the home page: auth 22 KB, privacy 18 KB, terms 15 KB and
 * join 8 KB of raw JSON were sent with every page for ~6 KB of keys.
 * __tests__/RouteMessagesScope.test.jsx counts a read inside these subtrees as
 * core, and any other read of the namespace as the route's own.
 * @type {Record<string, string[]>}
 */
export const CORE_SUBTREES = {
  auth: ["again", "login", "oauth", "passkey", "register.consumer.oauth_divider", "register.consumer.terms", "toasts", "verify"],
  cart: ["title"], // MEH-4821: a link of the site assistant (lib/site-pages.js)
  // MEH-3080: the header's search sheet (HeaderSearchSheet) is on every page.
  // breadcrumb: /categories draws the trail with no layout of its own.
  // skeleton: the search field's waiting rows (HeroSearch) come from Skeleton.jsx.
  common: ["aria.close", "breadcrumb", "discover_nearby", "optional_suffix", "signup_note", "skeleton"],
  // MEH-4785: what a guest's heart says (lib/use-guest-heart.js); it sits on
  // every business card, so on almost every page. ~1 KB of raw JSON.
  favorites: ["button", "guest"],
  // MEH-3080: the word on the header's «סינון» button at the wide sizes. The
  // discovery routes list all of `filters` for the panel itself.
  filters: ["button"],
  // MEH-4821: ui/EmailField and ui/PhoneField, in windows that open on any page.
  forms: ["email_label", "phone_label", "missing.email", "missing.email_invalid", "missing.password", "missing.phone"],
  home: [
    "hero.search_area_label", "search", "producers.delivery_any_destination",
    "location",
    // The day words are read by the home, list and map filter rows. Keep the
    // one label available without shipping the whole home catalog to map.
    "producers.days_chip_more",
    "seasonal.heading", // MEH-4821: the season page, as the site assistant names it
    "whats_on.type", // the kind of an offer in the search (SearchOffers)
  ],
  join: ["closing.question", "cta", "draft.title", "faq.a_cost", "guide_link"],
  // MEH-4467: «משלוח לכל הארץ» of the «סינון» panel, the business card's own words.
  map: ["producer_card.fulfillment.delivery_nationwide"],
  // MEH-4300: the header's search on a business page (BusinessQuickFind) is
  // drawn above that page's own messages; it names the opening hours.
  opening_hours: ["heading"],
  // MEH-4467: «כניסה נגישה» of the «סינון» panel (labelKey, lib/filter-taxonomy.js).
  place_features: ["items.accessible_entrance"],
  privacy: ["collection_notice"],
  // MEH-4519 (22/12): what a business card reads (ProducerCard and its lines),
  // on almost every page. The business page's own ~6 KB (gzipped) of tabs,
  // order sheet and forms goes only to the routes that list `producer`.
  producer: [
    "badge",
    "badge_row",
    "card",
    "extra_hours",
    "offer",
    "detail.header.review_count",
    "detail.header.status",
    // OrderStepper on a product card (/join, search results): 0.5 KB gzipped,
    // against 8 KB for the whole of `producer` on those two routes.
    "detail.order_cart",
    "detail.order_sheet.close",
    "detail.sections.group_buys",
    "detail.sections.products.diet", // «טבעוני» on a swipe card (/surprise): five words
    "detail.sections.products.search_clear", // MEH-4300: BusinessQuickFind in the header
  ],
  // The site layout, and the account menu (lib/nav-registry.js).
  // «ביטול» closes the phone's search screen, which opens on every page.
  sweep_tail: ["layout", "event_new.crumb_dashboard", "event_new.cancel"],
  // The terms pages render on the server; no client file reads either.
  terms: [],
  terms_business: [],
  // The footer link and the help topics (lib/help-topics.js). The price page
  // itself renders on the server; the dashboard gets the whole namespace.
  pricing: ["link_footer", "link_full"],
  // MEH-4467: «איך מזמינים?», offered by the site assistant (lib/site-chat-prompts.js).
  whatsapp: ["question_chips.ordering_q"],
};

/** @param {any} tree @param {string[]} paths */
function pickSubtrees(tree, paths) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const dotted of paths) {
    const keys = dotted.split(".");
    let from = tree;
    let to = out;
    for (const [i, k] of keys.entries()) {
      if (!from || typeof from !== "object" || !(k in from)) break;
      if (i === keys.length - 1) to[k] = from[k];
      else {
        to[k] = to[k] && typeof to[k] === "object" ? to[k] : {};
        to = to[k];
        from = from[k];
      }
    }
  }
  return out;
}

const OMITTED = new Set([...ROUTE_SCOPED_NAMESPACES, ...SERVER_ONLY_NAMESPACES]);

/** @param {Record<string, any>} messages @param {string[]} namespaces */
function pickNamespaces(messages, namespaces) {
  return Object.fromEntries(namespaces.filter((ns) => ns in messages).map((ns) => [ns, messages[ns]]));
}

/** What the root provider ships to every page (MEH-4088: CORE only). */
export function rootClientMessages(messages) {
  const picked = pickNamespaces(messages, CORE_NAMESPACES);
  for (const [ns, paths] of Object.entries(CORE_SUBTREES)) {
    if (ns in picked) picked[ns] = pickSubtrees(picked[ns], paths);
  }
  return picked;
}

/**
 * What /admin and /producer/dashboard add over the root set: every namespace
 * a client may read (MEH-4088: the owner and admin screens reuse public
 * components, so they get the whole client catalog, as before).
 */
export function routeScopedMessages(messages) {
  // MEH-4519: a partly-shipped core namespace comes whole here.
  const core = new Set(CORE_NAMESPACES.filter((ns) => !(ns in CORE_SUBTREES)));
  return pickNamespaces(messages, Object.keys(messages).filter((ns) => !core.has(ns) && !SERVER_ONLY_NAMESPACES.includes(ns)));
}

/**
 * The business page and its previews show a customer nothing of the owner's
 * screens: the rescue and group-buys dashboard strings and all of the settings
 * namespace but the product form (the allergen names, ProductFacts.jsx). Of
 * the price page only the draft preview's own lines (DraftPreviewClient.jsx).
 * __tests__/RouteMessagesScope.test.jsx fails when a file those routes reach
 * reads one of these.
 */
export const CUSTOMER_PAGE_ROUTES = ["[slug]", "producer/[id]", "v/[token]", "draft-preview/[token]"];
export const CUSTOMER_PAGE_OMITS = { group_buys: ["dashboard"], rescue: ["dashboard"] };
export const CUSTOMER_PAGE_KEEPS = {
  pricing: ["link_footer", "link_full", "preview"],
  settings: ["products.form"],
};

/**
 * MEH-4467: the parts of a big namespace the home page and the listing pages
 * read. A whole namespace also carries the offer page, the owner's forms and
 * the order page: 21 KB gzipped of the home page's own HTML (28/12/2026).
 * A key read outside a kept part fails RouteMessagesScope.test.jsx.
 * @type {Record<string, Record<string, string[]>>}
 */
export const ROUTE_KEEPS = {
  "/": {
    experiences: ["detail", "new"],
    favorites: ["button", "guest"],
    group_buys: ["delivery", "friday_delivery", "holiday_banner", "list"],
    map: ["applied", "chip_scroll", "errors", "filter", "homepage_mini", "producer_card"],
    order_status: ["when_day", "when_delivery", "when_pickup_no_address", "when_shipping"],
    recipes: ["card"],
    rescue: ["home", "reason", "row"],
    reviews: ["invite_later", "invite_title", "write_cta"],
    surprise: ["home_line", "title"],
  },
  surprise: {
    experiences: ["detail"],
    // The quiz «התאמה אישית» (PersonalMatchSheet) brings the next two.
    filters: ["sheet"],
    map: ["producer_card"],
    home: ["producers", "whats_on"],
  },
  producers: {
    group_buys: ["delivery"],
    map: ["applied", "chip_scroll", "client", "errors", "filter", "producer_card"],
  },
  // MEH-4467: the note a member wrote, in the order page's words (GroupBuyMemberPanel).
  // MEH-4821: and the card with the pickup code (PickupPass), the same on a surprise bag.
  "group-buys/[id]": { order_status: ["code", "my_note", "share"] },
  "rescue/[offerId]": { order_status: ["code"] },
  // MEH-4467: the allergens block (AllergenSection) and the allergen names.
  "experiences/[id]": { rescue: ["section"], settings: ["products"] },
};

/** @param {string} route @param {Record<string, any>} picked */
function trimForRoute(route, picked) {
  for (const [ns, paths] of Object.entries(ROUTE_KEEPS[route] ?? {})) {
    if (ns in picked) picked[ns] = pickSubtrees(picked[ns], paths);
  }
  if (!CUSTOMER_PAGE_ROUTES.includes(route)) return picked;
  for (const [ns, keys] of Object.entries(CUSTOMER_PAGE_OMITS)) {
    if (ns in picked) picked[ns] = Object.fromEntries(Object.entries(picked[ns]).filter(([k]) => !keys.includes(k)));
  }
  for (const [ns, paths] of Object.entries(CUSTOMER_PAGE_KEEPS)) {
    if (ns in picked) picked[ns] = pickSubtrees(picked[ns], paths);
  }
  return picked;
}

/**
 * MEH-4088: the pick for one route's own namespaces (ROUTE_NAMESPACES).
 * An unknown route throws at render, so a typo fails the build, not a page.
 * @param {string} route
 */
export function routeMessages(route) {
  const namespaces = ROUTE_NAMESPACES[/** @type {keyof typeof ROUTE_NAMESPACES} */ (route)];
  if (!namespaces) throw new Error(`routeMessages: no ROUTE_NAMESPACES entry for "${route}"`);
  // MEH-4088: what the page mounts itself stays out of the layout's segment.
  const own = new Set(PAGE_NAMESPACES[route] ?? []);
  const layout = namespaces.filter((ns) => !own.has(ns));
  return (/** @type {Record<string, any>} */ messages) => trimForRoute(route, pickNamespaces(messages, layout));
}

/**
 * MEH-4088: what the business page's folder layout still provides — what its
 * loading.js and not-found read beyond CORE. RouteMessagesScope.test.jsx
 * names any gap. «common» (~0.3 KB gzipped) is read by the page frame
 * [slug]/loading.js (MEH-3983), which renders above the page and so never
 * sees the page's own messages. The recipe page under it has its own layout
 * and entry.
 */
const SLUG_LAYOUT_NAMESPACES = ["common"];

/**
 * MEH-4088: namespaces a route's PAGE provides itself, inside its per-request
 * part, instead of its folder layout. A folder layout is one segment that
 * Next prefetches for every card linking into the route — on /producers the
 * business page's layout (~32 KB gzipped of messages, identical for every
 * business) was fetched three times on each load, racing itself, and once
 * more on home. In the page, the messages travel with the business page
 * itself: once per visit, never on a card's prefetch.
 * Every entry here is also in ROUTE_NAMESPACES[route] (the list of what the
 * route reads); the layout provides the rest — what its loading, not-found
 * and nested routes read. __tests__/RouteMessagesScope.test.jsx checks both
 * halves and that the page mounts the provider after it awaits its params.
 * @type {Record<string, string[]>}
 */
export const PAGE_NAMESPACES = {
  "[slug]": ROUTE_NAMESPACES["[slug]"].filter((ns) => !SLUG_LAYOUT_NAMESPACES.includes(ns)),
};

/**
 * MEH-4088: the pick a route's page mounts itself (PAGE_NAMESPACES).
 * @param {string} route
 */
export function routePageMessages(route) {
  const namespaces = PAGE_NAMESPACES[route];
  if (!namespaces) throw new Error(`routePageMessages: no PAGE_NAMESPACES entry for "${route}"`);
  return (/** @type {Record<string, any>} */ messages) => trimForRoute(route, pickNamespaces(messages, namespaces));
}

/** What /register/producer adds: the admin form-field labels its form reuses. */
export function registerProducerMessages(messages) {
  return { admin: { producers: { form: { fields: messages.admin.producers.form.fields } } } };
}

/**
 * MEH-4088: everything a page under `route` has on the client — the root set plus
 * every ROUTE_NAMESPACES entry of the route's folder and its parents. For
 * tests that render a page's client tree with the messages it really gets.
 * @param {string} route  "/" for home, else the folder under app/[locale]
 * @param {Record<string, any>} messages
 */
export function clientMessagesFor(route, messages) {
  const parts = route === "/" ? ["/"] : route.split("/").map((_, i, all) => all.slice(0, i + 1).join("/"));
  const extra = parts.flatMap((k) => ROUTE_NAMESPACES[/** @type {keyof typeof ROUTE_NAMESPACES} */ (k)] ?? []);
  const trimmed = trimForRoute(route, pickNamespaces(messages, extra));
  return { ...rootClientMessages(messages), ...trimmed };
}
