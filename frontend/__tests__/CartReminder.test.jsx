// Refs MEH-4069 — the cart's server copy and the opt-in to one reminder email.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";

import SHARED from "@/lib/server-constants.json";
import he from "@/messages/he.json";

const { auth } = vi.hoisted(() => ({ auth: { value: null } }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/analytics", async (original) => ({ ...(await original()), trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({
  useOptionalAuth: () => auth.value,
  useAuth: () => auth.value,
}));

import api from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import { mirrorCart } from "@/lib/saved-cart-server";
import OrderSheetCartReminder from "@/components/public/OrderSheetCartReminder";
import CartReminderSetting from "@/components/CartReminderSetting";
import CartRemindersUnsubscribe from "@/app/[locale]/unsubscribe/cart-reminders/UnsubscribeClient";
import ReviewRequestsUnsubscribe from "@/app/[locale]/unsubscribe/review-requests/UnsubscribeClient";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";

beforeEach(() => {
  vi.mocked(api.put).mockReset().mockResolvedValue({ data: {} });
  vi.mocked(api.delete).mockReset().mockResolvedValue({ data: {} });
  vi.mocked(api.get).mockReset();
  vi.mocked(trackEvent).mockClear();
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

  it("leaving the page sends a waiting write at once", () => {
    vi.useFakeTimers();
    localStorage.setItem("token", "x");
    mirrorCart(PRODUCER, { [BREAD]: 4 });
    window.dispatchEvent(new Event("pagehide"));
    expect(api.put).toHaveBeenCalledWith(`/users/me/saved-carts/${PRODUCER}`, {
      picks: { [BREAD]: 4 },
    });
    vi.advanceTimersByTime(3000);
    expect(api.put).toHaveBeenCalledTimes(1);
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

function renderBox(on, { carts = [{ producerId: PRODUCER, picks: { [BREAD]: 2 } }], place = "order_sheet" } = {}) {
  vi.mocked(api.get).mockResolvedValue({ data: { on } });
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheetCartReminder carts={carts} place={place} />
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

  it("an untick while the tick is still being saved sends nothing", async () => {
    auth.value = { user: { email_verified: true } };
    renderBox(false);
    const box = await screen.findByLabelText(he.producer.detail.order_sheet.cart_reminder_label);
    vi.mocked(api.put).mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(box);
    fireEvent.click(box);
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.delete).not.toHaveBeenCalled();
    expect(box).toBeChecked();
  });

  it("on /cart one tick sends every open cart, and is counted once it is saved", async () => {
    auth.value = { user: { email_verified: true } };
    const OTHER = "7e57a6f0-0000-4000-8000-000000000008";
    renderBox(false, { carts: [{ producerId: PRODUCER, picks: { [BREAD]: 2 } }, { producerId: OTHER, picks: { [BREAD]: 1 } }], place: "cart" });
    const box = await screen.findByLabelText(he.producer.detail.order_sheet.cart_reminder_label);
    localStorage.setItem("token", "x");
    fireEvent.click(box);
    expect(trackEvent).not.toHaveBeenCalled();
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith("cart_reminder_ticked", { place: "cart" }));
    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith(`/users/me/saved-carts/${PRODUCER}`, { picks: { [BREAD]: 2 } });
      expect(api.put).toHaveBeenCalledWith(`/users/me/saved-carts/${OTHER}`, { picks: { [BREAD]: 1 } });
    }, { timeout: 3000 });
  });

  it("on /cart a cart too old for the reminder is not sent to the server", async () => {
    auth.value = { user: { email_verified: true } };
    const OLD = "7e57a6f0-0000-4000-8000-000000000009";
    const picks = { [BREAD]: 1 };
    const now = Date.now(); // guard-ok: both ages are counted from the same moment, no calendar day involved
    renderBox(false, { carts: [{ producerId: OLD, picks, at: now - 49 * 3600_000 }, { producerId: PRODUCER, picks, at: now - 47 * 3600_000 }], place: "cart" });
    const box = await screen.findByLabelText(he.producer.detail.order_sheet.cart_reminder_label);
    localStorage.setItem("token", "x");
    fireEvent.click(box);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(`/users/me/saved-carts/${PRODUCER}`, { picks }), { timeout: 3000 });
    expect(api.put).not.toHaveBeenCalledWith(`/users/me/saved-carts/${OLD}`, expect.anything());
  });

  it("a save that failed is not counted", async () => {
    auth.value = { user: { email_verified: true } };
    renderBox(false);
    const box = await screen.findByLabelText(he.producer.detail.order_sheet.cart_reminder_label);
    vi.mocked(api.put).mockRejectedValueOnce(new Error("500"));
    fireEvent.click(box);
    await screen.findByText(he.producer.detail.order_sheet.cart_reminder_error);
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it("a tick turns it on, and a failed save unticks it with an error", async () => {
    auth.value = { user: { email_verified: true } };
    renderBox(false);
    const box = await screen.findByLabelText(he.producer.detail.order_sheet.cart_reminder_label);
    localStorage.setItem("token", "x");
    fireEvent.click(box);
    expect(api.put).toHaveBeenCalledWith(`/users/me/cart-reminder?wording=${SHARED.cart_reminder_consent_versions.order_sheet}`);
    await waitFor(() => expect(box).toBeChecked());
    // The cart in hand goes to the server once she agreed (nothing was kept before).
    await waitFor(
      () =>
        expect(api.put).toHaveBeenCalledWith(`/users/me/saved-carts/${PRODUCER}`, {
          picks: { [BREAD]: 2 },
        }),
      { timeout: 3000 },
    );
    vi.mocked(api.delete).mockRejectedValueOnce(new Error("down"));
    fireEvent.click(box);
    await waitFor(() => expect(box).toBeChecked());
    expect(screen.getByText(he.producer.detail.order_sheet.cart_reminder_error)).toBeTruthy();
  });
});

