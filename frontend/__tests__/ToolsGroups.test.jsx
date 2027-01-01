/**
 * MEH-3669 — «כלים» grouped by what the owner came to do, and the four offer
 * tiles folded into two in-place cards: «אירועים» (events + experiences) and
 * «הזדמנויות» (group buys + surprise bags). Same split as the bottom nav.
 *
 * Cells covered (5-state rule, count × open/closed):
 *   many × closed — «אירועים» shows no tool link until opened
 *   many × open   — «אירועים» opened shows exactly its two tools
 *   1             — MEH-4461: group buys and bags are a tile each, a plain
 *                   link; bags off → no bags tile
 *   0             — a pending business has no «ביקורות» row
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, within, fireEvent } from "@testing-library/react";
import api from "@/lib/api";
import ToolsPage from "@/app/[locale]/producer/dashboard/tools/page";
import DashboardLayout from "@/app/[locale]/producer/dashboard/DashboardLayoutClient";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
const { AUTH } = vi.hoisted(() => ({ AUTH: { user: { id: 1, name: "דנה", role: "producer" }, loading: false } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => AUTH }));
// Namespace-aware keys, so «אירועים» from nav.events is told apart from a
// dashboard key with the same tail.
// One function per namespace, as next-intl gives: the page's fetch effect
// depends on `t`, and a fresh function per render would refetch forever.
vi.mock("next-intl", () => {
  const cache = new Map();
  const make = (ns) => {
    const t = (key) => `${ns}.${key}`;
    t.rich = (key) => `${ns}.${key}`;
    return t;
  };
  return {
    useLocale: () => "he",
    useMessages: () => ({}),
    useTranslations: (ns) => {
      if (!cache.has(ns)) cache.set(ns, make(ns));
      return cache.get(ns);
    },
  };
});
// A stable router too: the fetch effect depends on it.
const { ROUTER, NAV } = vi.hoisted(() => ({ ROUTER: { push: () => {}, replace: () => {} }, NAV: { pathname: "/producer/dashboard/tools" } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
  useRouter: () => ROUTER,
  usePathname: () => NAV.pathname,
}));
vi.mock("@/components/producer/RequestReviewCard", () => ({ default: () => <div data-testid="request-review-stub" /> }));
vi.mock("@/components/producer/BusinessQrCard", () => ({ default: () => null }));
vi.mock("@/components/producer/ShareKitSection", () => ({ default: () => null }));
// MEH-3864: StaffCard (#5317) draws its own h2 once its two reads settle, after
// the grid is already on screen, so the heading order below raced it. It has
// its own tests; here it is a stub like the cards above.
vi.mock("@/components/dashboard/staff/StaffCard", () => ({ default: () => null }));
vi.mock("@/lib/producer-completeness", () => ({ producerCompleteness: () => ({ missing: [], priority: "green" }) }));

const { state } = vi.hoisted(() => ({ state: { status: "approved", rescue: false, kind: "producer", newTools: new Set() } }));
vi.mock("@/lib/rescue", () => ({ rescueBagsEnabled: () => state.rescue }));
vi.mock("@/hooks/useWhatsNew", () => ({ useNewTools: () => state.newTools }));
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn((url) => {
      if (url === "/producers/me/dashboard") {
        return Promise.resolve({ data: { producer: { id: "7", name: "חוות ערוגות נועם", status: state.status } } });
      }
      if (url === "/producers/me") {
        return Promise.resolve({ data: { id: 7, slug: "arugot-noam", status: state.status, kind: state.kind, images: [], categories: [] } });
      }
      return Promise.resolve({ data: [] });
    }),
  },
}));

const G = "dashboard.producer.quick_links.groups";
const hrefs = (el) => within(el).queryAllByRole("link").map((a) => a.getAttribute("href"));

beforeEach(() => {
  state.status = "approved";
  state.rescue = false;
  state.kind = "producer";
  state.newTools = new Set();
});

describe("«כלים» grouped by task (MEH-3669)", () => {
  // MEH-3749: «שיתוף» became a tile. MEH-3787: it has its own group,
  // «להביא לקוחות», between reviews and content.
  // MEH-4031: «תוכן» is gone; recipes moved into «להביא לקוחות».
  // MEH-4467: the share tile used to come in when the second read answered, and
  // pushed «מתכונים» down under the finger.
  it.each([["answers", true], ["fails", false]])("nothing is drawn before the profile %s, so no tile comes in later", async (_how, ok) => {
    const usual = api.get.getMockImplementation();
    let settle;
    api.get.mockImplementation((url) => (url === "/producers/me" ? new Promise((resolve, reject) => {
      settle = () => (ok ? resolve(usual(url)) : reject(new Error("500")));
    }) : usual(url)));
    render(<ToolsPage />);
    await act(async () => { await Promise.resolve(); }); // the dashboard's own answer is in
    expect(screen.queryByTestId("tools-grid")).toBeNull();
    await act(async () => settle());
    expect(screen.getByTestId("tools-grid")).toBeInTheDocument();
    expect(Boolean(screen.queryByTestId("tools-share-tile"))).toBe(ok);
    api.get.mockImplementation(usual);
  });

  it("shows the groups in order: promos → more ways to sell → reach", async () => {
    render(<ToolsPage />);
    await screen.findByTestId("tools-grid");
    const h2 = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(h2).toEqual([`${G}.promos_heading`, "dashboard.producer.guides.groups.more_ways", `${G}.reach_heading`, "dashboard.producer.guides.heading"]);
    expect(screen.queryByTestId("tools-group-content")).toBeNull();
  });

  // MEH-3787: the reach group holds only «שיתוף»; with the tile gated off
  // there is no heading left behind.
  it("«להביא לקוחות» holds reviews, the share tile and recipes (many)", async () => {
    render(<ToolsPage />);
    const reach = await screen.findByTestId("tools-group-reach");
    expect(hrefs(reach)).toEqual(["/producer/dashboard/reviews", "/producer/dashboard/share", "/producer/dashboard/recipes"]);
  });

  // 29/11/2026: the guides card closes the tab (Sapir chose placement A).
  it("ends with the «מדריכים» card, after the tools grid", async () => {
    render(<ToolsPage />);
    const guides = await screen.findByTestId("tools-group-guides");
    const grid = screen.getByTestId("tools-grid");
    expect(grid.compareDocumentPosition(guides) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(guides).getByText("dashboard.producer.guides.heading")).toBeTruthy();
    // Reading, not tools: outside the grid whose link count is the tools count
    // (dashboard-shell.spec.ts «the grid links five tools»).
    expect(grid.contains(guides)).toBe(false);
  });

  // MEH-4031: recipes show to every business, so a pending one keeps the
  // group with recipes alone (1 item) and no share tile.
  it("a pending business: «להביא לקוחות» holds recipes only, no share tile", async () => {
    state.status = "pending";
    render(<ToolsPage />);
    const reach = await screen.findByTestId("tools-group-reach");
    expect(hrefs(reach)).toEqual(["/producer/dashboard/recipes"]);
    expect(screen.queryByTestId("tools-share-tile")).toBeNull();
  });

  it("«אירועים» is closed by default and holds no tool link (many × closed)", async () => {
    render(<ToolsPage />);
    const card = await screen.findByTestId("tool-group-events");
    const toggle = within(card).getByRole("button", { name: /nav\.events/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(card).getByText(`${G}.events_sub`)).toBeInTheDocument();
    expect(hrefs(card)).toEqual([]);
  });

  it("opening «אירועים» shows exactly events and experiences (many × open)", async () => {
    render(<ToolsPage />);
    const card = await screen.findByTestId("tool-group-events");
    const toggle = within(card).getByRole("button", { name: /nav\.events/ });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(toggle.getAttribute("aria-controls"));
    expect(panel).not.toBeNull();
    expect(hrefs(panel)).toEqual(["/producer/dashboard/events", "/producer/dashboard/experiences"]);
    fireEvent.click(toggle);
    expect(hrefs(card)).toEqual([]);
  });

  it("MEH-4461: group buys are a tile of their own, one link; bags off → no bags tile", async () => {
    render(<ToolsPage />);
    const card = await screen.findByTestId("tool-group-group-buys");
    expect(within(card).queryByRole("button")).toBeNull();
    expect(hrefs(card)).toEqual(["/producer/dashboard/group-buys"]);
    expect(within(card).getByText("business_features.items.group_buys.tile_title")).toBeInTheDocument();
    expect(screen.queryByTestId("tool-group-rescue")).toBeNull();
    expect(screen.queryByTestId("tool-group-opportunities")).toBeNull();
  });

  // MEH-4467 persona walkthrough: a market organizer saw «קבוצות רכישה»,
  // filled the form, and got the server's 403 (group_buys.py, MEH-2459).
  it("an organizer gets no group-buy or bags tile, events stay", async () => {
    state.rescue = true;
    state.kind = "organizer";
    render(<ToolsPage />);
    await screen.findByTestId("tool-group-events");
    expect(screen.queryByTestId("tool-group-group-buys")).toBeNull();
    expect(screen.queryByTestId("tool-group-rescue")).toBeNull();
    expect(screen.queryByTestId("tools-group-promos")).toBeNull();
  });

  it("MEH-4461: bags on → a bags tile beside it, one link each", async () => {
    state.rescue = true;
    render(<ToolsPage />);
    const bags = await screen.findByTestId("tool-group-rescue");
    expect(within(bags).queryByRole("button")).toBeNull();
    expect(hrefs(bags)).toEqual(["/producer/dashboard/rescue"]);
    expect(within(bags).getByText("business_features.items.rescue_bags.tile_title")).toBeInTheDocument();
    expect(hrefs(screen.getByTestId("tool-group-group-buys"))).toEqual(["/producer/dashboard/group-buys"]);
  });

  // MEH-4821: the page is rows only; asking for a review is on the reviews page.
  it("offers and the punch card are a group of their own, and no card sits between the rows", async () => {
    render(<ToolsPage />);
    const promos = await screen.findByTestId("tools-group-promos");
    expect(hrefs(promos)).toEqual(["/producer/dashboard/offer", "/producer/dashboard/punch-card"]);
    expect(screen.queryByTestId("request-review-stub")).toBeNull();
    // MEH-3723: the Google profile tile moved to the edit tab.
    expect(screen.queryByTestId("tools-google-profile-tile")).toBeNull();
  });

  it("a pending business has no reviews row, and «הזדמנויות» carries the locked line (0 items)", async () => {
    state.status = "pending";
    render(<ToolsPage />);
    const card = await screen.findByTestId("tool-group-group-buys");
    expect(within(card).getByTestId("tool-locked-line")).toBeInTheDocument();
    expect(hrefs(screen.getByTestId("tools-grid"))).not.toContain("/producer/dashboard/reviews");
  });

  // MEH-3753: a draft is refused group buys and bags like a pending business,
  // so it gets the line too — a draft owner used to tap in with no warning.
  it("a draft business also sees the locked line", async () => {
    state.status = "draft";
    render(<ToolsPage />);
    const card = await screen.findByTestId("tool-group-group-buys");
    expect(within(card).getByTestId("tool-locked-line")).toBeInTheDocument();
  });

  // Each unapproved status gets the line that is true for it: a draft or a
  // pending business waits for approval; a rejected one has to fix and
  // resubmit; a paused one is closed until it is active again.
  it.each([
    ["draft", "dashboard.producer.quick_links.locked_until_approved"],
    ["pending", "dashboard.producer.quick_links.locked_until_approved"],
    ["rejected", "dashboard.producer.quick_links.locked_rejected"],
    ["inactive", "dashboard.producer.quick_links.locked_inactive"],
  ])("a %s business sees %s", async (status, key) => {
    state.status = status;
    render(<ToolsPage />);
    const card = await screen.findByTestId("tool-group-group-buys");
    expect(within(card).getByTestId("tool-locked-line")).toHaveTextContent(key);
  });

  it.each([["approved"], [undefined]])("no locked line when the status is %s", async (status) => {
    state.status = status;
    render(<ToolsPage />);
    const card = await screen.findByTestId("tool-group-group-buys");
    expect(within(card).queryByTestId("tool-locked-line")).toBeNull();
  });

  it("a closed group shows «חדש» when one of its tools is new", async () => {
    state.newTools = new Set(["/producer/dashboard/experiences"]);
    render(<ToolsPage />);
    const card = await screen.findByTestId("tool-group-events");
    expect(within(card).getAllByTestId("new-tool-pill")).toHaveLength(1);
    // Opened, the group pill gives way to the row's own: still one pill.
    fireEvent.click(within(card).getByRole("button", { name: /nav\.events/ }));
    const pills = within(card).getAllByTestId("new-tool-pill");
    expect(pills).toHaveLength(1);
    expect(pills[0].closest("a")?.getAttribute("href")).toBe("/producer/dashboard/experiences");
  });

  it("a one-tool group (bags off) shows «חדש» when that tool is new", async () => {
    state.newTools = new Set(["/producer/dashboard/group-buys"]);
    render(<ToolsPage />);
    const card = await screen.findByTestId("tool-group-group-buys");
    expect(within(card).getAllByTestId("new-tool-pill")).toHaveLength(1);
    expect(within(screen.getByTestId("tool-group-events")).queryByTestId("new-tool-pill")).toBeNull();
  });

  // MEH-2728, moved here from DashboardOrganizerTabs (MEH-3669): that test read
  // tools/page.js as text and stopped seeing the hrefs once they moved into
  // the group items. This one renders the page, opens every card, and takes
  // the spokes from what is on screen.
  it("every tool the page links to keeps the «כלים» tab lit", async () => {
    state.rescue = true;
    const { unmount } = render(<ToolsPage />);
    await screen.findByTestId("tools-grid");
    for (const btn of within(screen.getByTestId("tools-grid")).queryAllByRole("button")) fireEvent.click(btn);
    // Only dashboard spokes keep the tab lit (the guides card sits outside
    // the grid and links public pages).
    const spokes = [...new Set(hrefs(screen.getByTestId("tools-grid")))].filter((h) => h.startsWith("/producer/dashboard"));
    unmount();
    expect(spokes).toEqual(expect.arrayContaining([
      "/producer/dashboard/events", "/producer/dashboard/experiences", "/producer/dashboard/group-buys",
      "/producer/dashboard/rescue", "/producer/dashboard/reviews", "/producer/dashboard/recipes",
      "/producer/dashboard/share",
      "/producer/dashboard/offer", // MEH-3785
      "/producer/dashboard/punch-card",
    ]));
    // Opened from «שיתוף», one step further in.
    for (const spoke of [...spokes, "/producer/dashboard/qr-card"]) {
      NAV.pathname = spoke;
      const view = render(<DashboardLayout><div /></DashboardLayout>);
      expect(screen.getByTestId("dashboard-tab-tools").getAttribute("aria-current"), spoke).toBe("page");
      view.unmount();
    }
  });
});
