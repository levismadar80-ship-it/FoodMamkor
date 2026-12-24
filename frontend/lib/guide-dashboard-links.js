// @ts-check
/**
 * Module:   guide-dashboard-links
 * Purpose:  Where each business guide points into the dashboard (a screenshot
 *           of the place + a link to it), and which 2–3 guides close it under
 *           «מדריכים נוספים».
 * Does NOT: hold copy. A place's name is an EXISTING message key (the title the
 *           dashboard itself shows), so the guide and the screen say the same
 *           word. Does not gate login: every /producer/dashboard path sends a
 *           signed-out visitor to /login?redirect=<that path>
 *           (DashboardLayoutClient.jsx), and she comes back to the same place.
 * Related:  lib/owner-guides.js (the guide list), components/GuideArticle.jsx
 *           (renders both), lib/dashboard-edit-anchors.js (the #anchors of the
 *           edit page used below).
 * History:  1/12/2026 (creation, follow-up to the three new guides; Sapir's
 *           plan: screenshots, exact links, related guides). Refs MEH-4121.
 *           24/12/2026: all 17 pictures retaken on the current screens (the old
 *           ones had the serif headings, past dates and old words). Refs MEH-4467.
 */

const SHOTS = "/images/guides/dashboard";

/**
 * Places in the dashboard a guide can point to. `labelKey` is a full message
 * key; `image` is a phone screenshot (374px wide, 2x) of the demo business,
 * cropped to the card. width/height are the file's pixels. A retaken picture
 * gets a new file name (the optimizer keeps the old one), shows the shop as
 * «מאפייה לדוגמה», and carries a weekday, never a calendar date.
 */
export const DASHBOARD_PLACES = Object.freeze({
  my_link: { href: "/producer/dashboard/share", labelKey: "dashboard.producer.vanity_link.label", image: `${SHOTS}/my-link-shop.webp`, width: 748, height: 510 },
  qr_card: { href: "/producer/dashboard/share", labelKey: "dashboard.producer.qr.title", image: `${SHOTS}/qr-card-shop.webp`, width: 748, height: 972 },
  google_profile: { href: "/producer/dashboard/google-profile", labelKey: "google_profile.title", image: `${SHOTS}/google-profile-open.webp`, width: 748, height: 836 },
  insights: { href: "/producer/dashboard/insights", labelKey: "dashboard.producer.nav.insights", image: `${SHOTS}/insights-month.webp`, width: 748, height: 744 },
  request_review: { href: "/producer/dashboard/reviews", labelKey: "dashboard.producer.request_review.title", image: `${SHOTS}/request-review-link.webp`, width: 748, height: 652 },
  products: { href: "/producer/dashboard/edit#products", labelKey: "settings.products.section_heading", image: `${SHOTS}/edit-products-list.webp`, width: 748, height: 1323 },
  description: { href: "/producer/dashboard/edit#bio", labelKey: "dashboard.producer.description_card.heading", image: `${SHOTS}/edit-bio-text.webp`, width: 748, height: 1572 },
  images: { href: "/producer/dashboard/edit#images", labelKey: "dashboard.producer.images.heading", image: `${SHOTS}/edit-images-gallery.webp`, width: 748, height: 1434 },
  contact: { href: "/producer/dashboard/edit#contact-channels", labelKey: "dashboard.producer.contact_channels.heading", image: `${SHOTS}/edit-contact-buttons.webp`, width: 748, height: 1207 },
  events: { href: "/producer/dashboard/events", labelKey: "dashboard.producer.manage_events.heading", image: `${SHOTS}/events-list.webp`, width: 748, height: 470 },
  // MEH-4203: the delivery days guide. «מה להכין» is shot with
  // sample orders (a stub of the prep read).
  locations: { href: "/producer/dashboard/edit#locations", labelKey: "settings.locations.section_heading", image: `${SHOTS}/edit-locations-list.webp`, width: 748, height: 966 },
  order_windows: { href: "/producer/dashboard/orders", labelKey: "dashboard.producer.orders.windows.title", image: `${SHOTS}/order-windows-week.webp`, width: 748, height: 1448 },
  order_points: { href: "/producer/dashboard/orders", labelKey: "dashboard.producer.orders.windows.points_title", image: `${SHOTS}/order-points-hours.webp`, width: 748, height: 754 },
  order_preview: { href: "/producer/dashboard/orders/preview", labelKey: "dashboard.producer.orders.preview_link", image: `${SHOTS}/order-preview-shop.webp`, width: 748, height: 1108 },
  orders_prep: { href: "/producer/dashboard/orders", labelKey: "dashboard.producer.orders.prep.title", image: `${SHOTS}/orders-prep-day.webp`, width: 748, height: 772 },
  // MEH-4423: the getting-paid guide. Shot with «מראש» picked (not saved) so the pay-ahead link field shows.
  payment_info: { href: "/producer/dashboard/edit#payment-info", labelKey: "dashboard.producer.payment_info.heading", image: `${SHOTS}/edit-payment-ways.webp`, width: 748, height: 1690 },
  delivery_zones: { href: "/producer/dashboard/edit#delivery", labelKey: "dashboard.producer.delivery.zones_label", image: `${SHOTS}/edit-delivery-zones-add.webp`, width: 748, height: 375 },
});

