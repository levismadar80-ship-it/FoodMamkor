// @ts-check
/**
 * Module:   lib/whats-new
 * Purpose:  The «מה חדש» release list for business owners (MEH-3200): which
 *           versions have news for businesses, how many lines each has, which
 *           area and tool each line belongs to, and whether the owner has
 *           already seen the newest one.
 * Touches:  nothing — pure data and helpers. The seen key is read and written
 *           in hooks/useWhatsNew.js.
 * Does NOT: hold the text. Each line lives in messages/{he,en}.json under
 *           dashboard.producer.whats_new.releases.<key>.i0…iN, so the i18n
 *           tooling sees it and he/en stay in step (WhatsNew.test.jsx).
 * Related:  components/producer/WhatsNewCard.jsx (top of the dashboard home),
 *           components/producer/WhatsNewUpdates.jsx (one update, one month),
 *           components/producer/WhatsNewRow.jsx (fixed row above «צריכים עזרה?»),
 *           app/[locale]/producer/dashboard/whats-new/page.js (the archive),
 *           scripts/checks/whats-new-release-guard.sh (a release PR to main
 *           needs an entry newer than the last tag), docs/release/whats-new.md.
 * History:  MEH-3200 (creation, placement א׳+ג׳ and copy approved by Sapir 14/11) ·
 *           MEH-4467 (areas, links and titles; the archive was a 6,900 px wall
 *           of text on a phone. Mockup approved by Sapir 23/12).
 *
 * HOW AN ENTRY IS ADDED — at release time Claude lists the PRs merged since the
 * last tag whose body declares Launch tier א׳ or ב׳ (workflow.md «Launch tier»),
 * drafts 2–3 lines, Sapir approves them word for word, and they land here plus
 * in both message files, with an area per line and a title for the lines that
 * stand open (docs/release/whats-new.md step 4). A release with nothing for businesses still gets an
 * entry, with `items: 0`: the guard then passes and nothing is shown.
 */

import { israelToday } from "@/lib/israel-date";
import { rescueBagsEnabled } from "@/lib/rescue";

/** Where an update link goes. Its label: labelKey("links", id). */
export const UPDATE_LINKS = {
  orders: "/producer/dashboard/orders",
  order_customers: "/producer/dashboard/orders?tab=customers",
  punch_card: "/producer/dashboard/punch-card",
  products: "/producer/dashboard/edit#products",
  delivery: "/producer/dashboard/edit#delivery",
  events: "/producer/dashboard/events",
  experiences: "/producer/dashboard/experiences",
  rescue: "/producer/dashboard/rescue",
  group_buys: "/producer/dashboard/group-buys",
  page: "/producer/dashboard/edit",
  reviews: "/producer/dashboard/reviews",
  insights: "/producer/dashboard/insights",
  dashboard: "/producer/dashboard",
  payment: "/producer/dashboard/edit#payment-info",
  staff: "/producer/dashboard/tools#staff",
  offer: "/producer/dashboard/offer",
  share: "/producer/dashboard/share",
};

/**
 * The areas an update can belong to, in the order a month shows them, each
 * with its links. The name: labelKey("areas", id).
 */
export const WHATS_NEW_AREAS = {
  orders: ["orders"],
  products: ["products"],
  delivery: ["delivery"],
  events: ["events", "experiences"],
  deals: ["rescue", "group_buys"],
  page: ["page"],
  reviews: ["reviews"],
  insights: ["insights"],
  dashboard: ["dashboard"],
};

/**
 * Names the dashboard already shows elsewhere: the message key under
 * dashboard.producer, so a menu item and its update never drift apart.
 * @type {{ areas: Record<string, string>, links: Record<string, string> }}
 */
const SHARED_LABELS = {
  areas: { orders: "nav.orders", delivery: "delivery.heading", reviews: "quick_links.reviews.title" },
  links: { orders: "orders.preview_fix_link", page: "analytics.suggestions.search_few_clicks.action" },
};

/**
 * The message key of an area or a link, under dashboard.producer.
 * @param {"areas" | "links"} kind
 * @param {string} id
 */
export const labelKey = (kind, id) => SHARED_LABELS[kind][id] ?? `whats_new.${kind}.${id}`;

/** How many updates stand open with a title; the rest fold under their month. */
export const TOP_UPDATES = 3;

/** @typedef {keyof typeof WHATS_NEW_AREAS} WhatsNewArea */

