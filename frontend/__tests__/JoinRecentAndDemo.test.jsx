import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

/**
 * MEH-4619 — /join shows the newest real businesses (logo → live page) and a
 * real product card she can tap. The strip reads the public list (approved,
 * excludes seeded test businesses via backend is_business), skips a business with no logo, shows
 * at most six and draws nothing when the API fails. The demo card writes no
 * cart and links nowhere.
 */

const fetchMock = vi.fn();
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (...a) => fetchMock(...a) }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key) => key }));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/i18n/navigation", async () => {
  const { default: NextLink } = await import("next/link");
  return { Link: (props) => <NextLink {...props} prefetch={false} />, useRouter: () => ({ prefetch: () => {} }) };
});
const toast = vi.fn();
vi.mock("@/lib/toast", () => ({ showToast: { success: (...a) => toast(...a), info: (...a) => toast(...a) } }));
const saveCart = vi.fn();
vi.mock("@/lib/order-cart-saved", () => ({ saveCart: (...a) => saveCart(...a), readSavedCart: () => null }));

import RecentBusinesses from "@/components/join/RecentBusinesses";
import { pickRecent, RECENT_MAX } from "@/lib/join-recent";
import JoinLiveDemo from "@/components/join/JoinLiveDemo";

const row = (i, extra = {}) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  name: `עסק ${i}`,
  slug: `biz-${i}`,
  kind: "producer",
  logo_url: `https://res.cloudinary.com/x/image/upload/logo${i}.jpg`,
  ...extra,
});
const ok = (body) => ({ ok: true, json: async () => body });

beforeEach(() => {
  fetchMock.mockReset();
  toast.mockReset();
  saveCart.mockClear();
});

describe("MEH-4619 · pickRecent", () => {
  it("0 rows or a bad payload: nothing", () => {
    expect(pickRecent([])).toEqual([]);
    expect(pickRecent(null)).toEqual([]);
    expect(pickRecent({ detail: "x" })).toEqual([]);
  });
  it("skips a business without a logo, and an organizer", () => {
    const out = pickRecent([row(1, { logo_url: null }), row(2, { kind: "organizer" }), row(3)]);
    expect(out.map((b) => b.name)).toEqual(["עסק 3"]);
  });
  it("many rows: the newest six, in the API's order", () => {
    const out = pickRecent(Array.from({ length: 10 }, (_, i) => row(i + 1)));
    expect(out).toHaveLength(RECENT_MAX);
    expect(out[0].name).toBe("עסק 1");
  });
});

describe("MEH-4619 · RecentBusinesses on /join", () => {
  it("asks the public list for the newest businesses", async () => {
    fetchMock.mockResolvedValue(ok([row(1), row(2), row(3)]));
    render(await RecentBusinesses());
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/producers\?sort=newest&limit=\d+$/);
  });
  it("1 or 2 businesses: no strip, a plural heading over one logo reads empty", async () => {
    fetchMock.mockResolvedValue(ok([row(7)]));
    expect(await RecentBusinesses()).toBeNull();
    fetchMock.mockResolvedValue(ok([row(7), row(8)]));
    expect(await RecentBusinesses()).toBeNull();
  });
  it("3 businesses: one link each to its live page", async () => {
    fetchMock.mockResolvedValue(ok([row(7), row(8), row(9)]));
    render(await RecentBusinesses());
    const items = screen.getAllByTestId("join-recent-item");
    expect(items).toHaveLength(3);
    expect(items[0].getAttribute("href")).toBe("/biz-7");
    expect(items[0].textContent).toContain("עסק 7");
  });
  it("API down or 0 businesses: no heading over an empty row", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    expect(await RecentBusinesses()).toBeNull();
    fetchMock.mockRejectedValue(new Error("ECONNRESET"));
    expect(await RecentBusinesses()).toBeNull();
    fetchMock.mockResolvedValue(ok([]));
    expect(await RecentBusinesses()).toBeNull();
  });
});

describe("MEH-4619 · the live demo card", () => {
  it("counts on screen only: no saved cart, no link, no pop-up", async () => {
    render(await JoinLiveDemo());
    const card = screen.getByTestId("search-product-card");
    expect(within(card).queryByRole("link", { hidden: true })).toBeNull();
    // The demo fills no cart, so no photo flies to one.
    expect(card.dataset.cartFly).toBeUndefined();
    fireEvent.click(within(card).getByTestId("order-add"));
    expect(within(card).getByTestId("order-qty").textContent).toBe("1");
    fireEvent.click(within(card).getByTestId("order-plus"));
    expect(within(card).getByTestId("order-qty").textContent).toBe("2");
    fireEvent.click(within(card).getByTestId("order-minus"));
    fireEvent.click(within(card).getByTestId("order-minus"));
    expect(within(card).getByTestId("order-add")).toBeTruthy();
    expect(saveCart).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });
});