/**
 * Per guide slug: after which body block (its message key) each place is
 * shown, in reading order. The block is the one that tells her to go there.
 * @type {Readonly<Record<string, ReadonlyArray<{ after: string, place: keyof typeof DASHBOARD_PLACES }>>>}
 */
export const GUIDE_DASHBOARD_LINKS = Object.freeze({
  "business-story": [{ after: "s0", place: "description" }],
  "product-photography": [{ after: "s0", place: "products" }, { after: "s3", place: "images" }],
  "customer-messages": [{ after: "s0", place: "contact" }],
  "asking-for-reviews": [{ after: "s0", place: "request_review" }],
  "product-pricing": [{ after: "s0", place: "products" }],
  "getting-found": [{ after: "s0", place: "google_profile" }, { after: "s0", place: "my_link" }, { after: "s0", place: "qr_card" }, { after: "s0", place: "insights" }],
  // 8/12: the Google tool compares the details; reviews; the share link.
  "self-check": [
    { after: "b3", place: "google_profile" },
    { after: "b7", place: "request_review" },
    { after: "b11", place: "my_link" },
  ],
  "seasonal-calendar": [{ after: "s0", place: "products" }, { after: "s0", place: "qr_card" }, { after: "s5", place: "events" }],
  "delivery-days": [{ after: "s3", place: "locations" }, { after: "s7", place: "order_windows" }, { after: "s7", place: "order_points" }, { after: "s12", place: "delivery_zones" }, { after: "s16", place: "order_preview" }, { after: "s23", place: "orders_prep" }],
  // MEH-4405: the number in the contact channels, then the link the texts use.
  "whatsapp-replies": [{ after: "s0", place: "contact" }, { after: "s0", place: "my_link" }],
  // MEH-4423: the block that says where events live.
  "events-workshops": [{ after: "s0", place: "events" }],
  "getting-paid": [{ after: "s0", place: "payment_info" }],
});

/**
 * «מדריכים נוספים»: 2–3 guides that pick up where this one ends (the next
 * task an owner meets), never the guide itself.
 * @type {Readonly<Record<string, ReadonlyArray<string>>>}
 */
export const RELATED_GUIDES = Object.freeze({
  "business-story": ["product-photography", "getting-found", "customer-messages"],
  "product-photography": ["business-story", "product-pricing", "seasonal-calendar"],
  "customer-messages": ["whatsapp-replies", "asking-for-reviews", "getting-found"],
  "asking-for-reviews": ["customer-messages", "getting-found", "business-story"],
  "product-pricing": ["product-photography", "seasonal-calendar", "getting-found"],
  // 8/12: the self-check is the hands-on follow-up of «איך לקוחות מוצאים אתכם».
  "getting-found": ["self-check", "asking-for-reviews", "business-story"],
  "seasonal-calendar": ["product-pricing", "getting-found", "product-photography"],
  "delivery-days": ["customer-messages", "product-pricing", "getting-found"],
  "whatsapp-replies": ["customer-messages", "getting-found", "asking-for-reviews"],
  "events-workshops": ["seasonal-calendar", "getting-paid", "getting-found"],
  "getting-paid": ["product-pricing", "whatsapp-replies", "customer-messages"],
  "self-check": ["getting-found", "asking-for-reviews", "business-story"],
});

/**
 * The guide's blocks with a `dashboard` block after each block a place is
 * tied to. A block without a `key` (a section break) is never an anchor.
 * @template {{ type: string, key?: string }} B
 * @param {B[]} blocks
 * @param {string | undefined} slug
 * @returns {Array<B | { type: "dashboard", place: string }>}
 */
export function withDashboardLinks(blocks, slug) {
  const links = (slug && GUIDE_DASHBOARD_LINKS[slug]) || [];
  return blocks.flatMap((block) => [
    block,
    ...links
      .filter((l) => block.key !== undefined && l.after === block.key)
      .map((l) => ({ type: /** @type {const} */ ("dashboard"), place: l.place })),
  ]);
}
