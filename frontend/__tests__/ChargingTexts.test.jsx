// @ts-check
/**
 * MEH-3180: the sentences Sapir approved on 24/12/2026 about charging are on
 * the site only while the switch each one describes is on
 * (backend/app/pricing.py, read through server-constants.json).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import en from "../messages/en.json";
import he from "../messages/he.json";

/** @type {Record<string, any>} */
const MESSAGES = { he, en };
const NONE = { billing_notices_open: false, unmarked_orders_count: false, buyer_reports_open: false };

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async (/** @type {any} */ { locale, namespace }) =>
    createTranslator({ locale, namespace, messages: MESSAGES[locale] }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: (/** @type {any} */ { children, href }) => <a href={href}>{children}</a>,
}));
vi.mock("@/components/BusinessCtaLink", () => ({ default: () => null }));
vi.mock("@/components/ClosingCtaBand", () => ({ default: () => null }));
vi.mock("@/components/ui/BackLink", () => ({ default: () => null }));
vi.mock("@/components/brand/SeedMark", () => ({ default: () => null }));
vi.mock("@/components/CookieSettingsButton", () => ({ default: () => null }));
vi.mock("@/components/SectionAnchorNav", () => ({ default: () => null }));
vi.mock("@/components/legal/LegalPage", () => ({
  default: (/** @type {any} */ { sections }) => <div>{sections.map((/** @type {any} */ x) => <section key={x.id}>{x.body}</section>)}</div>,
}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));

/** @param {Partial<typeof NONE>} on */
function withSwitches(on) {
  vi.resetModules();
  vi.doMock("@/lib/server-constants.json", async (original) => {
    const real = /** @type {any} */ (await original()).default;
    return { default: { ...real, ...NONE, ...on } };
  });
}

/** What the reader sees of a server page, tags and entities out. @param {any} Page @param {string} locale */
async function textOf(Page, locale) {
  const box = document.createElement("div");
  box.innerHTML = renderToStaticMarkup(await Page({ params: Promise.resolve({ locale }) }));
  return box.textContent ?? "";
}

afterEach(() => vi.doUnmock("@/lib/server-constants.json"));

/** page, message key, the switch that shows it */
const PLACES = /** @type {const} */ ([
  ["terms/business", "terms_business.sections.pricing.extra", "billing_notices_open"],
  ["terms/business", "terms_business.sections.pricing.receipts", "billing_notices_open"],
  ["privacy", "privacy.sections.data.items.business.receipts", "billing_notices_open"],
  ["privacy", "privacy.sections.retention.billing_receipts", "billing_notices_open"],
  ["terms/business", "terms_business.sections.pricing.unmarked", "unmarked_orders_count"],
  ["pricing", "pricing.page.counted_unmarked_no_rescue", "unmarked_orders_count"],
  ["privacy", "privacy.sections.data.items.orders.answer", "buyer_reports_open"],
  ["guide", "dashboard.producer.orders.actions.no_show_contest", "buyer_reports_open"],
]);
const PAGES = {
  "terms/business": () => import("@/app/[locale]/terms/business/page"),
  pricing: () => import("@/app/[locale]/join/pricing/page"),
  privacy: () => import("@/app/[locale]/privacy/page"),
  guide: () => import("@/app/[locale]/join/orders/page"),
};
/** @param {string} locale @param {string} path */
const message = (locale, path) => path.split(".").reduce((o, k) => o[k], MESSAGES[locale]);

describe.each(["he", "en"])("%s: a sentence about charging", (locale) => {
  it.each(PLACES)("%s %s: off, not there; on with %s, once", async (page, key, flag) => {
    const sentence = message(locale, key);
    withSwitches({});
    expect(await textOf((await PAGES[page]()).default, locale)).not.toContain(sentence);
    const others = Object.fromEntries(Object.keys(NONE).map((k) => [k, k !== flag]));
    withSwitches(others);
    expect(await textOf((await PAGES[page]()).default, locale)).not.toContain(sentence);
    withSwitches({ [flag]: true });
    expect((await textOf((await PAGES[page]()).default, locale)).split(sentence)).toHaveLength(2);
  });
});

it.each(["he", "en"])("%s: billing records are «with no personal details» only while none are kept", async (locale) => {
  const plain = message(locale, "privacy.sections.retention.billing");
  withSwitches({});
  expect(await textOf((await PAGES.privacy()).default, locale)).toContain(plain);
  withSwitches({ billing_notices_open: true });
  expect(await textOf((await PAGES.privacy()).default, locale)).not.toContain(plain);
});

it.each([true, false])("the price list's markdown follows the page (switch %s)", async (on) => {
  withSwitches({ unmarked_orders_count: on });
  const { buildPricingMd } = await import("@/lib/pricing-md");
  const { pricingCopyValues } = await import("@/lib/pricing");
  const t = createTranslator({ locale: "he", namespace: "pricing.page", messages: he });
  const md = buildPricingMd(/** @type {any} */ (t), false, pricingCopyValues());
  expect(md.includes(he.pricing.page.counted_unmarked_no_rescue)).toBe(on);
  expect(buildPricingMd(/** @type {any} */ (t), true, pricingCopyValues()).includes(he.pricing.page.counted_unmarked)).toBe(on);
});

describe("the «לקוח לא הגיע» window", () => {
  const lead = he.dashboard.producer.orders.actions.no_show_lead;
  const contest = he.dashboard.producer.orders.actions.no_show_contest;
  /** @param {boolean} on @param {string} source */
  async function open(on, source) {
    withSwitches({ buyer_reports_open: on });
    const { NoShowDialog } = await import("@/components/dashboard/orders/OrderDialogs");
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <NoShowDialog order={{ id: "1", source }} onClose={() => {}} onDone={() => {}} />
      </NextIntlClientProvider>,
    );
  }
  it("switch off: the text of today", async () => {
    await open(false, "site");
    expect(screen.getByText(lead)).toBeTruthy();
  });
  it("switch on: also that the customer can say she came", async () => {
    await open(true, "site");
    expect(screen.getByText(`${lead} ${contest}`)).toBeTruthy();
  });
  it("an order the business typed in never counts, so nothing is added", async () => {
    await open(true, "owner");
    expect(screen.queryByText(contest, { exact: false })).toBeNull();
  });
});

it("the headline sends her to the business only when she cannot answer here", async () => {
  const { statusView } = await import("@/lib/buyer-order");
  expect(statusView({ status: "no_show", answer_options: ["came"] }).headline).toBe("no_show_ask");
  expect(statusView({ status: "no_show", answer_options: [] }).headline).toBe("no_show");
  expect(statusView({ status: "no_show" }).headline).toBe("no_show");
});
