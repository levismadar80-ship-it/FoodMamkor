/**
 * Module:   _site-pictures-list
 * Purpose:  Every picture of a screen that the business guides and /join/orders
 *           show: its file, the page it is taken on, the element it starts at
 *           and its size. A new picture on those pages gets a row here, or
 *           __tests__/SitePictures.test.js fails.
 * Does NOT: open a browser (site-pictures.mjs does).
 * Related:  lib/guide-dashboard-links.js and app/[locale]/join/orders/page.js
 *           (where the pictures are shown, with the same sizes).
 * History:  MEH-4407 (creation, 24/12/2026).
 */
import { expect } from "@playwright/test";
import he from "../../messages/he.json" with { type: "json" };

const text = (key) => key.split(".").reduce((o, k) => o[k], he);

const GUIDES = "images/guides/dashboard";
const ORDERS = "join/orders";
const EDIT = "/producer/dashboard/edit";
const OWNER_ORDERS = "/producer/dashboard/orders";

const byId = (id) => (page) => page.getByTestId(id);
const bySelector = (selector) => (page) => page.locator(selector);
/** The card around a title: the nearest ancestor drawn with a border. */
const cardOf = (title) => (page) => page.locator("main").getByText(title, { exact: true }).last().locator("xpath=ancestor-or-self::*[contains(concat(' ', @class, ' '), ' border ')][1]");
const card = (key) => cardOf(text(key));

async function addTwoProducts(page) {
  // The first «הוספה» turns into a counter, so the first one left is the next product.
  const add = page.locator("#section-products").getByRole("button", { name: /^הוספה/ });
  for (let i = 0; i < 2; i += 1) await add.first().click();
}

/**
 * file: under public/. width, height: the picture's pixels (2 per CSS pixel).
 * target: the element the picture starts at, `pad` CSS pixels above it.
 * viewport: the picture is of the phone's screen, with its fixed bars: its
 *   "top", its "bottom", or from the "element" down. Without it, the bars are
 *   hidden and the picture may be anywhere on the page.
 * customer: taken signed out, on the public page.
 */
