// MEH-4005 — the account offer on a guest's order page.
// Cells: auth not provided / still loading / signed in / guest.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";
import en from "@/messages/en.json";

const auth = vi.hoisted(() => ({ value: /** @type {any} */ (null) }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth.value }));
// as-needed prefix, as i18n/routing.js (REUSES: __tests__/ClaimPage.test.jsx:27)
vi.mock("@/i18n/navigation", () => ({
  getPathname: ({ href, locale }) => (locale === "he" ? href : `/${locale}${href}`),
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import OrderAccountOffer from "@/app/[locale]/order/[id]/OrderAccountOffer";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const t = he.order_status.account_offer;
const show = (locale = "he") =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "he" ? he : en}>
      <OrderAccountOffer producerId={PRODUCER} />
    </NextIntlClientProvider>,
  );

describe("OrderAccountOffer (MEH-4005)", () => {
  it.each([
    ["no auth provider", null],
    ["sign-in still being checked", { loading: true, user: null }],
    ["signed in", { loading: false, user: { id: 1, name: "דנה" } }],
  ])("%s: no offer", (_, value) => {
    auth.value = value;
    show();
    expect(screen.queryByTestId("order-account-offer")).toBeNull();
  });

  it("a guest: the offer, and sign-up returns her to the business page, not this order", () => {
    auth.value = { loading: false, user: null };
    show();
    const offer = screen.getByTestId("order-account-offer");
    expect(offer).toHaveTextContent(t.title);
    expect(offer).toHaveTextContent(t.body);
    const link = screen.getByTestId("order-account-offer-link");
    expect(link).toHaveTextContent(t.cta);
    expect(link.getAttribute("href")).toBe(`/register?redirect=${encodeURIComponent(`/producer/${PRODUCER}`)}`);
  });

  it("in English, sign-up returns her to the English business page", () => {
    auth.value = { loading: false, user: null };
    show("en");
    const link = screen.getByTestId("order-account-offer-link");
    expect(link.getAttribute("href")).toBe(`/register?redirect=${encodeURIComponent(`/en/producer/${PRODUCER}`)}`);
  });
});