/**
 * @typedef {{ version: string, key: string, date: string, items: number, areas?: WhatsNewArea[], links?: Record<number, string[]>, tools?: string[] }} WhatsNewRelease
 *   version — the release tag without the «v» ("1.5.1").
 *   key     — the messages key under whats_new.releases ("v1_5_1").
 *   date    — release day, YYYY-MM-DD (shown as month + year).
 *   items   — how many lines (i0…) the release has; 0 = nothing for businesses.
 *   areas   — one area per line, in line order (WHATS_NEW_AREAS). The archive
 *             groups the older lines by it and links each group to its tools.
 *   links   — optional: line index → link ids (UPDATE_LINKS), when a line's
 *             tool is more specific than its area's links.
 *   tools   — optional: dashboard hrefs of tools this release ADDS. Each gets a
 *             «חדש» pill on its «כלים» tile, and the tab a dot, for
 *             NEW_TOOL_DAYS after `date` (MEH-3200 part 2).
 */

/** Newest first. @type {WhatsNewRelease[]} */
export const WHATS_NEW_RELEASES = [
  // 1.5.58 (2/1), PR 8778: i0 the pickup address only a confirmed buyer gets,
  // i1 the count of waiting orders on every page. Under Sapir's approval of 2/1 15:37.
  { version: "1.5.58", key: "v1_5_58", date: "2027-01-02", items: 2, areas: ["page", "dashboard"] },
  // 1.5.57 (2/1), PR 8770: i0 prep marks on "what to prepare", i1 products from
  // an Excel file and the daily sheet read, i2 the email about an unmarked order.
  { version: "1.5.57", key: "v1_5_57", date: "2027-01-02", items: 3, areas: ["orders", "products", "orders"] },
  // 1.5.56 (1/1): i0 one price change for several products (PR 8640), i1 the
  // story designs (PR 8398), i2 cart_reminder, the line of
  // docs/release/whats-new-pending.md (PR 8720), moved here.
  { version: "1.5.56", key: "v1_5_56", date: "2027-01-01", items: 3, areas: ["products", "page", "orders"], links: { 1: ["share"] } },
  // 1.5.55 (31/12): i0 a product started from an existing one (PR 8638),
  // i1 the wording suggestion (PR 8644).
  // Wording approved by Sapir on 30/12.
  { version: "1.5.55", key: "v1_5_55", date: "2026-12-31", items: 2, areas: ["products", "page"] },
  // 1.5.54 (29/12): the two joined PRs (8300, 8337) and the small ones after
  // them. i0 punch_card, i1 product_discounts, i2 month_summary,
  // i3 order_customers, i4 page_fill, i5 orders_from_ai: the lines of
  // docs/release/whats-new-pending.md, moved here; i2 without its
  // first words, which its title now says. Titles and English: 29/12.
  { version: "1.5.54", key: "v1_5_54", date: "2026-12-29", items: 6, areas: ["orders", "products", "orders", "orders", "page", "dashboard"], links: { 0: ["punch_card"], 3: ["order_customers"] }, tools: ["/producer/dashboard/punch-card"] },
  { version: "1.5.53", key: "v1_5_53", date: "2026-12-28", items: 2, areas: ["page", "orders"] },
  // 1.5.51 (26/12): i0 certificate_badges, i1 faq_answers, i2 primary_cta
  // (TikTok). Wording approved by Sapir word for word on 25/12; the English
  // lines are the release thread's translation.
  // 1.5.52 (28/12): PRs 8046, 8164, 8177 and 8181. The two pending lines
  // (kashrut_supervisor, standing_orders) moved to 1.5.53.
  { version: "1.5.52", key: "v1_5_52", date: "2026-12-28", items: 0 },
  { version: "1.5.51", key: "v1_5_51", date: "2026-12-26", items: 3, areas: ["page", "page", "page"] },
  // 1.5.50 (23/12): merge trains 26 to 31. i0 experiences: the line of
  // docs/release/whats-new-pending.md, moved here verbatim. The English line
  // is the release thread's translation.
  { version: "1.5.50", key: "v1_5_50", date: "2026-12-23", items: 1, areas: ["events"] },
  // 1.5.49 (21/12): the nine lines held from 1.5.48 (docs/release/whats-new-held.md,
  // now deleted), shipped under Sapir's 21/12 06:54 approval («מאשרת את מה
  // שתחליט»): i0 prepay_deposit, i1 staff_accounts, i2 partner_stores,
  // i3 standing_orders, i4 restock_alerts, i5 weekly_summary, i6–i8
  // product_orders. The English lines are the release thread's translation.
  // i9 product_details: Wolt import wording approved by Sapir on 21/12.
  // i10 delivery_areas, i11 products, i12 product_orders: the lines of
  // docs/release/whats-new-pending.md, moved here verbatim on 22/12.
  { version: "1.5.49", key: "v1_5_49", date: "2026-12-22", items: 13, areas: ["page", "orders", "page", "orders", "products", "insights", "orders", "orders", "delivery", "products", "page", "products", "delivery"], links: { 0: ["payment"], 1: ["staff"], 8: ["orders"], 10: ["delivery"], 12: ["orders"] } },
  // 1.5.48 (21/12): everything merged to staging between 12/12 and 21/12
  // (the Mergify queue). The eight pending lines were not approved in time
  // for the 10:00 release, so they moved to docs/release/whats-new-held.md
  // and wait for the next release; items: 0.
  { version: "1.5.48", key: "v1_5_48", date: "2026-12-21", items: 0 },
  // 1.5.47 (12/12): merge trains 10 and 11 (#6412): order destinations, dish
  // add-ons and serving hours, SEO fixes, «עדכונים מבית העסק», insights, the
  // dashboard at 390 and the home first screen, with their additive
  // migrations. The four lines of docs/release/whats-new-pending.md moved
  // here verbatim (i0–i2 product_orders, i3 posts), under Sapir's 11/12
  // 18:24 approval of all wording for this release («מאשרת גם את כל
  // הניסוחים וכל מה שצריך כדי שהיא תעלה»). The English lines are the
  // release thread's translation.
  { version: "1.5.47", key: "v1_5_47", date: "2026-12-12", items: 6, areas: ["products", "orders", "products", "page", "products", "orders"], links: { 3: ["offer"] } },
  // 1.5.46 (12/12): focused patch release with #6372, which avoids repeating
  // the «משלוח» category when a city is selected. No new business tool or
  // owner-facing workflow; the pending list is empty, so items: 0.
  { version: "1.5.46", key: "v1_5_46", date: "2026-12-12", items: 0 },
  // 1.5.45 (11/12): merge train 9: the AI-assistants links in the footer,
  // the reservation link, order-sheet fixes, the owner-email and admin
  // phone fixes and the CI and flake fixes of train 9, with one additive
  // migration. The pending list was empty, so items: 0. Release branch
  // feature/meh-3200-release-1-5-45.
  { version: "1.5.45", key: "v1_5_45", date: "2026-12-11", items: 0 },
  // 1.5.44 (11/12): merge train 8: «שעות נוספות» (MEH-4563), «נפתח בקרוב»
  // and «סגור זמנית» (MEH-4571), photos on reviews (MEH-3034), testimonial
  // screenshots, pricing by weight and by pack (MEH-4124), the business
  // card states pass and the ntor order features, with their migrations
  // chained in one line. The three pending lines moved here (i0 hours, i1
  // vacation_mode, i2 testimonial_screenshots), checked with
  // hebrew-content-writer and clarify. Release branch
  // feature/meh-3200-release-1-5-44.
  { version: "1.5.44", key: "v1_5_44", date: "2026-12-11", items: 3, areas: ["page", "page", "reviews"] },
  // 1.5.43 (11/12): merge train 7: the dashboard «שיתוף» tab (link and QR,
  // ready posts, reviews), one hours table and an «עוד» row on the business
  // page, menu sizes as variants and Hebrew number words in AI fill
  // (MEH-4554), /llms-full.txt and cursor paging for agents (MEH-4556,
  // MEH-4548), the API versioning policy (MEH-4552), cold reads of the
  // Hebrew copy and the guides' jump row. The pending list was empty, so
  // items: 0. Release branch feature/meh-3200-release-1-5-43.
  { version: "1.5.43", key: "v1_5_43", date: "2026-12-11", items: 0 },
  // 1.5.42 (11/12): merge train 6: the brand-post consent and social_posts
  // queue (MEH-3325..3327), the admin MCP server's read tools, agent API
  // headers, paging, ETag and problem documents (MEH-2109), privacy text,
  // pilot fixes (MEH-4540..4544) and admin phone fixes. The pending list
  // was empty, so items: 0. Release PR #6344.
  { version: "1.5.42", key: "v1_5_42", date: "2026-12-11", items: 0 },
  // 1.5.41 (10/12): merge trains 4 and 5: the order card, order search,
  // product photos on order lines and free items in a manual order
  // (MEH-4518), one /board read for the orders tab, Intl formatter caching
  // (#6246), the 500 ms progress-bar delay (MEH-4167), privacy text,
  // design passes and flake fixes. The pending list was empty (each tool PR
  // carried its own Whats-new line), so items: 0.
  { version: "1.5.41", key: "v1_5_41", date: "2026-12-10", items: 0 },
  // 1.5.40 (10/12): merge trains 2 and 3: «הנחת כמות» on group buys
  // (MEH-4446, the one pending line, written and checked in its PR), the
  // questions customers ask per category (MEH-4463), the agent discovery
  // page (MEH-2109), staged migrations, flake fixes, and more. The group-buy
  // tiers line left in the pending list already shipped as 1.5.38 i0.
  { version: "1.5.40", key: "v1_5_40", date: "2026-12-10", items: 1, areas: ["deals"], links: { 0: ["group_buys"] } },
  // 1.5.39 (09/12): hotfix — /join/pricing leads with the free page and says
  // orders through the site are optional (MEH-4505, copy of #6196). Nothing
  // new for businesses to learn, so no lines.
  { version: "1.5.39", key: "v1_5_39", date: "2026-12-09", items: 0 },
  // 1.5.38 (09/12): group-buy price tiers form and public block (MEH-4430),
  // six more price units and «מחיר בפנייה» on workshops and events (MEH-4423),
  // custom requests reach the business on WhatsApp, the Sentry bundle diet,
  // and more. Lines reviewed by Fable with hebrew-content-writer + clarify and
  // an owner cold read, under Sapir's night rule 09/12 00:39.
  { version: "1.5.38", key: "v1_5_38", date: "2026-12-09", items: 2, areas: ["deals", "products"], links: { 0: ["group_buys"] } },
  // 1.5.37 (07/12): merge train 9: custom order requests (MEH-4389/4390, one
  // line, approved by Sapir word for word 07/12 21:28 UTC), «סגנון מטבח»
  // (MEH-4368), home category tiles and sticky bar (MEH-3080), agent discovery
  // files and MCP Apps cards (MEH-2109), the monthly email comparison
  // (MEH-4404), and more. Line i1 (night train 8/12): group-buy joins in
  // «תובנות» (MEH-4413), written under Sapir's night rule 8/12 00:45.
  { version: "1.5.37", key: "v1_5_37", date: "2026-12-08", items: 2, areas: ["orders", "insights"] },
  // 1.5.36 (06/12): merge train 7 (#5944): the owner orders page in four tabs
  // (MEH-4375), the «התאמה אישית» quiz and allergen-free filter (MEH-4360),
  // the appearance picker (MEH-4358), a misspelt search word corrected
  // (MEH-1665), kashrut level and dairy filters on the API (MEH-4372), emails
  // without emoji or «!» (MEH-4359), plus the header that stays still on
  // scroll (#5952), and merge train 8: meaning-based search fallback
  // (MEH-4369), the /v/ link that also claims a draft (MEH-4370), English
  // logo and site name on /en (MEH-4380), the kashrut filter UI (MEH-4379),
  // pricing calculator v2 and its AI helper (MEH-4124), and more. Each PR
  // declared «Whats-new: none» or tier ג׳ and the pending list is empty, so
  // items: 0.
  { version: "1.5.36", key: "v1_5_36", date: "2026-12-06", items: 0 },
  // 1.5.35 (06/12): the owner and customer MCP servers on the official SDK,
  // the customer one behind MCP_CUSTOMER_ENABLED (off) (MEH-2109), the light
  // admin sidebar, /join explainer pages for surprise bags and group buys
  // (MEH-4316), the business name on the bag counter card (MEH-4314) and the
  // logo beside a bag's photo (MEH-4340), the footer language switch, page
  // load jumps fixed (home shelf, business hero, hub top), «עדיין נכון» on
  // vacation_mode (#5808) and a staff member leaving a team (#5807). Each PR
  // declared «Whats-new: none» (no tool went live) and the pending list is
  // empty, so items: 0.
  { version: "1.5.35", key: "v1_5_35", date: "2026-12-06", items: 0 },
  // 1.5.34 (04/12): «מתוצרת» links a shop's product to the business that makes
  // it (#5751) and «אולי מבית:» suggests it before the page goes live (#5756,
  // nightly scan in the admin digest #5759), the five ?from= tags kept
  // (#5754), the public read-only MCP server (#5760). Three lines for
  // businesses, moved from docs/release/whats-new-pending.md (delivery days,
  // product_orders): i0 the day sheet, i1 hours per pickup point, i2 «הוספת
  // הזמנה». Quoted labels are the live values of
  // dashboard.producer.orders.prep.day_link / prep.title,
  // orders.windows.title and orders.manual_add. i3 owner_assistant photo
  // (#5777), i4 the business video (#5815), both folded in train 3.
  { version: "1.5.34", key: "v1_5_34", date: "2026-12-04", items: 5, areas: ["orders", "delivery", "orders", "products", "page"], links: { 1: ["orders"] } },
  // 1.5.33 (03/12): delivery days (day sheet, phone orders, WhatsApp reminder,
  // market stall as a pickup place, hours that reach the buyer's city, behind
  // PRODUCT_ORDERS_ENABLED), draft events go live with the page (MEH-4181), the
  // solid header and bottom bars (MEH-4161); the pending list is empty, so
  // items: 0.
  { version: "1.5.33", key: "v1_5_33", date: "2026-12-03", items: 0 },
  // 1.5.32 (03/12): delivery days stages 2b (pickup points, behind
  // PRODUCT_ORDERS_ENABLED, MEH-4180/4187/4191), AI text check on events and
  // group buys (MEH-4184), admin digest and Cloudinary-credit emails; nothing
  // a business sees yet and the pending list is empty, so items: 0.
  { version: "1.5.32", key: "v1_5_32", date: "2026-12-03", items: 0 },
  // 1.5.31 (02/12): the admin logo field and the extension's profile picture
  // as the logo (MEH-3611, an admin tool, ג׳), plus outreach docs; the
  // pending list is empty, so items: 0.
  { version: "1.5.31", key: "v1_5_31", date: "2026-12-02", items: 0 },
  // 1.5.30 (02/12): React 19, the guides' dashboard links (MEH-4128) and the
  // «הזמנה דרך מהמקור» review badge (MEH-4127); the pending list is empty,
  // so items: 0.
  { version: "1.5.30", key: "v1_5_30", date: "2026-12-02", items: 0 },
  // 1.5.29 (01/12): 1.5.28 again plus the «אודות» fix (MEH-4129, ג׳) and an
  // E2E test (MEH-4064); the pending list is empty, so items: 0.
  { version: "1.5.29", key: "v1_5_29", date: "2026-12-01", items: 0 },
  // 1.5.28 (01/12): every PR since 1.5.27 declares Launch tier ג׳ (order
  // page, buyer messages, guides, Back keeps the page, search) and the
  // pending list is empty, so items: 0, like 1.5.26.
  { version: "1.5.28", key: "v1_5_28", date: "2026-12-01", items: 0 },
  // 1.5.27 (01/12): three lines for businesses. i0 the per-dish note on an
  // order line (#5588, MEH-4073); i1 «בלי הרשמה» events (#5590, MEH-4080);
  // i2 weekly-repeat events (#5591, MEH-4082). The pending list was empty.
  // Copy chosen by the release thread under Sapir's approval of 01/12 09:08Z
  // («מאשרת את הניסוח שתבחר»). Quoted labels are the live values of
  // producer.detail.order_sheet.line_note, registration.form.none and
  // events.form.repeat.label.
  { version: "1.5.27", key: "v1_5_27", date: "2026-12-01", items: 3, areas: ["orders", "events", "events"] },
  // 1.5.26 (30/11): the 30/11c train (#5572: the «הוספה למהמקור» extension
  // import, filling the delivery card from a sentence, the Google-rating daily
  // cap, server-side nav links, the holiday shelf) plus test fixes. Released
  // for the extension import receiver (MEH-4049). Pending list is empty, so
  // items: 0, like 1.5.23.
  { version: "1.5.26", key: "v1_5_26", date: "2026-11-30", items: 0 },
  // 1.5.25 (30/11): five lines for businesses from the merge train #5556.
  // i0, i1 moved from docs/release/whats-new-pending.md (#5532 «בתיאום מראש»,
  // #5462 «שולם»); i2 the order card (#5523 history, #5540 internal notes,
  // #5535 ready replies); i3 «מה הלקוחות מקבלים» (#5530); i4 dashboard search
  // (#5538) and insights comparison (#5536). Pending list emptied. Copy under
  // Sapir's standing approval (29/11 19:10Z, «מאשרת כל מה שתחליט») and her go
  // for this version (30/11 09:43Z). Quoted labels are the live values of
  // experiences.new.when_by_arrangement and dashboard.producer.orders.{paid.paid,
  // history.title, owner_note.order_title, quick_replies.title,
  // customer_messages.title}, search.offer_scope.owner_label.
  { version: "1.5.25", key: "v1_5_25", date: "2026-11-30", items: 5, areas: ["events", "orders", "orders", "orders", "dashboard"] },
  // 1.5.24 (30/11): four lines for businesses from the tier ב׳ PRs of 29-30/11:
  // the shorter product form (#5507), order settings in view vs «הגדרות
  // מתקדמות» (#5524), «להזמנה» + the «הזמנה במהמקור» filter (#5504, #5503,
  // #5522), rescue free-cancel at 3, 6 or 12 hours (#5513). Pending list empty.
  // Copy checked by the release thread and a fresh reviewer under Sapir's
  // standing approval for this release (29/11 19:10Z, «מאשרת כל מה שתחליט»).
  { version: "1.5.24", key: "v1_5_24", date: "2026-11-30", items: 4, areas: ["products", "orders", "orders", "deals"], links: { 3: ["rescue"] } },
  // 1.5.23 (28/11): the «אמיתי» copy pass after the /about release (#5491),
  // plus delivery-unset (#5468), product without a price (#5473) and «נמכר
  // דרך חנויות אחרות» (#5475). docs/release/whats-new-pending.md is empty, so
  // items: 0; those changes speak in their own screens. Sapir's go for this
  // version: 28/11 09:07Z («תתקן ואז תעלה גרסה אחרי»).
  { version: "1.5.23", key: "v1_5_23", date: "2026-11-28", items: 0 },
  // 1.5.22 (28/11): the night train of 27-28/11 (orders, delivery, banners,
  // staging fixes). Nothing in docs/release/whats-new-pending.md, so items: 0;
  // business-facing copy changes ride in their own screens. Sapir's go for
  // this version: 27/11 23:13Z («חייבת לעלות גרסה עד הבוקר»).
  { version: "1.5.22", key: "v1_5_22", date: "2026-11-28", items: 0 },
  // 1.5.21 (27/11): three lines for businesses, moved from
  // docs/release/whats-new-pending.md: «מה יש השבוע» (#5423), how far ahead
  // each product must be ordered (#5424, MEH-3932), repeat weekly orders
  // (#5427, MEH-3933). The pending line for daily stock shipped in 1.5.18
  // already. Copy checked by the release thread under Sapir's standing
  // approval (26/11 23:15) and her go for this version (27/11 16:38Z).
  { version: "1.5.21", key: "v1_5_21", date: "2026-11-27", items: 3, areas: ["orders", "products", "orders"], links: { 1: ["orders"] } },
  // 1.5.20 (27/11): hotfix to main, #5436 cherry-picked (MEH-3942) — admin
  // route to set or clear a product's price on any business. Admin-only, so
  // nothing new for businesses: items: 0. Sapir chose the hotfix 27/11 14:16Z.
  { version: "1.5.20", key: "v1_5_20", date: "2026-11-27", items: 0 },
  // 1.5.19 (27/11): hotfix to main, #5429 — /map list failed when a category
  // has no emoji. Nothing new for businesses, so items: 0 (docs/release/
  // whats-new.md: a hotfix adds a patch entry with items: 0).
  { version: "1.5.19", key: "v1_5_19", date: "2026-11-27", items: 0 },
  // 1.5.18 (27/11): one line for businesses, moved from
  // docs/release/whats-new-pending.md: daily stock per product with «נשארו N»
  // and «מה להכין» (#5420, MEH-3930). The rest of 1.5.18 is layout fixes,
  // emails, admin and tests. Copy checked by the release thread under Sapir's
  // standing approval of new UI copy (20/11) and her go for 1.5.18 (27/11).
  { version: "1.5.18", key: "v1_5_18", date: "2026-11-27", items: 1, areas: ["products"], links: { 0: ["orders"] } },
  // 1.5.17 (27/11): four lines for businesses. Two moved here from
  // docs/release/whats-new-pending.md (experiences course #5383, owner
  // assistant #5387); «בתיאום מראש» as the owner's own answer (#5412,
  // MEH-2447); the business's own prepay link and «סמן כשולם» on surprise
  // bags and group buys (#5379, #5385). Copy checked by the release thread
  // under Sapir's standing approval of 26/11 23:15 («מאשרת מה שתחליט»).
  { version: "1.5.17", key: "v1_5_17", date: "2026-11-27", items: 4, areas: ["events", "dashboard", "delivery", "deals"] },
  // 1.5.16 (26/11): pasting a list of delivery cities (#5353) improves an
  // existing field; the admin events panel (#5356) is for the team, not for
  // businesses; the rest is tests and docs. Nothing new for businesses, so
  // items: 0.
  { version: "1.5.16", key: "v1_5_16", date: "2026-11-26", items: 0 },
  // 1.5.15 (25/11): one line for businesses, staff who handle only orders
  // (#5317, MEH-3526), approved word for word by Sapir on the release
  // thread's decision card on 25/11. The rest is the map, the home page, the
  // email events, refactors and tests.
  { version: "1.5.15", key: "v1_5_15", date: "2026-11-25", items: 1, areas: ["orders"], links: { 0: ["staff"] } },
  // 1.5.14 (24/11): seven lines approved word for word by Sapir in the
  // release thread («מאשרת», 24/11 21:29): order-form preview, AI drafts from
  // text, tomorrow's surprise bags, the closed-day warning, review requests,
  // «שיתוף», and the «בישול לפי הזמנה» category. i7, the weekly surprise-bag
  // schedule (MEH-3703), moved here from docs/release/whats-new-pending.md and
  // approved word for word by Sapir on 25/11.
  { version: "1.5.14", key: "v1_5_14", date: "2026-11-24", items: 8, areas: ["orders", "dashboard", "deals", "orders", "reviews", "page", "page", "deals"], links: { 2: ["rescue"], 5: ["share"], 7: ["rescue"] } },
  // 1.5.13 (23/11): the self-purchase block (#5164, MEH-3691) fixes an
  // existing tool rather than adding one; the rest is tests, CI and
  // dependency bumps. Nothing for businesses, so items: 0.
  { version: "1.5.13", key: "v1_5_13", date: "2026-11-23", items: 0 },
  // 1.5.12 (23/11): every PR in this release is launch tier ג׳ (internal) or a
  // dependency bump — the unified «צרו קשר» sheet (#5175) and the shorter
  // signup licensing text (#5174) change no business tool. Nothing for
  // businesses, so items: 0 (docs/release/whats-new.md step 5; not shown).
  { version: "1.5.12", key: "v1_5_12", date: "2026-11-23", items: 0 },
  // 1.5.11 (21/11): delivery time, own minimum and per-zone order cutoff,
  // nationwide zones (MEH-3511); pickup days and cutoff per pickup point
  // (MEH-3512); business-page assistant suggestions and zone/group/workshop
  // facts (MEH-3505, MEH-3510); orders-through-the-site line on the dashboard
  // home (MEH-3194). Copy under Sapir's standing approval (20/11 13:54Z).
  // i5: the Google profile tool (google_profile, from whats-new-pending.md),
  // approved by Sapir 22/11 «מאשרת הכל».
  { version: "1.5.11", key: "v1_5_11", date: "2026-11-21", items: 6, areas: ["delivery", "delivery", "delivery", "page", "dashboard", "page"], tools: ["/producer/dashboard/google-profile"] },
  // 1.5.10 (20/11): delivery zones (MEH-3484), next delivery date (MEH-3485),
  // business-page chat (MEH-3489), free-text page draft (MEH-3483), product
  // groups and description suggestion, AI review reply (MEH-3480), «מארז»
  // price unit. Lines shown to Sapir 20/11 17:18Z; she approved («מאשרת»).
  { version: "1.5.10", key: "v1_5_10", date: "2026-11-20", items: 7, areas: ["delivery", "delivery", "page", "page", "products", "reviews", "products"] },
  // 1.5.9 (20/11): weekly summary email with an owner on/off switch (MEH-3212);
  // allergens emphasised in the ingredients list (MEH-3443); shorter business
  // page FAQ, closed by default (MEH-3460). Lines approved by Sapir word for word.
  { version: "1.5.9", key: "v1_5_9", date: "2026-11-20", items: 3, areas: ["insights", "products", "page"] },
  // 1.5.8 (19/11): product price unit, optional price, allergens, storage
  // (MEH-2936, MEH-2924, MEH-3439/3442/3444/3445, tier ב׳); recurring workshop
  // dates (MEH-3441/3447); duplicate event/experience, group buy from a product
  // (MEH-3438). Lines approved by Sapir word for word.
  { version: "1.5.8", key: "v1_5_8", date: "2026-11-19", items: 3, areas: ["products", "events", "events"] },
  // 1.5.7 (19/11): AI menu import in the products card (MEH-3430, #4833,
  // Launch tier ב׳). Line approved by Sapir word for word.
  { version: "1.5.7", key: "v1_5_7", date: "2026-11-19", items: 1, areas: ["products"] },
  // 1.5.6 (18/11): admin draft preview link + publish with consent (MEH-3377),
  // security and stability fixes. The owner-facing pieces (monthly freshness
  // email, surprise-bag email) sit behind flags that default to off, so
  // nothing new for businesses to learn yet (items: 0).
  { version: "1.5.6", key: "v1_5_6", date: "2026-11-18", items: 0 },
  // 1.5.5 (16/11): hotfix — map tiles send a Referer so OSM stops answering
  // 403 «Access blocked» (MEH-3077). A bug fix, nothing to learn (items: 0).
  { version: "1.5.5", key: "v1_5_5", date: "2026-11-16", items: 0 },
  // 1.5.4 (16/11): hotfix — organizer page with a Hebrew address no longer
  // 404s (MEH-3340). A bug fix, nothing new to learn, so no lines (items: 0).
  { version: "1.5.4", key: "v1_5_4", date: "2026-11-16", items: 0 },
  // 1.5.3 (15/11): founders named on the site (MEH-3323). Copy only —
  // nothing new for businesses to learn, so no lines (items: 0).
  { version: "1.5.3", key: "v1_5_3", date: "2026-11-15", items: 0 },
  // 1.5.2 (15/11): card badges off the photo + admin main-photo control.
  // Nothing new for businesses to learn, so no lines (items: 0).
  { version: "1.5.2", key: "v1_5_2", date: "2026-11-15", items: 0 },
  { version: "1.5.1", key: "v1_5_1", date: "2026-11-15", items: 3, areas: ["dashboard", "products", "page"] },
];

