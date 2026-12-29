/**
 * MEH-4821 — the phone's cart button at the end of the bottom bar.
 * States: 0 items / 1 / many (several businesses), on /cart or not; and one
 * cart control per phone screen: the header leaves it to the bar where there is one.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";
import en from "@/messages/en.json";
import BottomNavCart from "@/components/BottomNavCart";
import { hasBottomNav } from "@/lib/bottom-nav-routes";
import { SAVED_CART_MAX_AGE_MS, saveCart } from "@/lib/order-cart-saved";
import { runFlagsScript } from "./helpers/run-flags-script";

vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  useRouter: () => ({ prefetch: vi.fn() }),
}));
vi.mock("@/lib/saved-cart-server", () => ({ mirrorCart: vi.fn() }));

const html = document.documentElement;
const show = (props = {}, locale = "he") =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "he" ? he : en} timeZone="Asia/Jerusalem">
      <BottomNavCart current={false} labelClassName="" {...props} />
    </NextIntlClientProvider>,
  );
const link = () => screen.getByTestId("bottom-nav-cart");

beforeEach(() => {
  localStorage.clear();
  html.removeAttribute("data-has-cart");
  // Only the clock: waitFor still needs real timers.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T09:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("BottomNavCart", () => {
  it("0 items: the word «עגלה», no number, not filled", () => {
    show();
    expect(screen.getByRole("link", { name: "עגלה" })).toHaveAttribute("href", "/cart");
    expect(screen.queryByTestId("bottom-nav-cart-count")).toBeNull();
    expect(link()).not.toHaveAttribute("data-filled");
  });

  it("1 item, then many across two businesses, then none again", async () => {
    show();
    act(() => void saveCart("a", { x: 1 }));
    expect((await screen.findByTestId("bottom-nav-cart-count")).textContent).toBe("1");
    expect(link()).toHaveAccessibleName(/עגלה\s*, פריט אחד/);
    act(() => void saveCart("b", { y: 2, z: 1 }));
    await waitFor(() => expect(screen.getByTestId("bottom-nav-cart-count").textContent).toBe("4"));
    expect(link()).toHaveAttribute("data-filled", "true");
    act(() => {
      saveCart("a", {});
      saveCart("b", {});
    });
    await waitFor(() => expect(screen.queryByTestId("bottom-nav-cart-count")).toBeNull());
    expect(link()).not.toHaveAttribute("data-filled");
  });

  it("English: «Cart, 2 items»", async () => {
    saveCart("a", { x: 2 });
    show({}, "en");
    await waitFor(() => expect(link()).toHaveAccessibleName(/Cart\s*, 2 items/));
  });

  it("is the current page on /cart, empty or not", () => {
    show({ current: true });
    expect(link()).toHaveAttribute("aria-current", "page");
  });
});

describe("the fill before the first paint (data-has-cart)", () => {
  it.each([
    ["a cart saved now", { age: 0, picks: { x: 1 } }, true],
    ["a cart past its age", { age: SAVED_CART_MAX_AGE_MS + 1000, picks: { x: 1 } }, false],
    ["a cart with nothing in it", { age: 0, picks: {} }, false],
    ["a cart whose every product is gone", { age: 0, picks: { x: 1 }, off: ["x"] }, false],
    ["a cart with one product gone of two", { age: 0, picks: { x: 1, y: 1 }, off: ["x"] }, true],
  ])("%s", (_name, { age, picks, off }, flagged) => {
    localStorage.setItem("meh_cart_a", JSON.stringify({ at: Date.now() - age, picks, off }));
    runFlagsScript();
    expect(html.hasAttribute("data-has-cart")).toBe(flagged);
  });

  it("a broken entry does not hide a good one", () => {
    localStorage.setItem("meh_cart_a", "{");
    localStorage.setItem("meh_cart_b", JSON.stringify({ at: Date.now(), picks: { x: 1 } }));
    runFlagsScript();
    expect(html.hasAttribute("data-has-cart")).toBe(true);
  });

  it("the flag goes once React sees an empty cart", async () => {
    html.setAttribute("data-has-cart", "");
    show();
    await waitFor(() => expect(html.hasAttribute("data-has-cart")).toBe(false));
  });
});

it.each([
  ["/", true], ["/producers", true], ["/cart", true], ["/map", true],
  ["/some-farm", false], ["/v/abc123def456", false], ["/draft-preview/a.b.c", false], ["/v", true], ["/admin/producers", false], ["/producer/dashboard", false], ["/register/producer", false],
])("hasBottomNav(%s) is %s", (path, shown) => {
  expect(hasBottomNav(path)).toBe(shown);
});
