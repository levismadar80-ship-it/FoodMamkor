// Refs MEH-4069 — the cart's server copy and the opt-in to one reminder email.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";

import he from "@/messages/he.json";

const { auth } = vi.hoisted(() => ({ auth: { value: null } }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth.value }));

import api from "@/lib/api";
import { mirrorCart } from "@/lib/saved-cart-server";
import OrderSheetCartReminder from "@/components/public/OrderSheetCartReminder";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";

beforeEach(() => {
  vi.mocked(api.put).mockReset().mockResolvedValue({ data: {} });
  vi.mocked(api.delete).mockReset().mockResolvedValue({ data: {} });
  vi.mocked(api.get).mockReset();
});
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

describe("mirrorCart", () => {
  it("does nothing for a guest", () => {
    mirrorCart(PRODUCER, { [BREAD]: 1 });
    mirrorCart(PRODUCER, {});
    expect(api.put).not.toHaveBeenCalled();
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("sends one write for a burst of changes, with the last picks", () => {
    vi.useFakeTimers();
    localStorage.setItem("token", "x");
    mirrorCart(PRODUCER, { [BREAD]: 1 });
    mirrorCart(PRODUCER, { [BREAD]: 2 });
    mirrorCart(PRODUCER, { [BREAD]: 3 });
    expect(api.put).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1500);
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put).toHaveBeenCalledWith(`/users/me/saved-carts/${PRODUCER}`, {
      picks: { [BREAD]: 3 },
    });
  });

  it("an emptied cart is deleted at once and cancels a pending write", () => {
    vi.useFakeTimers();
    localStorage.setItem("token", "x");
    mirrorCart(PRODUCER, { [BREAD]: 1 });
    mirrorCart(PRODUCER, {});
    expect(api.delete).toHaveBeenCalledWith(`/users/me/saved-carts/${PRODUCER}`);
    vi.advanceTimersByTime(3000);
    expect(api.put).not.toHaveBeenCalled();
  });
});

function renderBox(on) {
  vi.mocked(api.get).mockResolvedValue({ data: { on } });
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheetCartReminder />
      </NextIntlClientProvider>
    </SWRConfig>,
  );
}

describe("OrderSheetCartReminder", () => {
  it("is hidden from a guest", () => {
    auth.value = { user: null };
    renderBox(false);
    expect(screen.queryByTestId("order-sheet-cart-reminder")).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });

  it("is hidden from an unverified address", () => {
    auth.value = { user: { email_verified: false } };
    renderBox(false);
    expect(screen.queryByTestId("order-sheet-cart-reminder")).toBeNull();
  });

  it("is hidden once the reminder is already on", async () => {
    auth.value = { user: { email_verified: true } };
    renderBox(true);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId("order-sheet-cart-reminder")).toBeNull();
  });

  it("a tick turns it on, and a failed save unticks it with an error", async () => {
    auth.value = { user: { email_verified: true } };
    renderBox(false);
    const box = await screen.findByLabelText(he.producer.detail.order_sheet.cart_reminder_label);
    fireEvent.click(box);
    expect(api.put).toHaveBeenCalledWith("/users/me/cart-reminder");
    expect(box).toBeChecked();
    vi.mocked(api.delete).mockRejectedValueOnce(new Error("down"));
    await act(async () => {
      fireEvent.click(box);
    });
    await waitFor(() => expect(box).toBeChecked());
    expect(screen.getByText(he.producer.detail.order_sheet.cart_reminder_error)).toBeTruthy();
  });
});