export const WHATS_NEW_SEEN_KEY = "mehamakor.whats_new.seen";

/** How long a new tool keeps its «חדש» pill (approved 14/11). */
export const NEW_TOOL_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Dashboard hrefs that are "new" at `now`: listed in `tools` of a release
 * whose date is at most NEW_TOOL_DAYS Israel days ago (and not in the future).
 * Days are counted between Israel calendar dates (testing.md, MEH-2290): the
 * pill appears at 00:00 Israel time on the release day.
 * @param {number} now epoch ms
 * @param {WhatsNewRelease[]} [releases]
 * @returns {Set<string>}
 */
export function newToolHrefs(now, releases = WHATS_NEW_RELEASES) {
  const out = new Set();
  for (const r of releases) {
    // Both sides are UTC midnights of calendar dates → an exact day count.
    const age = Date.parse(`${israelToday(new Date(now))}T00:00:00Z`) - Date.parse(`${r.date}T00:00:00Z`);
    if (Number.isNaN(age) || age < 0 || age > NEW_TOOL_DAYS * DAY_MS) continue;
    for (const href of r.tools ?? []) out.add(href);
  }
  return out;
}

/**
 * Releases that have something to show, newest first.
 * @param {WhatsNewRelease[]} [releases]
 * @returns {WhatsNewRelease[]}
 */
