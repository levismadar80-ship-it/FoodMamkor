/**
 * MEH-3117 — the follower alert for rescue bags, and the way out of an empty
 * hub tab. Real he.json copy, so a wording drift against the approved table
 * (Sapir 14/11, rows 1, 4, 5, 6) fails here.
 *
 * Cells covered (5-state rule): rescue list 0 → hint, 1 → no hint;
 * group buys 0 → hint, many → no hint; prefs row present with the pilot on,
 * absent with it off (and then not sent, and not counted by the button).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import RescueList from "@/components/rescue/RescueList";
import GroupBuysClient from "@/app/[locale]/group-buys/GroupBuysClient";
import he from "../messages/he.json";
import { FreshSwr } from "./helpers/fresh-swr";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("@/lib/toast", () => ({ showToast: { info: vi.fn(), error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: 1, phone: "0500000000" }, updateProfile: vi.fn() }),
}));
const fetchOffers = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rescue", async (importOriginal) => ({ ...(await importOriginal()), fetchOffers }));
vi.mock("@/components/CitySearch", () => ({ default: () => null }));
vi.mock("@/components/HubShell", () => ({ default: () => null }));

const wrap = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
    {ui}
  </NextIntlClientProvider>
);

const H = he.hub_alert_hint;

describe("approved copy (MEH-3117 table)", () => {
  it("rows 1, 4, 5, 6 are word for word", () => {
    expect(he.sweep_tail.alert_prefs.row_new_rescue).toBe("סלי הפתעה");
    expect(H.rescue).toBe("רוצים לדעת כשיש? שמרו בית עסק ובחרו התראה על סלי הפתעה.");
    expect(H.cta).toBe("לכל בתי העסק");
    expect(H.group_buys).toBe("רוצים לדעת כשנפתחת קבוצה? שמרו בית עסק ובחרו התראה על קבוצות רכישה.");
  });
});

describe("/rescue list", () => {
  beforeEach(() => {
    // Each bag row has a heart, which asks for the saved businesses.
    api.get.mockResolvedValue({ data: [] });
    fetchOffers.mockReset();
  });

  it("0 bags: the hint, places to visit and one button to the business list", async () => {
    fetchOffers.mockResolvedValue([]);
    render(wrap(<RescueList />));
    const hint = await screen.findByTestId("hub-alert-hint-rescue");
    expect(hint.textContent).toContain(H.rescue);
    expect(screen.getByTestId("empty-page-businesses")).toBeTruthy();
    const ways = screen.getAllByRole("link").filter((link) => link.getAttribute("href") === "/producers");
    expect(ways).toHaveLength(1);
  });

  it("1 bag: no hint", async () => {
    const now = Date.now();
    fetchOffers.mockResolvedValue([{
      id: "o1", qty_left: 2, price_agorot: 1500, value_min_agorot: null, value_max_agorot: null,
      pickup_start: new Date(now + 36e5).toISOString(), pickup_end: new Date(now + 3 * 36e5).toISOString(),
      producer: { id: "p1", name: "מאפייה", city: "חיפה", image: null }, distance_km: null,
    }]);
    render(wrap(<RescueList />));
    await screen.findByTestId("rescue-list-rows");
    expect(screen.queryByTestId("hub-alert-hint-rescue")).toBeNull();
  });

  it("a failed fetch is not empty: no hint", async () => {
    fetchOffers.mockRejectedValue(new Error("net"));
    render(wrap(<RescueList />));
    await screen.findByTestId("rescue-list-error");
    expect(screen.queryByTestId("hub-alert-hint-rescue")).toBeNull();
  });
});

describe("/group-buys", () => {
  beforeEach(() => {
    api.get.mockReset();
  });

  it("0 groups: the hint under the empty state", async () => {
    api.get.mockResolvedValue({ data: [] });
    render(wrap(<GroupBuysClient />), { wrapper: FreshSwr });
    const empty = await screen.findByTestId("group-buys-empty");
    expect(empty.querySelector('[data-testid="hub-alert-hint-group_buys"]').textContent).toContain(H.group_buys);
    // 24/12/2026: quiet empty states, no icon disc.
    expect(empty.querySelector(".rounded-full.w-20")).toBeNull();
  });

  // 15/12 (Baymard: few results get a way forward): one or two groups show the
  // hint beside them (GroupBuysServerFirstList.test.jsx); three or more don't.
  it("three groups listed: no hint", async () => {
    const gb = (id) => ({
      id, producer_id: "p1", producer_name: "מאפייה", title: "קמח", product_name: "קמח", unit: "ק״ג",
      status: "open", price_per_unit_group: 8, price_per_unit_regular: 10, min_participants: 3,
      commits_count: 1, deadline: new Date(Date.now() + 864e5 * 5).toISOString(), city: "חיפה",
    });
    api.get.mockResolvedValue({ data: [gb("a"), gb("b"), gb("c")] });
    render(wrap(<GroupBuysClient />), { wrapper: FreshSwr });
    await waitFor(() => expect(screen.getAllByTestId("group-buy-card").length).toBe(3));
    expect(screen.queryByTestId("hub-alert-hint-group_buys")).toBeNull();
  });
});

describe("AlertPrefsPanel — rescue row", () => {
  const original = process.env.NEXT_PUBLIC_RESCUE_BAGS_ENABLED;
  // MEH-4431: «pilot off» saves once, and «pilot on» counted that save as its
  // own. Each case starts with no calls recorded and sets its own answers.
  beforeEach(() => {
    api.get.mockReset();
    api.put.mockReset();
  });
  afterEach(() => {
    process.env.NEXT_PUBLIC_RESCUE_BAGS_ENABLED = original;
  });
  const ROW = he.sweep_tail.alert_prefs.row_new_rescue;

  const renderPanel = async () => {
    const { default: AlertPrefsPanel } = await import("@/components/AlertPrefsPanel");
    render(wrap(<AlertPrefsPanel producerId="p1" producerName="מאפיית הכפר" />));
    await screen.findByText(he.sweep_tail.alert_prefs.row_new_group_buy);
  };

  it("pilot on: the row is last in «what», on by default, and is saved", async () => {
    process.env.NEXT_PUBLIC_RESCUE_BAGS_ENABLED = "true";
    api.get.mockResolvedValue({ data: { enabled: false } });
    api.put.mockResolvedValue({ data: {} });
    await renderPanel();
    const labels = [...document.querySelectorAll("label")].map((l) => l.textContent.trim());
    expect(labels[labels.indexOf(he.sweep_tail.alert_prefs.row_new_group_buy) + 1]).toBe(ROW);
    const sw = screen.getByText(ROW).closest("label").querySelector('[role="switch"]');
    expect(sw.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw);
    fireEvent.click(screen.getByText(he.sweep_tail.alert_prefs.save_cta));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(api.put.mock.calls[0][1]).toMatchObject({ notify_new_rescue: false });
  });

  it("pilot off: no rescue row", async () => {
    process.env.NEXT_PUBLIC_RESCUE_BAGS_ENABLED = "false";
    api.get.mockResolvedValue({ data: { enabled: false } });
    api.put.mockReset();
    api.put.mockResolvedValue({ data: {} });
    await renderPanel();
    expect(screen.queryByText(ROW)).toBeNull();
    fireEvent.click(screen.getByText(he.sweep_tail.alert_prefs.save_cta));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect("notify_new_rescue" in api.put.mock.calls[0][1]).toBe(false);
  });
});
