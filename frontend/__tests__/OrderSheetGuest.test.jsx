// MEH-4467 (Baymard): the order form says that no account is needed.
import { NextIntlClientProvider } from "next-intl";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import he from "@/messages/he.json";

const { auth } = vi.hoisted(() => ({ auth: { value: /** @type {any} */ (null) } }));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(async () => ({ data: { subtotal_agorot: 2800, delivery_fee_agorot: 0, total_agorot: 2800, has_estimate: false } })) } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth.value }));

import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { PreviewModeProvider } from "@/lib/preview-mode";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const MENU = {
  producer_id: PRODUCER, min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 0, business_id_number: "512345678",
  products: [{ id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false }],
  slots: [{ start: "2126-11-20T08:00:00Z", end: "2126-11-20T09:00:00Z", fulfilment: "delivery", alcohol_ok: true }],
};
const show = (Wrap = ({ children }) => children) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <Wrap><OrderSheet producer={{ id: PRODUCER, delivery_areas: [] }} menu={MENU} picks={{ [BREAD]: 1 }} onClose={() => {}} /></Wrap>
    </NextIntlClientProvider>,
  );
const Manual = ({ children }) => <PreviewModeProvider ownerOrderMenu manualOrder>{children}</PreviewModeProvider>;
const Practice = ({ children }) => <PreviewModeProvider ownerOrderMenu practiceOrder>{children}</PreviewModeProvider>;
const line = () => screen.queryByTestId("order-sheet-guest");

beforeEach(() => {
  forgetOrderDrafts();
  auth.value = { user: null, loading: false };
});

describe("a guest is told that no account is needed", () => {
  it("not signed in: the line, above the name", () => {
    show();
    expect(line()).toHaveTextContent(he.producer.detail.order_sheet.guest_ok);
  });
  it.each([
    ["not known yet", { user: null, loading: true }],
    ["signed in", { user: { id: "u1", name: "דנה" }, loading: false }],
    ["no sign-in on this page", null],
  ])("%s: no line", (_name, value) => {
    auth.value = value;
    show();
    expect(line()).not.toBeInTheDocument();
  });
  it("the owner's own order: no line", () => {
    show(Manual);
    expect(line()).not.toBeInTheDocument();
  });
  it.each([["preview", PreviewModeProvider], ["practice order", Practice]])("the owner's %s, signed in as she is: the line, as a visitor sees it", (_name, Wrap) => {
    auth.value = { user: { id: "u1", name: "דנה" }, loading: false };
    show(Wrap);
    expect(line()).toBeInTheDocument();
  });
  it("a phone does not correct the town, the street or the name", () => {
    show();
    for (const id of ["city", "address", "name"]) expect(screen.getByTestId(`order-sheet-${id}`)).toHaveAttribute("autocorrect", "off");
  });
});