export const SITE_PICTURES = [
  // The guides.
  { file: `${GUIDES}/my-link-shop.webp`, route: "/producer/dashboard/share", target: card("dashboard.producer.vanity_link.label"), width: 748, height: 510 },
  { file: `${GUIDES}/qr-card-shop.webp`, route: "/producer/dashboard/share", target: card("dashboard.producer.qr.title"), width: 748, height: 972 },
  { file: `${GUIDES}/google-profile-open.webp`, route: "/producer/dashboard/google-profile", target: card("google_profile.link_title"), width: 748, height: 836 },
  { file: `${GUIDES}/insights-month.webp`, route: "/producer/dashboard/insights", target: (page) => page.getByRole("button", { name: "30 ימים" }).locator("xpath=.."), width: 748, height: 744 },
  { file: `${GUIDES}/request-review-link.webp`, route: "/producer/dashboard/reviews", target: byId("request-review-card"), width: 748, height: 652 },
  { file: `${GUIDES}/edit-products-list.webp`, route: `${EDIT}#products`, target: bySelector("#products"), width: 748, height: 1323 },
  { file: `${GUIDES}/edit-bio-text.webp`, route: `${EDIT}#bio`, target: bySelector("#bio"), width: 748, height: 1572 },
  { file: `${GUIDES}/edit-images-gallery.webp`, route: `${EDIT}#images`, target: bySelector("#images"), width: 748, height: 1434 },
  { file: `${GUIDES}/edit-contact-buttons.webp`, route: `${EDIT}#contact-channels`, target: bySelector("#contact-channels"), width: 748, height: 1207 },
  { file: `${GUIDES}/events-list.webp`, route: "/producer/dashboard/events", target: (page) => page.getByRole("heading", { level: 1 }), width: 748, height: 470, pad: 48 },
  { file: `${GUIDES}/edit-locations-list.webp`, route: `${EDIT}#locations`, target: bySelector("#locations"), width: 748, height: 966, pad: 0 },
  { file: `${GUIDES}/order-windows-week.webp`, route: `${OWNER_ORDERS}?tab=settings`, target: byId("order-windows"), prepare: openCards, width: 748, height: 1448, pad: 0 },
  { file: `${GUIDES}/order-points-hours.webp`, route: `${OWNER_ORDERS}?tab=settings`, target: byId("order-windows-points"), prepare: openCards, width: 748, height: 754, pad: 0 },
  { file: `${GUIDES}/order-preview-shop.webp`, route: `${OWNER_ORDERS}/preview`, target: (page) => page.getByRole("dialog").getByText(text("producer.detail.order_sheet.where")), prepare: openAtThePoint, viewport: "element", width: 748, height: 1108 },
  { file: `${GUIDES}/orders-prep-day.webp`, route: OWNER_ORDERS, target: byId("orders-prep"), width: 748, height: 772, pad: 4 },
  { file: `${GUIDES}/edit-payment-ways.webp`, route: `${EDIT}#payment-info`, target: bySelector("#payment-info"), prepare: (page) => page.getByText("מראש", { exact: true }).first().click(), width: 748, height: 1690 },
  { file: `${GUIDES}/edit-delivery-zones-add.webp`, route: `${EDIT}#delivery`, target: (page) => page.getByText(text("dashboard.producer.delivery.zones_label"), { exact: true }), width: 748, height: 375, pad: 16 },

  // /join/orders.
  { file: `${ORDERS}/customer-1-add.webp`, route: "/ruach-hasadeh", customer: true, target: bySelector("#section-products"), width: 800, height: 795 },
  { file: `${ORDERS}/customer-2-total.webp`, route: "/ruach-hasadeh", customer: true, target: byId("order-bar"), prepare: addTwoProducts, viewport: "bottom", width: 800, height: 768 },
  { file: `${ORDERS}/customer-3-when.webp`, route: "/ruach-hasadeh", customer: true, target: (page) => page.getByRole("dialog"), prepare: openOrderForm, viewport: "top", width: 720, height: 1400 },
  { file: `${ORDERS}/owner-tab.webp`, route: OWNER_ORDERS, target: (page) => page.getByRole("link", { name: text("dashboard.producer.nav.insights") }), viewport: "element", pad: 4, width: 975, height: 180 },
  { file: `${ORDERS}/owner-order-waiting.webp`, route: OWNER_ORDERS, target: byId("order-card"), width: 800, height: 843, pad: 0 },
  { file: `${ORDERS}/setup-1-number.webp`, route: `${OWNER_ORDERS}?tab=settings`, target: (page) => page.getByRole("textbox", { name: /מספר עוסק/ }), prepare: openCards, width: 800, height: 365, pad: 30 },
  { file: `${ORDERS}/setup-2-days.webp`, route: `${OWNER_ORDERS}?tab=settings`, target: byId("order-windows"), prepare: openCards, width: 800, height: 1363, pad: 0 },
  { file: `${ORDERS}/setup-3-open-products.webp`, route: `${OWNER_ORDERS}?tab=products`, target: byId("order-product"), prepare: openCards, width: 800, height: 1250 },
  { file: `${ORDERS}/setup-4-switch.webp`, route: `${OWNER_ORDERS}?tab=settings`, target: byId("orders-enabled"), prepare: openCards, width: 800, height: 175, pad: 8 },
  { file: `${ORDERS}/setup-5-as-customer.webp`, route: `${OWNER_ORDERS}/preview`, target: byId("order-preview-banner"), prepare: (page) => page.locator("#section-products").waitFor({ timeout: 20_000 }), viewport: "top", width: 800, height: 905 },
];

/** A card that is already set up folds itself; the pictures show it open. */
async function openCards(page) {
  await page.getByTestId("order-settings").or(page.getByTestId("order-product")).first().waitFor({ state: "attached" });
  await page.locator("main details:not([open]) > summary").evaluateAll((all) => all.forEach((s) => s.parentElement.setAttribute("open", "")));
}

async function openAtThePoint(page) {
  await openOrderForm(page);
  await page.getByRole("dialog").getByText("המאפייה", { exact: false }).first().click();
}

async function openOrderForm(page) {
  await addTwoProducts(page);
  await expect(page.getByTestId("order-bar-open")).toBeInViewport();
  await page.getByTestId("order-bar-open").click();
  await page.getByRole("dialog").waitFor();
}
