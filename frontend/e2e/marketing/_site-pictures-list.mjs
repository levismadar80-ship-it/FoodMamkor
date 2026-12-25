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
  { file: `${GUIDES}/my-link.webp`, route: "/producer/dashboard/share", target: card("dashboard.producer.vanity_link.label"), width: 748, height: 476 },
  { file: `${GUIDES}/qr-card.webp`, route: "/producer/dashboard/share", target: card("dashboard.producer.qr.title"), width: 748, height: 940 },
  { file: `${GUIDES}/google-profile.webp`, route: "/producer/dashboard/google-profile", target: card("google_profile.link_title"), width: 748, height: 560 },
  { file: `${GUIDES}/insights.webp`, route: "/producer/dashboard/insights", target: (page) => page.getByRole("button", { name: "30 ימים" }).locator("xpath=.."), width: 748, height: 960 },
  { file: `${GUIDES}/request-review.webp`, route: "/producer/dashboard/reviews", target: byId("request-review-card"), width: 748, height: 620 },
  { file: `${GUIDES}/edit-products.webp`, route: `${EDIT}#products`, target: bySelector("#products"), width: 748, height: 1272 },
  { file: `${GUIDES}/edit-bio.webp`, route: `${EDIT}#bio`, target: bySelector("#bio"), width: 748, height: 1272 },
  { file: `${GUIDES}/edit-images.webp`, route: `${EDIT}#images`, target: bySelector("#images"), width: 748, height: 1272 },
  { file: `${GUIDES}/edit-contact.webp`, route: `${EDIT}#contact-channels`, target: bySelector("#contact-channels"), width: 748, height: 1272 },
  { file: `${GUIDES}/events.webp`, route: "/producer/dashboard/events", target: (page) => page.getByRole("heading", { level: 1 }), width: 780, height: 640, pad: 48 },
  { file: `${GUIDES}/edit-locations.webp`, route: `${EDIT}#locations`, target: bySelector("#locations"), width: 716, height: 1120, pad: 0 },
  { file: `${GUIDES}/order-windows.webp`, route: `${OWNER_ORDERS}?tab=settings`, target: byId("order-windows"), prepare: openCards, width: 716, height: 1120, pad: 0 },
  { file: `${GUIDES}/order-points.webp`, route: `${OWNER_ORDERS}?tab=settings`, target: byId("order-windows-points"), prepare: openCards, width: 716, height: 720, pad: 0 },
  { file: `${GUIDES}/order-preview-place.webp`, route: `${OWNER_ORDERS}/preview`, target: (page) => page.getByRole("dialog").getByText(text("producer.detail.order_sheet.where")), prepare: openAtThePoint, viewport: "element", width: 716, height: 632 },
  { file: `${GUIDES}/orders-prep.webp`, route: OWNER_ORDERS, target: byId("orders-prep"), width: 740, height: 724, pad: 4 },
  { file: `${GUIDES}/edit-payment-info.webp`, route: `${EDIT}#payment-info`, target: bySelector("#payment-info"), prepare: (page) => page.getByText("מראש", { exact: true }).first().click(), width: 780, height: 1602 },
  { file: `${GUIDES}/edit-delivery-zones.webp`, route: `${EDIT}#delivery`, target: (page) => page.getByText(text("dashboard.producer.delivery.zones_label"), { exact: true }), width: 716, height: 316, pad: 16 },

  // /join/orders.
  { file: `${ORDERS}/customer-1-page.webp`, route: "/ruach-hasadeh", customer: true, target: bySelector("#section-products"), width: 780, height: 1158 },
  { file: `${ORDERS}/customer-2-bar.webp`, route: "/ruach-hasadeh", customer: true, target: byId("order-bar"), prepare: addTwoProducts, viewport: "bottom", width: 780, height: 808 },
  { file: `${ORDERS}/customer-3-form.webp`, route: "/ruach-hasadeh", customer: true, target: (page) => page.getByRole("dialog"), prepare: openOrderForm, viewport: "top", width: 780, height: 1688 },
  { file: `${ORDERS}/owner-nav.webp`, route: OWNER_ORDERS, target: (page) => page.getByRole("link", { name: text("dashboard.producer.nav.insights") }), viewport: "element", pad: 4, width: 780, height: 180 },
  { file: `${ORDERS}/owner-order.webp`, route: OWNER_ORDERS, target: byId("order-card"), width: 716, height: 820, pad: 0 },
  { file: `${ORDERS}/setup-1-business-id.webp`, route: `${OWNER_ORDERS}?tab=settings`, target: (page) => page.getByRole("textbox", { name: /מספר עוסק/ }), prepare: openCards, width: 716, height: 256, pad: 30 },
  { file: `${ORDERS}/setup-2-windows.webp`, route: `${OWNER_ORDERS}?tab=settings`, target: byId("order-windows"), prepare: openCards, width: 716, height: 860, pad: 0 },
  { file: `${ORDERS}/setup-3-products.webp`, route: `${OWNER_ORDERS}?tab=products`, target: byId("order-product"), prepare: openCards, width: 716, height: 680 },
  { file: `${ORDERS}/setup-4-enable.webp`, route: `${OWNER_ORDERS}?tab=settings`, target: byId("orders-enabled"), prepare: openCards, width: 716, height: 120, pad: 8 },
  { file: `${ORDERS}/setup-5-preview.webp`, route: `${OWNER_ORDERS}/preview`, target: byId("order-preview-banner"), prepare: (page) => page.locator("#section-products").waitFor({ timeout: 20_000 }), viewport: "top", width: 780, height: 720 },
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
