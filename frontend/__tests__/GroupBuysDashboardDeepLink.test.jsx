import { describe, it, expect, vi, beforeEach } from "vitest";
import { uuidFor } from "./helpers/contract-row";
import { render, screen, waitFor } from "@testing-library/react";

// MEH-4462 / MEH-4466: «מה להכין» and the owner emails open one group buy
// (/producer/dashboard/group-buys?gb=<id>). The page marks and focuses that
// card; an owner who arrives signed out comes back to it after signing in.
// Mocks follow GroupBuyUnitsLine.test.jsx.

vi.mock("next-intl", () => ({
  useTranslations: (ns) => {
    const t = (key, vals) => (vals ? `${ns}.${key}:${JSON.stringify(vals)}` : `${ns}.${key}`);
    t.rich = (key) => `${ns}.${key}`;
    t.raw = (key) => `${ns}.${key}`;
    return t;
  },
  useLocale: () => "he",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children, ...rest }) => <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>,
}));
const auth = vi.hoisted(() => ({ user: { id: "u1", role: "producer" } }));
vi.mock("@/lib/auth-context", () => {
  const useAuth = () => ({ user: auth.user, loading: false });
  return { useAuth, useOptionalAuth: useAuth };
});
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const groupBuy = (id) => ({
  id: uuidFor(id),
  producer_id: uuidFor("p1"),
  title: `קבוצה ${id}`,
  product_name: "קמח",
  status: "funded",
  price_per_unit_group: "80.00",
  price_per_unit_regular: "100.00",
  commits_count: 5,
  min_participants: 5,
  deadline: "2099-01-01T09:00:00Z",
  created_at: "2026-07-01T09:00:00Z",
});
const rows = [groupBuy("gb1"), groupBuy("gb2")];
const getCalls = [];
vi.mock("@/lib/api", () => ({
  default: {
    get: (url) =>
      getCalls.push(url) && Promise.resolve({
        data: url === "/producers/me/dashboard" ? { producer: { id: "p1", city: "חדרה", status: "approved" } } : rows,
      }),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

import ProducerGroupBuysPage from "@/app/[locale]/producer/dashboard/group-buys/page";

const assign = vi.fn();
beforeEach(() => {
  auth.user = { id: "u1", role: "producer" };
  Element.prototype.scrollIntoView = vi.fn();
  assign.mockClear();
  vi.stubGlobal("location", { ...window.location, assign, pathname: "/producer/dashboard/group-buys", search: "" });
});

describe("the group-buys dashboard opened on one card", () => {
  it("?gb=<second id>: that card is marked and focused, the other is not", async () => {
    globalThis.location.search = `?gb=${uuidFor("gb2")}`;
    render(<ProducerGroupBuysPage />);
    const cards = await screen.findAllByTestId("manage-group-buy-card");
    await waitFor(() => expect(document.activeElement).toBe(cards[1]));
    expect(cards[1].className).toContain("border-primary");
    expect(cards[0].className).not.toContain("border-primary");
    // Its pickup codes are read and open without a tap; the other card's are not.
    await waitFor(() => expect(getCalls).toContain(`/producers/me/group-buys/${uuidFor("gb2")}/pickups`));
    expect(getCalls).not.toContain(`/producers/me/group-buys/${uuidFor("gb1")}/pickups`);
  });

  it("signed out: sent to sign in with the way back, ?gb included", async () => {
    auth.user = null;
    globalThis.location.search = `?gb=${uuidFor("gb2")}`;
    render(<ProducerGroupBuysPage />);
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    const href = assign.mock.calls[0][0];
    expect(href.startsWith("/login?redirect=")).toBe(true);
    expect(decodeURIComponent(href.split("redirect=")[1])).toBe(`/producer/dashboard/group-buys?gb=${uuidFor("gb2")}`);
  });
});

it("a running group says how many joined once, with no percentage beside it (MEH-4467)", async () => {
  globalThis.location.search = "";
  render(<ProducerGroupBuysPage />);
  const [card] = await screen.findAllByTestId("manage-group-buy-card");
  expect(card.textContent.match(/progress_label/g)).toHaveLength(1);
  expect(card.textContent).not.toMatch(/\d%/);
});