export function visibleReleases(releases = WHATS_NEW_RELEASES) {
  return releases.filter((r) => r.items > 0);
}

/**
 * The newest release with something to show, or null.
 * @param {WhatsNewRelease[]} [releases]
 * @returns {WhatsNewRelease | null}
 */
export function latestRelease(releases = WHATS_NEW_RELEASES) {
  return visibleReleases(releases)[0] ?? null;
}

/**
 * Compare two "x.y.z" versions: negative when a < b.
 * @param {string} a
 * @param {string} b
 */
export function compareVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * Is there a release the owner has not seen yet?
 * @param {string | null} seen
 * @param {WhatsNewRelease[]} [releases]
 * @returns {WhatsNewRelease | null} that release, or null.
 */
export function unseenRelease(seen, releases = WHATS_NEW_RELEASES) {
  const latest = latestRelease(releases);
  if (!latest) return null;
  if (seen && compareVersions(seen, latest.version) >= 0) return null;
  return latest;
}

/**
 * @typedef {{ id: string, date: string, area: WhatsNewArea, links: string[] }} WhatsNewUpdate
 *   id — "<release key>.i<index>": the message key under `releases` and `titles`.
 */

/**
 * Every line of the given releases as one flat list, newest first.
 * @param {WhatsNewRelease[]} releases
 * @returns {WhatsNewUpdate[]}
 */
