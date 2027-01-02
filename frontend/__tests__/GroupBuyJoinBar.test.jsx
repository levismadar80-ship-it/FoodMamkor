/**
 * MEH-4821 — on a phone the ticket card at the top has a join button that goes to
 * the form below; once neither is on screen a bar at the bottom carries it.
 * Cells: the ticket's button in the server HTML · the bar gone while either of
 * the two is on screen, back when neither is · the states
 * with nothing to join (closed, full, stopped, joined, the owner) · a tap
 * shows the form and never joins, for a guest and for someone signed in · the chat button's mark.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { act, fireEvent, render, screen, waitFor, within, queryAllByAttribute } from "@testing-library/react";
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
  useTranslations: (ns) => Object.assign((key) => `${ns}.${key}`, { rich: (key) => `${ns}.${key}` }),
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
const cardButton = () => within(screen.getByTestId("group-buy-join-card")).queryAllByRole("button").find((b) => b.type === "submit") ?? null;
const topButton = () => screen.getByTestId("group-buy-ticket-join");
/** Tells every observer of an element around `node` whether it is on screen. */
const onScreen = (node, isIntersecting) => act(() => {
  for (const o of observers) for (const el of o.targets) if (el.contains(node)) o.cb([{ target: el, isIntersecting }]);
});
/** The reader is between the ticket card and the form: neither button shows. */
const between = () => {
  onScreen(topButton(), false);
  onScreen(cardButton(), false);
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
  it("watches the whole join form, so the bar never lies over its quantity or terms", async () => {
    await show();
    const form = cardButton().closest("form");
    expect(form).not.toBeNull();
    const watched = observers.flatMap((o) => [...o.targets]);
    expect(watched).toContain(form);
    expect(watched.some((el) => el === cardButton() || el === cardButton().parentElement)).toBe(false);
  });

  it("the server HTML already has the way to the form, in the ticket, and no second button under it", () => {
    const html = renderToString(<GroupBuyDetailClient id="gb-1" initialGroupBuy={GB} />);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const el = within(doc.body).getByTestId("group-buy-ticket-join");
    expect(el.tagName).toBe("BUTTON");
    expect(within(doc.body).getByTestId("group-buy-ticket").textContent).toContain("80");
    expect(within(doc.body).queryByTestId("registration-bar")).toBeNull();
  });

  it("shows only while neither the ticket's button nor the form is on screen", async () => {
    await show();
    expect(bar()).toBeNull();
    between();
    expect(bar().className).toContain("lg:hidden");
    onScreen(cardButton(), true);
    expect(bar()).toBeNull();
    onScreen(cardButton(), false);
    expect(bar()).toBeTruthy();
    onScreen(topButton(), true);
    expect(bar()).toBeNull();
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

  it.each([
    ["a guest", null],
    ["signed in", { id: "u-1", role: "customer" }],
  ])("%s: a tap brings the form into view, joins nothing and opens nothing; the card's button joins once", async (_name, user) => {
    auth.user = user;
    await show();
    between();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });
    fireEvent.click(barButton());
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(cardButton()).toHaveFocus();
    await act(() => Promise.resolve());
    expect(post).not.toHaveBeenCalled();
    expect(screen.queryByTestId("login-window")).toBeNull();

    post.mockResolvedValue({ data: {} });
    fireEvent.click(cardButton());
    if (!user) {
      expect(screen.getByTestId("login-window")).toBeTruthy();
      return;
    }
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith("/group-buys/gb-1/commit", { quantity: 3 });
  });

  it("beside the button: the quantity and the sum in the form, at the price reached so far", async () => {
    await show({ price_tiers: [{ min_units: 10, price: "70.00" }], current_unit_price: "70.00" });
    between();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });
    expect(bar().textContent).toMatch(/^3 \u2068מארז\u2069 · \D*210\D*group_buys/);
  });
});

describe("the chat button steps aside for the join controls", () => {
  const marked = () => queryAllByAttribute("data-chat-hide", screen.getByTestId("group-buy-join-card"), /^/).at(0) ?? null;
  it("the card's controls and the bar carry the mark", async () => {
    await show();
    between();
    expect(marked()?.contains(cardButton())).toBe(true);
    expect(bar()?.hasAttribute("data-chat-hide")).toBe(true);
  });
  it("nothing to do there (the deadline passed): no mark", async () => {
    await show({ deadline: "2020-01-01T00:00:00Z" });
    expect(marked()).toBeNull();
  });
});
