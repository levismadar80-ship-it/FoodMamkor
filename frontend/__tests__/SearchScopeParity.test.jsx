/**
 * What the header's search says is what it searches (Sapir 22/12: the events
 * page had a search bar that answered for the whole site and never for the
 * events on it). Runs the real pages:
 *   - every hub tab has an entry in SEARCH_SCOPES, and both locales its words;
 *   - the page hands the header a search named by that entry;
 *   - committing a query leaves only rows of that page, in any word form;
 *   - no match says so and offers the way back and the whole site;
 *   - an empty page hands over no search, so the bar is the site's again.
 * A new list page with no entry, or one that never registers, fails here.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";

import { renderHe } from "./helpers/render-with-he";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { HUB_TABS } from "@/components/ListingHubTabs";
import { SEARCH_SCOPES } from "@/lib/offer-search";
import { useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { israelToday } from "@/lib/israel-date";
import api from "@/lib/api";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => window.location.pathname,
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => window.location.pathname,
  // eslint-disable-next-line design-system/no-html-anchor -- test stand-in for next-intl's Link
  Link: ({ href, children, ...rest }) => <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>,
}));
vi.mock("@/components/SaveButton", () => ({ default: () => null }));
const fetchOffers = vi.fn();
vi.mock("@/lib/rescue", async (importOriginal) => ({
  ...(await importOriginal()),
  rescueBagsEnabled: () => true,
  fetchOffers: (...args) => fetchOffers(...args),
}));

const { default: EventsClient } = await import("@/app/[locale]/events/EventsClient");
const { default: GroupBuysClient } = await import("@/app/[locale]/group-buys/GroupBuysClient");
const { default: RescueList } = await import("@/components/rescue/RescueList");

// One fixed noon: what is upcoming never depends on when the suite runs.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-12-22T10:00:00Z"));

const soon = () => new Date(Date.now() + 5 * 86_400_000).toISOString();
const event = (id, title) => ({
  id, title, event_date: soon().slice(0, 10), event_time: "10:00", city: "חיפה", category: null,
  price: 0, producer_name: `משק ${id}`, description: "", status: "active",
});
const group = (id, title) => ({
  id, title, product_name: title, status: "open", city: "חיפה", deadline: soon(), pickup_date: soon().slice(0, 10),
  producer_name: `משק ${id}`, min_quantity: 5, current_quantity: 1, price: 20, regular_price: 30, unit: "ק\"ג",
});
const bag = (id, title) => ({
  // eslint-disable-next-line no-restricted-syntax -- a test fixture on the page's own clock; nothing is hydrated here
  id, date: israelToday(), item_name: title, qty_left: 2, qty_total: 4, price_agorot: 1500, typical_items: [],
  pickup_start: new Date(Date.now() + 3_600_000).toISOString(), pickup_end: new Date(Date.now() + 7_200_000).toISOString(),
  cancel_until: new Date(Date.now() + 1_800_000).toISOString(), distance_km: null,
  producer: { id: `p-${id}`, name: `משק ${id}`, city: "חיפה", location_city: "חיפה" },
});

/** Each page as the site draws it, and one row of it. */
const PAGES = {
  "/events": { page: <EventsClient defaultTab="events" />, row: event },
  "/experiences": { page: <EventsClient defaultTab="experiences" />, row: event },
  "/group-buys": { page: <GroupBuysClient />, row: group },
  "/rescue": { page: <RescueList />, row: bag },
};
const TITLES = ["גבינות מהגליל", "לחם מחמצת"];

let toolbar;
function HeaderSpy({ route }) {
  toolbar = useHeaderDiscoveryToolbar(route);
  return null;
}
const commit = (query) => act(async () => {
  const form = toolbar.scopedSearch({ close: () => {}, searchSite: () => {} });
  form.props.onCommit(query);
});

function open(route, rows, search = "") {
  window.history.replaceState(null, "", route + search);
  fetchOffers.mockResolvedValue(rows);
  api.get.mockImplementation(async (path) => ({
    data: /counts$/.test(path) ? { open: rows.length, reached: 0, closed: 0 } : path.startsWith("/categories") ? [] : rows,
  }));
  return renderHe(
    <SWRConfig value={{ provider: () => new Map() }}>
      <HeaderSpy route={route} />
      {PAGES[route].page}
    </SWRConfig>,
  );
}

beforeEach(() => { toolbar = undefined; });

it("every hub tab says what its search covers, in both languages", () => {
  expect(Object.keys(SEARCH_SCOPES).sort()).toEqual(HUB_TABS.map((tab) => tab.href).sort());
  expect(Object.keys(PAGES).sort()).toEqual(Object.keys(SEARCH_SCOPES).sort());
  for (const { label, placeholder } of Object.values(SEARCH_SCOPES)) {
    for (const messages of [he, en]) {
      expect(messages.search.offer_scope[label]).toBeTruthy();
      expect(messages.search.offer_scope[placeholder]).toBeTruthy();
    }
  }
});

describe.each(Object.keys(PAGES))("%s", (route) => {
  const rows = () => TITLES.map((title, i) => PAGES[route].row(`${i + 1}`, title));

  it("names its own search, finds its own rows in any word form, and keeps the query in the address", async () => {
    open(route, rows());
    expect(await screen.findByText(TITLES[1])).toBeInTheDocument();
    await waitFor(() => expect(toolbar?.scopedSearch).toBeTypeOf("function"));
    expect(toolbar.searchLabel).toBe(he.search.offer_scope[SEARCH_SCOPES[route].label]);
    await commit("גבינה");
    expect(screen.getByText(TITLES[0])).toBeInTheDocument();
    expect(screen.queryByText(TITLES[1])).toBeNull();
    await waitFor(() => expect(new URLSearchParams(window.location.search).get("q")).toBe("גבינה"));
  });

  it("opens filtered from the address, as after Back", async () => {
    open(route, rows(), `?q=${encodeURIComponent("גבינה")}`);
    expect(await screen.findByText(TITLES[0])).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(TITLES[1])).toBeNull());
  });

  it("no match: says so, clears back to the list, and offers the whole site", async () => {
    open(route, rows());
    await screen.findByText(TITLES[0]);
    await commit("אננס");
    expect(screen.queryByText(TITLES[0])).toBeNull();
    expect(screen.getByTestId("offer-search-site-wide")).toHaveAttribute("href", `/producers?q=${encodeURIComponent("אננס")}`);
    fireEvent.click(screen.getByRole("button", { name: he.search.offer_scope.clear }));
    expect(await screen.findByText(TITLES[0])).toBeInTheDocument();
  });

  it("nothing on the page: the bar goes back to the whole site's search", async () => {
    open(route, []);
    await waitFor(() => expect(route === "/rescue" ? fetchOffers : api.get).toHaveBeenCalled());
    await waitFor(() => expect(toolbar).toBeTruthy());
    await waitFor(() => expect(toolbar.scopedSearch).toBeUndefined());
    expect(toolbar.searchLabel).toBeUndefined();
  });
});
