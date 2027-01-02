// @ts-check
/**
 * MEH-3981 — /join/orders, «איך מקבלים הזמנות דרך מהמקור».
 *
 * The page is rendered with the real messages in both locales. What it must
 * hold: the numbers it states come from the backend's constants, every
 * placeholder is filled, the links go where the copy says, every screenshot
 * exists, the questions start closed, and the button names are the
 * dashboard's own.
 */
import { describe, it, expect, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { ORDERS_GUIDE_NUMBERS, ORDERS_GUIDE_PATH } from "@/lib/orders-guide";
import { BUSINESS_FEATURES } from "@/lib/business-features";
import { pricingCopyValues } from "@/lib/pricing";

/** @type {Record<string, any>} */
const MESSAGES = { he, en };

// The section nav (a client component) reads the locale; the page renders
// inside the locale layout's provider in the app.
vi.mock("next-intl", async (importOriginal) => ({
  ...(await importOriginal()),
  useLocale: () => "he",
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async (/** @type {any} */ { locale, namespace }) =>
    createTranslator({ locale, namespace, messages: MESSAGES[locale] }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: (/** @type {any} */ { children, href, ...rest }) => <a href={href} data-testid={rest["data-testid"]}>{children}</a>,
}));
vi.mock("next/image", () => ({
  default: (/** @type {any} */ { src, alt }) => <img src={src} alt={alt} />,
}));
vi.mock("@/components/ui/BackLink", () => ({ default: () => null }));
vi.mock("@/components/brand/SeedMark", () => ({ default: () => null }));

import OrdersGuidePage from "@/app/[locale]/join/orders/page";

const ROOT = join(__dirname, "..", "..");

/** @param {string} locale */
async function page(locale) {
  const html = renderToStaticMarkup(await OrdersGuidePage({ params: Promise.resolve({ locale }) }));
  const doc = new DOMParser().parseFromString(html, "text/html");
  return { html, doc, text: doc.body.textContent ?? "" };
}

describe("the numbers on the page are the backend's", () => {
  // Source text on purpose: nothing runs the Python and this page together,
  // so reading the constants is the only way to hold them equal.
  it.each([
    ["remindHours", "backend/app/services/product_order_business_text.py", /^REMIND_BUSINESS_AFTER_HOURS = (\d+)$/m],
    ["answerHours", "backend/app/services/product_order_outbox.py", /^ANSWER_HOURS = (\d+)$/m],
    ["customAnswerHours", "backend/app/services/product_order_custom.py", /^CUSTOM_ANSWER_WINDOW = timedelta\(hours=(\d+)\)$/m],
    ["maxStaff", "backend/app/limits.py", /^MAX_STAFF = (\d+)$/m],
  ])("%s", (key, file, re) => {
    const match = readFileSync(join(ROOT, file), "utf8").match(re);
    expect(match, `${re} in ${file}`).not.toBeNull();
    expect(ORDERS_GUIDE_NUMBERS[/** @type {keyof typeof ORDERS_GUIDE_NUMBERS} */ (key)]).toBe(Number(match?.[1]));
  });
});

describe.each(["he", "en"])("/join/orders in %s", (locale) => {
  it("states each number where the copy says, and leaves no placeholder", async () => {
    const { text } = await page(locale);
    const { remindHours, answerHours, customAnswerHours, maxStaff } = ORDERS_GUIDE_NUMBERS;
    const g = MESSAGES[locale].orders_guide;
    expect(text).toContain(g.late_body.replace("{remindHours}", remindHours).replace("{answerHours}", answerHours).replace("{customAnswerHours}", customAnswerHours));
    expect(text).toContain(g.faq_staff_a.replace("{maxStaff}", maxStaff));
    // MEH-4574: the missed-order answer states the same numbers.
    expect(text).toContain(g.faq_missed_a.replace("{remindHours}", remindHours).replace("{answerHours}", answerHours).replace("{customAnswerHours}", customAnswerHours));
    expect(text).toContain(String(pricingCopyValues().noticeDays));
    expect(text).not.toMatch(/[{}]/);
  });

  // MEH-4432: who else can get the orders — three ways, the staff cap stated,
  // and the anchor the owner card links to.
  it("names three ways to share the orders, at #more", async () => {
    const { text, doc } = await page(locale);
    const g = MESSAGES[locale].orders_guide;
    const more = doc.querySelector("#more");
    expect(more).not.toBeNull();
    expect(more.querySelectorAll('[data-testid="orders-guide-more-way"]')).toHaveLength(3);
    expect(text).toContain(shown(g.more_staff_body.replace("{maxStaff}", ORDERS_GUIDE_NUMBERS.maxStaff)));
    expect(more.textContent).toContain(g.more_courier_title);
  });

  it("links to the price list, signup, the orders tab and contact", async () => {
    const { doc } = await page(locale);
    /** @param {string} id */
    const href = (id) => doc.querySelector(`[data-testid="${id}"]`)?.getAttribute("href");
    expect(href("orders-guide-pricing")).toBe("/join/pricing");
    expect(href("orders-guide-register")).toBe("/register/producer");
    expect(href("orders-guide-cta")).toBe("/producer/dashboard/orders");
    expect(href("orders-guide-cta-bottom")).toBe("/producer/dashboard/orders");
    expect(href("orders-guide-contact")).toBe("/contact");
    expect(href("orders-guide-contact-inline")).toBe("/contact");
  });

  it("shows every screenshot from a file that exists, each with alt text", async () => {
    const { doc } = await page(locale);
    const imgs = [...doc.querySelectorAll("img")];
    expect(imgs).toHaveLength(10);
    for (const img of imgs) {
      const src = img.getAttribute("src") ?? "";
      expect(existsSync(join(ROOT, "frontend", "public", src)), src).toBe(true);
      expect((img.getAttribute("alt") ?? "").length, src).toBeGreaterThan(5);
    }
  });

  // Design pass 09/12: a row of the page's own section titles; each tab is a
  // link to a section that exists, in page order.
  it("opens with a section nav whose every tab reaches a section on the page", async () => {
    const { doc } = await page(locale);
    const nav = doc.querySelector("nav");
    expect(nav).not.toBeNull();
    const hrefs = [...(nav?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["#styles", "#customer", "#owner", "#after", "#setup", "#faq"]);
    for (const href of hrefs) expect(doc.getElementById(String(href).slice(1))).not.toBeNull();
  });

  it("starts with every question closed", async () => {
    const { doc } = await page(locale);
    const items = [...doc.querySelectorAll('[data-testid="orders-guide-faq-item"]')];
    expect(items).toHaveLength(13);
    expect(items.filter((d) => d.hasAttribute("open"))).toHaveLength(0);
  });

  it("shows what happens after approving as five steps in order, the message in the first", async () => {
    const { doc } = await page(locale);
    const steps = MESSAGES[locale].orders_guide.after_steps;
    const rows = [...doc.querySelectorAll('[data-testid="orders-guide-after-step"]')];
    expect(rows.map((li) => li.querySelector("p")?.textContent)).toEqual(
      ["approved", "day_before", "ready", "handed", "review"].map((key) => steps[key].title),
    );
    const message = doc.querySelectorAll('[data-testid="orders-guide-customer-message"]');
    expect(message).toHaveLength(1);
    expect(rows[0].contains(message[0])).toBe(true);
    const actions = MESSAGES[locale].dashboard.producer.orders.actions;
    const timeline = rows.map((li) => li.textContent).join(" ");
    for (const label of [actions.ready, actions.handed, actions.no_show, MESSAGES[locale].order_status.write_review]) {
      expect(timeline).toContain(label);
    }
  });

  it("names the three buttons as the dashboard does", async () => {
    const { doc } = await page(locale);
    const actions = MESSAGES[locale].dashboard.producer.orders.actions;
    const names = [...doc.querySelectorAll("dt")].map((dt) => dt.textContent);
    expect(names).toEqual([actions.confirm, actions.propose, actions.decline]);
  });
});

// Every label the copy quotes («…» in he, “…” in en) is a label the business
// will actually see: a value in the dashboard or the business page, or the
// start of one («להזמנה» is the start of «להזמנה · 2 פריטים · 64 ₪»). A rename
// there, with this page left behind, goes red here.
const QUOTE = { he: /"([^"]+)"/g, en: /“([^”]+)”/g };
// Quoted, but not a label on a screen: the signature of our own messages.
const NOT_A_LABEL = { he: ["צוות מהמקור"], en: ["the Mehamakor team"] };

/** @param {any} node @param {string[]} out */
function strings(node, out = []) {
  if (typeof node === "string") out.push(node);
  else if (node && typeof node === "object") for (const v of Object.values(node)) strings(v, out);
  return out;
}

describe.each(["he", "en"])("quoted labels in %s", (locale) => {
  const screens = strings([MESSAGES[locale].dashboard, MESSAGES[locale].account.menu, MESSAGES[locale].producer, MESSAGES[locale].order_repeat, MESSAGES[locale].directory.seller, MESSAGES[locale].order_status.progress, MESSAGES[locale].order_help]);
  // strings() walks nested keys too (after_steps.*), so a quote there is checked.
  const quoted = strings(MESSAGES[locale].orders_guide)
    .flatMap((value) => [...String(value).matchAll(QUOTE[/** @type {"he"|"en"} */ (locale)])].map((m) => m[1]))
    .filter((label) => !NOT_A_LABEL[/** @type {"he"|"en"} */ (locale)].includes(label))
    // «{ready}» is filled from the screen's own key, so it cannot drift; the
    // timeline test below checks the filled value.
    .filter((label) => !/^\{\w+\}$/.test(label));

  it("finds the quotes it checks", () => {
    expect(quoted.length).toBeGreaterThan(15);
  });

  it.each([...new Set(quoted)])("«%s» is on a screen", (label) => {
    expect(screens.some((value) => value === label || value.startsWith(label))).toBe(true);
  });
});

describe("the /join entry point", () => {
  // MEH-4316: the bags and group-buys tools carry their own pages (held in ToolGuidePages.test.jsx).
  it("product_orders carries the guide, and it is this page", () => {
    const withGuide = BUSINESS_FEATURES.filter((/** @type {any} */ f) => f.guide);
    expect(withGuide.find((/** @type {any} */ f) => f.id === "product_orders")?.guide).toBe(ORDERS_GUIDE_PATH);
    expect(withGuide.filter((/** @type {any} */ f) => f.guide === ORDERS_GUIDE_PATH)).toHaveLength(1);
  });
});

describe.each(["he", "en"])("/join/orders objections first in %s (MEH-4574)", (locale) => {
  it("opens the questions with WhatsApp, Wolt, effort and a missed order", async () => {
    const { doc } = await page(locale);
    const g = MESSAGES[locale].orders_guide;
    const summaries = [...doc.querySelectorAll('[data-testid="orders-guide-faq-item"] summary')].map((s) => s.textContent);
    expect(summaries.slice(0, 4)).toEqual([g.faq_whatsapp_q, g.faq_wolt_q, g.faq_hard_q, g.faq_missed_q]);
  });
});

// Sapir 12/12 (staging review): ordering is set per business, in three ways
// (lib/order-style.js), and the guide described one: «you approve every
// order», although «בשעות קבועות» approves automatically. The guide now shows
// every style the dashboard offers, with the dashboard's own strings.
import { ORDER_STYLE_IDS } from "@/lib/order-style";
import { shown } from "./helpers/shown-text";

describe("the guide shows every way the dashboard offers", () => {
  it.each(["he", "en"])("%s: one card per ORDER_STYLES answer, with the dashboard's label and hint", async (locale) => {
    const { doc } = await page(locale);
    const style = MESSAGES[locale].dashboard.producer.orders.style;
    const cards = [...doc.querySelectorAll('[data-testid="orders-guide-style"]')];
    expect(cards.map((c) => c.getAttribute("data-style"))).toEqual([...ORDER_STYLE_IDS]);
    for (const card of cards) {
      const id = /** @type {string} */ (card.getAttribute("data-style"));
      expect(card.textContent).toContain(style[id]);
      expect(card.textContent).toContain(style[`${id}_hint`]);
    }
  });

  it.each(["he", "en"])("%s: the section is in the page's own nav", async (locale) => {
    const { doc } = await page(locale);
    expect(doc.getElementById("styles")).not.toBeNull();
    expect(doc.body.innerHTML).toContain('href="#styles"');
  });

  it("the AI-assistant answer links to /mcp", async () => {
    const { doc } = await page("he");
    expect(doc.querySelector('[data-testid="orders-guide-mcp"]')?.getAttribute("href")).toBe("/mcp");
  });
});
