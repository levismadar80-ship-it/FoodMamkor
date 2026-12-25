/**
 * MEH-4821 — on a phone the join button of a group buy starts below the first
 * screen, so a bar at the bottom carries it. Cells: in the server HTML · gone
 * while the card's own button is on screen, back when it is not · the states
 * with nothing to join (closed, full, stopped, joined, the owner) · what a tap
 * does, for a guest and for someone signed in · the chat button's mark.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import GroupBuyDetailClient from "@/app/[locale]/group-buys/[id]/GroupBuyDetailClient";

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ prefetch: () => {}, push: () => {}, replace: () => {} }),
  Link: ({ children }) => <span>{children}</span>,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const auth = { user: null, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth, useOptionalAuth: () => auth }));
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: (ns) => (key) => `${ns}.${key}`,
}));
vi.mock("@/lib/use-user-city", () => ({ readUserCity: () => null, useUserCity: () => ({}), useUserCityInRender: () => null }));
vi.mock("@/components/LoginPromptModal", () => ({ default: ({ open }) => (open ? <div data-testid="login-window" /> : null) }));

const GB = {
  id: "gb-1", producer_id: "p-1", producer_name: "מאפיית שקד", title: "מארז לחמים", status: "open", unit: "מארז",
  deadline: "2099-01-01T00:00:00Z", min_participants: 5, max_participants: null, commits_count: 1,
  price_per_unit_regular: "100.00", price_per_unit_group: "80.00", user_committed: false, user_commit: null,
};
const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { get, post, delete: vi.fn() } }));

let observers = [];
class FakeIO {
  constructor(cb) { this.cb = cb; this.targets = new Set(); observers.push(this); }
  observe(el) { this.targets.add(el); }
  unobserve(el) { this.targets.delete(el); }
  disconnect() { this.targets.clear(); }
}
const cardButton = () => screen.getByTestId("group-buy-join-card").querySelector('form button[type="submit"]');
const cardButtonOnScreen = (isIntersecting) => {
  const button = cardButton();
  act(() => {
    for (const o of observers) for (const el of o.targets) if (el.contains(button)) o.cb([{ target: el, isIntersecting }]);
  });
};
const bar = () => screen.queryByTestId("registration-bar");
const barButton = () => within(bar()).getByRole("button");

async function show(extra = {}) {
  const gb = { ...GB, ...extra };
  get.mockImplementation((url) => (url === "/group-buys/gb-1" ? Promise.resolve({ data: gb }) : Promise.reject(new Error("offline"))));
  render(<GroupBuyDetailClient id="gb-1" initialGroupBuy={gb} />);
  await act(() => Promise.resolve());
}

const realIO = window.IntersectionObserver;
const scrolled = vi.fn();
beforeEach(() => {
  observers = [];
  window.IntersectionObserver = FakeIO;
  Element.prototype.scrollIntoView = scrolled;
  auth.user = null;
  auth.loading = false;
  scrolled.mockReset();
  get.mockReset();
  post.mockReset();
});
afterEach(() => {
  window.IntersectionObserver = realIO;
  delete Element.prototype.scrollIntoView;
});

describe("the join bar of a group buy", () => {
  it("is in the server HTML, phone only, with the price and the card's own words", () => {
    const html = renderToString(<GroupBuyDetailClient id="gb-1" initialGroupBuy={GB} />);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const el = doc.querySelector('[data-testid="registration-bar"]');
    expect(el?.className).toContain("lg:hidden");
    expect(el?.textContent).toContain("80");
    expect(el?.querySelector("button")?.textContent).toBe("group_buys.detail.submit_login");
  });

  it("goes while the card's button is on screen and comes back after it", async () => {
    await show();
    expect(bar()).toBeTruthy();
    cardButtonOnScreen(true);
    expect(bar()).toBeNull();
    cardButtonOnScreen(false);
    expect(bar()).toBeTruthy();
  });

  it.each([
    ["the deadline passed", { deadline: "2020-01-01T00:00:00Z" }],
    ["cancelled", { status: "cancelled" }],
    ["full", { max_participants: 1 }],
    ["the business stopped joins", { joins_closed: true }],
    ["already joined", { user_committed: true, user_commit: { quantity: 1 } }],
  ])("no bar: %s", async (_name, extra) => {
    auth.user = { id: "u-1", role: "customer" };
    await show(extra);
    expect(bar()).toBeNull();
  });

  it("no bar for the business's own account", async () => {
    auth.user = { id: "u-1", role: "producer", producer_id: "p-1", producer: { id: "p-1" }, businesses: [{ id: "p-1" }] };
    await show();
    expect(screen.queryByRole("button", { name: /submit_/ })).toBeNull();
    expect(bar()).toBeNull();
  });

  it("a guest's tap opens the sign-in window, as the card's button does", async () => {
    await show();
    fireEvent.click(barButton());
    expect(screen.getByTestId("login-window")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it("signed in: waits for her own read, joins once with the card's quantity, and brings the answer into view", async () => {
    auth.user = { id: "u-1", role: "customer" };
    await show();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });
    post.mockResolvedValue({ data: {} });
    fireEvent.click(barButton());
    await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/group-buys/gb-1/commit", { quantity: 3 });
  });

  it("beside the button: the quantity and the sum she joins for, at the price reached so far", async () => {
    await show({ price_tiers: [{ min_units: 10, price: "70.00" }], current_unit_price: "70.00" });
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });
    expect(bar().textContent).toMatch(/^3 מארז · \D*210\D*group_buys/);
  });

  it("more than what is left: the field's own check stops the bar too", async () => {
    auth.user = { id: "u-1", role: "customer" };
    await show({ units_left: 3 });
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "5" } });
    fireEvent.click(barButton());
    await act(() => Promise.resolve());
    expect(post).not.toHaveBeenCalled();
  });

  it("the bar's button is off while it is not known who is looking", async () => {
    auth.loading = true;
    await show();
    expect(barButton()).toBeDisabled();
  });

  it("a refused join is brought into view too; the card's own button does not scroll", async () => {
    auth.user = { id: "u-1", role: "customer" };
    await show();
    post.mockRejectedValue({ response: { status: 409, data: { detail: "הקבוצה מלאה" } } });
    fireEvent.click(cardButton());
    await screen.findByText("הקבוצה מלאה");
    expect(scrolled).not.toHaveBeenCalled();
    fireEvent.click(barButton());
    await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
  });
});

describe("the chat button steps aside for the join controls", () => {
  const marked = () => document.querySelector('[data-testid="group-buy-join-card"] [data-chat-hide]');
  it("the card's controls and the bar carry the mark", async () => {
    await show();
    expect(marked()?.contains(cardButton())).toBe(true);
    expect(bar()?.hasAttribute("data-chat-hide")).toBe(true);
  });
  it("nothing to do there (the deadline passed): no mark", async () => {
    await show({ deadline: "2020-01-01T00:00:00Z" });
    expect(marked()).toBeNull();
  });
});