export function updatesOf(releases) {
  // The rescue page is a 404 while the pilot is off here (lib/rescue.js).
  const open = (/** @type {string} */ id) => id !== "rescue" || rescueBagsEnabled();
  return releases.flatMap((r) =>
    Array.from({ length: r.items }, (_, i) => {
      const area = r.areas?.[i] ?? "dashboard";
      return { id: `${r.key}.i${i}`, date: r.date, area, links: (r.links?.[i] ?? WHATS_NEW_AREAS[area]).filter(open) };
    }),
  );
}

/**
 * Updates → one entry per calendar month (order kept), its lines grouped by
 * area in WHATS_NEW_AREAS order, with the links of the lines in the group.
 * Areas with no line are left out.
 * @param {WhatsNewUpdate[]} updates
 */
export function groupByMonth(updates) {
  /** @type {Map<string, WhatsNewUpdate[]>} */
  const months = new Map();
  for (const u of updates) {
    const month = u.date.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), u]);
  }
  const areaIds = /** @type {WhatsNewArea[]} */ (Object.keys(WHATS_NEW_AREAS));
  return [...months].map(([month, list]) => ({
    month,
    date: list[0].date,
    count: list.length,
    areas: areaIds
      .map((area) => ({ area, updates: list.filter((u) => u.area === area) }))
      .filter((g) => g.updates.length > 0)
      .map((g) => {
        const used = new Set(g.updates.flatMap((u) => u.links));
        // The area's own tools first, then what single lines add.
        const own = WHATS_NEW_AREAS[g.area].filter((l) => used.has(l));
        return { ...g, links: [...new Set([...own, ...used])] };
      }),
  }));
}
