// @ts-check
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

/**
 * Refs MEH-4467 — /help/cancel names, for each kind of transaction, the button
 * that cancels it. The names come from the screens that own the buttons, so
 * the test reads them there too. Real catalogs: a missing key throws.
 */
const CATALOG = { he, en };
/** @param {unknown} e */
const fail = (e) => { throw e; };
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async (/** @type {{ locale: "he" | "en", namespace?: string }} */ { locale, namespace }) =>
    createTranslator({ locale, namespace, messages: CATALOG[locale], onError: fail }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: (/** @type {any} */ { href, children, ...rest }) => createElement("a", { href, ...rest }, children),
}));

import CancelPage from "@/app/[locale]/help/cancel/page";

/** @param {"he" | "en"} locale */
async function open(locale) {
  const ui = await CancelPage({ params: Promise.resolve({ locale }) });
  render(<NextIntlClientProvider locale={locale} messages={CATALOG[locale]} onError={fail}>{ui}</NextIntlClientProvider>);
  return screen.getByTestId("cancel-page");
}

afterEach(() => vi.unstubAllEnvs());

describe("/help/cancel", () => {
  it.each(/** @type {const} */ (["he", "en"]))("[%s] names the real button of every kind", async (locale) => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    const page = await open(locale);
    const m = CATALOG[locale];
    for (const button of [m.order_status.cancel, m.registration.cancel.confirm, m.group_buys.detail.cancel_cta, m.rescue.confirm.cancel]) {
      expect(page).toHaveTextContent(button);
    }
    // MEH-4467: the right that stays after the site's own cancel button is gone.
    expect(page).toHaveTextContent(m.order_status.return_terms);
    expect(m.order_status.return_terms).toMatch(/14/);
    expect(screen.getByRole("link", { name: m.my_orders.title })).toHaveAttribute("href", "/my-orders");
    expect(screen.getAllByRole("link").at(-1)).toHaveAttribute("href", "/contact");
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(6);
    expect(page.textContent).not.toMatch(/<\w+>|\{\w+\}/);
  });

  it("says nothing about surprise bags while they are off", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    const page = await open("he");
    expect(page).not.toHaveTextContent(he.home.whats_on.type.rescue);
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(5);
  });
});
