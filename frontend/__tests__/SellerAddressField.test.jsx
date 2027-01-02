// @ts-check
// MEH-4467: «כתובת לפרטי המוכר» on the order settings card. The owner types it
// for the seller details only; nothing saved elsewhere is offered to her.
// States covered: never set / typed / only spaces / cleared.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/i18n/navigation", () => ({ Link: (/** @type {any} */ { href, children }) => <span data-href={href}>{children}</span> }));

import OrderSettingsCard, { toBody } from "@/components/dashboard/orders/OrderSettingsCard";
import { shownText } from "./helpers/shown-text";

const S = he.dashboard.producer.orders.settings;
const SETTINGS = {
  producer_id: "11111111-1111-4111-8111-111111111111",
  alcohol_licensed: false,
  enabled: true,
  business_id_number: "512345679",
  seller_address: null,
  auto_confirm: false,
  auto_confirm_slot_cap: null,
  shabbat_observant: false,
  min_order_agorot: null,
  slot_minutes: 60,
  lead_time_hours: 24,
  cancel_cutoff_hours: 24,
};

const show = (/** @type {any} */ settings) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSettingsCard settings={settings} onSaved={() => {}} />
    </NextIntlClientProvider>,
  );
const field = () => /** @type {HTMLInputElement} */ (screen.getByLabelText(S.seller_address));

beforeEach(() => {
  apiMock.put.mockReset();
  apiMock.put.mockImplementation(async (/** @type {string} */ _url, /** @type {any} */ body) => ({ data: { ...SETTINGS, ...body } }));
});

describe("SellerAddressField", () => {
  it("starts empty, with no hint of another address, right after the business number", () => {
    show(SETTINGS);
    expect(field().value).toBe("");
    expect(field().placeholder).toBe("");
    expect(screen.getByText(shownText(S.seller_address_help))).toBeVisible();
    const number = screen.getByTestId("orders-business-id");
    expect(number.compareDocumentPosition(field()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("sends what she typed", async () => {
    show(SETTINGS);
    fireEvent.change(field(), { target: { value: " הרצל 5 " } });
    fireEvent.click(screen.getByTestId("orders-settings-save"));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalled());
    expect(apiMock.put.mock.calls[0][1]).toMatchObject({ seller_address: "הרצל 5" });
  });

  it("is optional: spaces or nothing save as none", () => {
    const form = { ...SETTINGS, cap: "", minimum: "", businessId: "512345679" };
    expect(toBody({ ...form, sellerAddress: "   " }).body?.seller_address).toBeNull();
    expect(toBody({ ...form, sellerAddress: "" }).body?.seller_address).toBeNull();
  });
});