function renderWith(node) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        {node}
      </NextIntlClientProvider>
    </SWRConfig>,
  );
}

describe("CartReminderSetting (/settings)", () => {
  const t = he.settings.profile.cart_reminder;

  it("off → the switch turns it on with the settings wording", async () => {
    auth.value = { user: { id: "u1", email_verified: true }, loading: false };
    vi.mocked(api.get).mockResolvedValue({ data: { on: false } });
    renderWith(<CartReminderSetting />);
    const sw = await screen.findByTestId("settings-cart-reminder-switch");
    expect(screen.getByText(`${t.body} ${t.limits}`)).toBeTruthy();
    fireEvent.click(sw);
    expect(api.put).toHaveBeenCalledWith(
      `/users/me/cart-reminder?wording=${SHARED.cart_reminder_consent_versions.settings}`,
    );
  });

  it("a page opened before the wording changed is told to refresh, and stays off", async () => {
    auth.value = { user: { id: "u1", email_verified: true }, loading: false };
    vi.mocked(api.get).mockResolvedValue({ data: { on: false } });
    vi.mocked(api.put).mockRejectedValueOnce({
      response: { status: 409, data: { detail: { code: "consent_wording_changed", message: "x" } } },
    });
    renderWith(<CartReminderSetting />);
    const sw = await screen.findByTestId("settings-cart-reminder-switch");
    fireEvent.click(sw);
    expect(await screen.findByText(he.error.api.consent_wording_changed)).toBeTruthy();
    expect(sw).toHaveAttribute("aria-checked", "false");
  });

  it("a second tap while the first is out sends nothing, and the switch works again after the answer", async () => {
    auth.value = { user: { id: "u1", email_verified: true }, loading: false };
    vi.mocked(api.get).mockResolvedValue({ data: { on: false } });
    let answer;
    vi.mocked(api.put).mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    renderWith(<CartReminderSetting />);
    const sw = await screen.findByTestId("settings-cart-reminder-switch");
    fireEvent.click(sw);
    await waitFor(() => expect(sw).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(sw);
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.delete).not.toHaveBeenCalled();
    await act(async () => answer({ data: {} }));
    fireEvent.click(sw);
    expect(api.delete).toHaveBeenCalledTimes(1);
  });

  it("on → the switch turns it off; a failed save shows the error", async () => {
    auth.value = { user: { id: "u1", email_verified: true }, loading: false };
    vi.mocked(api.get).mockResolvedValue({ data: { on: true } });
    vi.mocked(api.delete).mockRejectedValueOnce(new Error("down"));
    renderWith(<CartReminderSetting />);
    const sw = await screen.findByTestId("settings-cart-reminder-switch");
    fireEvent.click(sw);
    expect(api.delete).toHaveBeenCalledWith("/users/me/cart-reminder");
    expect(await screen.findByText(t.error)).toBeTruthy();
  });

  it("a failed read says so and offers a retry, not a loading row for ever", async () => {
    auth.value = { user: { id: "u1", email_verified: true }, loading: false };
    vi.mocked(api.get).mockRejectedValue({ response: { status: 500, data: {} } });
    renderWith(<CartReminderSetting />);
    const retry = await screen.findByTestId("cart-reminder-load-error-retry");
    expect(screen.queryByTestId("settings-cart-reminder-switch")).toBeNull();
    vi.mocked(api.get).mockResolvedValue({ data: { on: true } });
    fireEvent.click(retry);
    expect(await screen.findByTestId("settings-cart-reminder-switch")).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByTestId("cart-reminder-load-error")).toBeNull();
  });

  it("an unverified address reads why, and the switch is disabled", async () => {
    auth.value = { user: { id: "u1", email_verified: false }, loading: false };
    vi.mocked(api.get).mockResolvedValue({ data: { on: false } });
    renderWith(<CartReminderSetting />);
    const sw = await screen.findByTestId("settings-cart-reminder-switch");
    expect(screen.getByText(t.needs_verified)).toBeTruthy();
    expect(sw).toBeDisabled();
  });
});

describe.each([
  ["cart reminders", CartRemindersUnsubscribe, he.cart_reminder_unsubscribe, "/cart-reminders/unsubscribe"],
  ["review requests", ReviewRequestsUnsubscribe, he.review_request_unsubscribe, "/review-requests/unsubscribe"],
])("%s unsubscribe page", (_name, Page, t, endpoint) => {

  beforeEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("posts the token once and shows the confirmation", async () => {
    api.post = vi.fn().mockResolvedValue({ data: {} });
    renderWith(<Page token="tok-1" />);
    expect(await screen.findByRole("heading", { name: t.success_title })).toBeTruthy();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith(endpoint, { token: "tok-1" });
    expect(screen.getByText(t.success_body)).toBeTruthy();
  });

  it("no token → the error title, nothing posted", () => {
    api.post = vi.fn();
    renderWith(<Page token="" />);
    expect(screen.getByRole("heading", { name: t.error_title })).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
  });
});
