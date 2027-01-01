/**
 * The /rescue «סינון» button and panel (04/12/2026, Sapir: like Too Good To
 * Go): the button shows only when two or more options would each still show
 * a bag; a choice filters the list live; the home module (`limit`) never
 * shows it. 0 / 1 / many bags × panel closed / open.
 *
 * Shown red against a broken build (PR body): the `withChips` gate forced
 * true -> "one bag: no button"; `filterBags` skipped -> "a switch filters
 * the list".
 */
import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { asDesktop, withTopBar } from "./helpers/top-bar";

import { HeIntl } from "./helpers/render-with-he";
import he from "../messages/he.json";
import Pressable from "@/components/ui/Pressable";
import { useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { israelToday } from "@/lib/israel-date";
import { clearUserLocation, setUserLocation } from "@/lib/user-location";

const show = withTopBar("/rescue", HeIntl);

const fetchOffers = vi.fn();
// The heart of the row (CardHeart) reads the session.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/lib/rescue", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    rescueBagsEnabled: () => true,
    fetchOffers: (...a) => fetchOffers(...a),
  };
});
// The Israel day, moved by a test to cross midnight (the no-match cell).
let fakeDay = null;
// The minute the list reads the pickup hours at; null = the real clock.
let fakeNow = null;
vi.mock("@/lib/use-israel-today", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, default: () => fakeDay ?? israelToday(), useNow: () => fakeNow ?? new Date() };
});
vi.mock("@/components/CitySearch", () => ({ default: ({ value, onChange, onSubmit, onClear }) => (
  <div>
    <input data-testid="rescue-city-draft" value={value} onChange={(e) => onChange(e.target.value)} />
    {/* eslint-disable-next-line design-system/no-html-button -- a test double, not a control on the site */}
    <button type="button" data-testid="rescue-city-suggestion" onClick={() => {
      onChange("חיפה");
      onSubmit("חיפה");
    }}>חיפה</button>
    {/* eslint-disable-next-line design-system/no-html-button -- a test double, not a control on the site */}
    <button type="button" data-testid="rescue-city-clear" onClick={() => { onChange(""); onClear(); }}>ניקוי יעד</button>
  </div>
) }));
vi.mock("@/i18n/navigation", () => ({
  // A business card prefetches on intent (useIntentPrefetch → useRouter).
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ href, children, ...rest }) => (
    // eslint-disable-next-line design-system/no-html-anchor -- a test double, not a control on the site
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));

const { default: RescueList } = await import("@/components/rescue/RescueList");

const HOUR = 3_600_000;
const f = he.rescue.list.filters;

function offer(id, producer) {
  const now = Date.now();
  return {
    id,
    date: israelToday(),
    qty_left: 2,
    qty_total: 4,
    price_agorot: 1500,
    pickup_start: new Date(now + HOUR).toISOString(),
    pickup_end: new Date(now + 2 * HOUR).toISOString(),
    cancel_until: new Date(now + HOUR / 2).toISOString(),
    producer: {
      id: `p-${id}`,
      name: `עסק ${id}`,
      city: "חיפה",
      location_city: "חיפה",
      ...producer,
    },
    typical_items: [],
    distance_km: null,
  };
}

const MANY = [
  offer("1", { kosher_verified: true, category_slug: "bread" }),
  offer("2", { category_slug: "veg" }),
  offer("3", { kosher_verified: true, category_slug: "prepared" }),
];

beforeEach(() => {
  fetchOffers.mockReset();
  fakeDay = null;
  fakeNow = null;
});

it("a suggestion commits its complete city, and clear removes the committed city", async () => {
  fetchOffers.mockResolvedValue([]);
  show(<RescueList initialCity="תל אביב" />);
  await screen.findByTestId("rescue-list-empty");
  const before = fetchOffers.mock.calls.length;
  // A button on the row, as on every list page; the typing is in its window.
  expect(screen.queryByTestId("rescue-city-draft")).toBeNull();
  fireEvent.click(screen.getByTestId("header-bar-location"));
  fireEvent.change(screen.getByTestId("rescue-city-draft"), { target: { value: "חי" } });
  expect(fetchOffers).toHaveBeenCalledTimes(before);
  fireEvent.click(screen.getByTestId("rescue-city-suggestion"));
  await waitFor(() => expect(fetchOffers.mock.lastCall[0]).toMatchObject({ city: "חיפה" }));
  fireEvent.click(screen.getByTestId("header-bar-location"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: he.modals.location.clear_location }));
  await waitFor(() => expect(fetchOffers.mock.lastCall[0].city).toBeUndefined());
});

it("keeps bag imagery compact without hiding pickup, price, or stock", async () => {
  fetchOffers.mockResolvedValue([MANY[0]]);
  show(<RescueList />);
  expect(await screen.findByTestId("rescue-row-image")).toHaveAttribute("data-offer-media", "thumbnail");
  expect(screen.getByTestId("rescue-row-pickup")).toHaveTextContent(he.rescue.row.pickup_label);
  expect(screen.getByTestId("rescue-row-price")).toBeVisible();
  expect(screen.getByTestId("rescue-row-stock")).toBeVisible();
});

const dayAfterToday = () => new Date(Date.parse(`${israelToday()}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

describe("RescueList filters", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("a computer, 0 bags: no button, the empty state", async () => {
    asDesktop();
    fetchOffers.mockResolvedValue([]);
    show(<RescueList />);
    await screen.findByTestId("rescue-list-empty");
    expect(screen.queryByTestId("header-filters-button")).toBeNull();
  });

  it("a computer, one bag: no button", async () => {
    asDesktop();
    fetchOffers.mockResolvedValue([MANY[0]]);
    show(<RescueList />);
    await screen.findByTestId("rescue-list-rows");
    expect(screen.queryByTestId("header-filters-button")).toBeNull();
  });

  // MEH-4821 (31/12 sweep): one bag has nothing to narrow, and the panel
  // «סינון» opened was empty. The button goes and its place in the header stays.
  it("a phone, one bag: no «סינון»", async () => {
    fetchOffers.mockResolvedValue([MANY[0]]);
    show(<RescueList />);
    await screen.findByTestId("rescue-list-rows");
    expect(screen.queryByTestId("header-filters-button")).toBeNull();
  });

  it("many bags: the panel opens on tap and offers only what matches a bag", async () => {
    fetchOffers.mockResolvedValue(MANY);
    show(<RescueList />);
    expect(screen.queryByTestId("rescue-filters-sheet")).toBeNull();
    fireEvent.click(await screen.findByTestId("header-filters-button"));
    const panel = await screen.findByTestId("rescue-filters-sheet");
    expect(screen.getByRole("dialog", { name: he.filters.sheet.title })).toContainElement(panel);
    expect(within(panel).getByTestId("rescue-filters-kosher")).not.toBeNull();
    expect(within(panel).queryByTestId("rescue-filters-vegan")).toBeNull();
    // The kinds are on the row only, and only those a bag has.
    expect(within(panel).queryByTestId("rescue-filters-bakery")).toBeNull();
    expect(within(screen.getByTestId("rescue-types")).getAllByRole("button").map((chip) => chip.textContent))
      .toEqual([f.all, f.meal, f.bakery, he.map_category_chips.produce]);
    // All three are today's, so a day choice would say nothing: no day group.
    expect(within(panel).queryByTestId("rescue-filters-day")).toBeNull();
  });

  it("a switch filters the list, the button counts it, «ניקוי הכל» brings it back", async () => {
    fetchOffers.mockResolvedValue(MANY);
    show(<RescueList />);
    fireEvent.click(await screen.findByTestId("header-filters-button"));
    fireEvent.click(screen.getByTestId("rescue-filters-kosher"));
    await waitFor(() => expect(screen.queryByText("עסק 2")).toBeNull());
    expect(screen.getByText("עסק 1")).toBeTruthy();
    expect(screen.getByText("עסק 3")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^הצגת .*סל/ }).textContent).toBe(
      "הצגת שני סלים",
    );
    expect(screen.getByTestId("header-filters-button")).toHaveTextContent("1");
    fireEvent.click(screen.getByRole("button", { name: he.filters.sheet.clear }));
    await screen.findByText("עסק 2");
  });

  // Fixed instants (winter, UTC+2): the hours shown do not depend on when the suite runs.
  const between = (row, start, end) => ({ ...row, pickup_start: `2027-01-05T${start}:00Z`, pickup_end: `2027-01-05T${end}:00Z` });
  const EARLY = new Date("2027-01-05T06:00:00Z");

  it("an hour that passes while the list is open: the bag leaves «עד 12:00» and stays in «הכול»", async () => {
    fakeNow = EARLY;
    fetchOffers.mockResolvedValue([between(MANY[0], "07:00", "17:00"), between(MANY[1], "16:00", "18:00")]);
    const view = show(<RescueList />);
    fireEvent.click(await screen.findByTestId("header-filters-button"));
    const hours = within(await screen.findByTestId("rescue-filters-hours"));
    fireEvent.click(hours.getAllByRole("radio").find((radio) => radio.dataset.value === "until_12"));
    await waitFor(() => expect(screen.queryByText("עסק 2")).toBeNull());
    expect(screen.getByText("עסק 1")).toBeTruthy();
    fakeNow = new Date("2027-01-05T15:00:00Z"); // 17:00
    view.rerender(<RescueList />);
    expect((await screen.findByTestId("rescue-list-no-match")).textContent).toContain(f.no_match);
    fireEvent.click(hours.getByRole("radio", { name: f.all }));
    await screen.findByText("עסק 1");
  });

  it("bags at different hours: a range keeps the bags one can collect in it, «הכול» brings the rest back", async () => {
    fakeNow = EARLY;
    fetchOffers.mockResolvedValue([between(MANY[0], "10:30", "12:00"), between(MANY[1], "16:00", "18:00"), between(MANY[2], "17:00", "19:00")]);
    show(<RescueList />);
    fireEvent.click(await screen.findByTestId("header-filters-button"));
    const hours = within(await screen.findByTestId("rescue-filters-hours"));
    // No bag before 12:00, so that range is not offered.
    expect(hours.getAllByRole("radio").map((r) => r.dataset.value)).toEqual(["all", "12_to_16", "16_to_20", "from_20"]);
    fireEvent.click(hours.getByRole("radio", { name: /16:00–20:00/ }));
    await waitFor(() => expect(screen.queryByText("עסק 1")).toBeNull());
    expect(screen.getByText("עסק 2")).toBeTruthy();
    expect(screen.getByText("עסק 3")).toBeTruthy();
    expect(screen.getByTestId("rescue-active-16_to_20")).toHaveTextContent("16:00–20:00");
    fireEvent.click(hours.getByRole("radio", { name: f.all }));
    await screen.findByText("עסק 1");
  });

  it("bags at the same hours: no hours to choose, even when the window touches two ranges", async () => {
    fakeNow = EARLY;
    fetchOffers.mockResolvedValue(MANY.map((row) => between(row, "17:00", "19:00")));
    show(<RescueList />);
    fireEvent.click(await screen.findByTestId("header-filters-button"));
    await screen.findByTestId("rescue-filters-sheet");
    expect(screen.queryByTestId("rescue-filters-hours")).toBeNull();
  });

  it("a kind on the row filters the list, stays out of the «סינון» count, and «הכול» brings the rest back", async () => {
    fetchOffers.mockResolvedValue(MANY);
    show(<RescueList />);
    const row = await screen.findByTestId("rescue-types");
    fireEvent.click(within(row).getByRole("button", { name: f.bakery }));
    await waitFor(() => expect(screen.queryByText("עסק 2")).toBeNull());
    expect(screen.getByTestId("header-filters-button")).not.toHaveTextContent("1");
    // «ניקוי» in the panel clears what the panel holds, not the row.
    fireEvent.click(screen.getByTestId("header-filters-button"));
    fireEvent.click(screen.getByTestId("rescue-filters-kosher"));
    fireEvent.click(screen.getByRole("button", { name: he.filters.sheet.clear }));
    expect(screen.queryByText("עסק 2")).toBeNull();
    fireEvent.click(within(row).getByText(f.all));
    await screen.findByText("עסק 2");
  });

  it("one kind of bag: no row", async () => {
    fetchOffers.mockResolvedValue([MANY[0], offer("5", { category_slug: "bread" })]);
    show(<RescueList />);
    await screen.findByTestId("rescue-list-rows");
    expect(screen.queryByTestId("rescue-types")).toBeNull();
  });

  it("one kind beside a bag of no kind: the row still narrows the list", async () => {
    fetchOffers.mockResolvedValue([MANY[0], offer("5", { category_slug: "bread" }), offer("6", {})]);
    show(<RescueList />);
    fireEvent.click(within(await screen.findByTestId("rescue-types")).getByRole("button", { name: f.bakery }));
    await waitFor(() => expect(screen.queryByText("עסק 6")).toBeNull());
  });

  it("a picked kind is still named when a new location brings one bag", async () => {
    fetchOffers.mockResolvedValue(MANY);
    show(<RescueList />);
    fireEvent.click(within(await screen.findByTestId("rescue-types")).getByRole("button", { name: f.bakery }));
    fetchOffers.mockResolvedValue([MANY[1]]);
    act(() => setUserLocation(32.8, 35));
    await waitFor(() => expect(within(screen.getByTestId("rescue-types")).getAllByRole("button")).toHaveLength(2));
    expect(within(screen.getByTestId("rescue-types")).getByRole("button", { name: f.bakery })).toHaveAttribute("aria-pressed", "true");
    clearUserLocation();
  });

  it("«הצגת N סלים» closes the panel", async () => {
    fetchOffers.mockResolvedValue(MANY);
    show(<RescueList />);
    fireEvent.click(await screen.findByTestId("header-filters-button"));
    fireEvent.click(screen.getByRole("button", { name: /^הצגת .*סל/ }));
    await waitFor(() =>
      expect(screen.queryByTestId("rescue-filters-sheet")).toBeNull(),
    );
  });

  it("the home module (limit) never shows the button", async () => {
    fetchOffers.mockResolvedValue(MANY);
    show(<RescueList limit={3} />);
    await screen.findByTestId("rescue-list-rows");
    expect(screen.queryByTestId("header-filters-button")).toBeNull();
  });

  it("a choice that the data moved away from: a «no match» line and the way back, never a blank", async () => {
    const tomorrow = dayAfterToday();
    const rows = [
      offer("1", { category_slug: "bread" }),
      { ...offer("2", { category_slug: "veg" }), date: tomorrow },
    ];
    fetchOffers.mockResolvedValue(rows);
    const view = show(<RescueList />);
    fireEvent.click(await screen.findByTestId("header-filters-button"));
    fireEvent.click(within(screen.getByTestId("rescue-filters-day")).getByText(he.events.list.when_tomorrow));
    await waitFor(() => expect(screen.queryByText("עסק 1")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /^הצגת .*סל/ }));
    // Midnight: tomorrow's bag is today's now, so «מחר» matches nothing.
    fakeDay = tomorrow;
    view.rerender(<RescueList />);
    const none = await screen.findByTestId("rescue-list-no-match");
    expect(none.textContent).toContain(f.no_match);
    expect(screen.getByTestId("header-filters-button")).toBeTruthy();
    fireEvent.click(within(none).getByText(he.search.offer_scope.all_bags));
    await screen.findByText("עסק 2");
  });
});


function RescueAreaProbe() {
  const toolbar = useHeaderDiscoveryToolbar("/rescue");
  return toolbar?.onLocation && (
    <Pressable onClick={(event) => { event.currentTarget.focus(); toolbar.onLocation(); }}>
      {/* As DiscoverySearchBar: one empty city label, decided by the bar (MEH-3080). */}
      {toolbar.locationLabel || he.home.location.choose_locality}
    </Pressable>
  );
}

describe("shared mobile Rescue toolbar", () => {
  it("opens the shared area picker without delivery choices and commits or clears the list city", async () => {
    fetchOffers.mockResolvedValue(MANY);
    show(<><RescueAreaProbe /><RescueList /></>);
    // The header's button; the bar's own is hidden by CSS on a phone.
    await waitFor(() => expect(screen.getAllByRole("button", { name: he.home.location.choose_locality }).length).toBeGreaterThan(0));
    const [trigger] = screen.getAllByRole("button", { name: he.home.location.choose_locality });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: he.modals.location.title });
    expect(within(dialog).queryByText("משלוח בלבד")).toBeNull();
    fireEvent.click(screen.getByTestId("rescue-city-suggestion"));
    await waitFor(() => expect(fetchOffers.mock.lastCall[0].city).toBe("חיפה"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
    expect(trigger.textContent).toBe("חיפה");

    fireEvent.click(trigger);
    const reopened = await screen.findByRole("dialog", { name: he.modals.location.title });
    expect(within(reopened).getByTestId("rescue-city-draft").value).toBe("חיפה");
    fireEvent.click(within(reopened).getByRole("button", { name: he.modals.location.clear_location }));
    await waitFor(() => expect(fetchOffers.mock.lastCall[0].city).toBeUndefined());
    expect(trigger.textContent).toBe(he.home.location.choose_locality);
  });
  // Sapir 28/12: the header's city button says «בחרו עיר»; the earlier city is
  // first in the window it opens, and one press there filters by it.
  it("offers the saved city in the window, and one press filters by it", async () => {
    localStorage.setItem("user_city", "חיפה");
    fetchOffers.mockResolvedValue(MANY);
    show(<><RescueAreaProbe /><RescueList /></>);
    fireEvent.click((await screen.findAllByRole("button", { name: he.home.location.choose_locality }))[0]);
    const dialog = await screen.findByRole("dialog", { name: he.modals.location.title });
    expect(fetchOffers.mock.lastCall[0].city).toBeUndefined();
    fireEvent.click(within(dialog).getByRole("button", { name: "ממשיכים עם חיפה" }));
    await waitFor(() => expect(fetchOffers.mock.lastCall[0].city).toBe("חיפה"));
    localStorage.removeItem("user_city");
  });
  // Until 31/12 the button stayed here and opened a panel with nothing in it.
  it.each([["zero", []], ["one", [MANY[0]]]])("%s offers: the Area picker stays, and no «סינון» opens an empty panel", async (_label, offers) => {
    fetchOffers.mockResolvedValue(offers);
    show(<RescueList />);
    await screen.findByTestId(offers.length ? "rescue-list-rows" : "rescue-list-empty");
    expect(screen.queryByRole("button", { name: he.filters.sheet.title })).toBeNull();
    expect(screen.getByTestId("header-bar-location")).toBeTruthy();
  });

  it("many offers: available day, type/diet and sort stay independent of the selected area", async () => {
    const tomorrow = dayAfterToday();
    fetchOffers.mockResolvedValue([...MANY, { ...offer("4", { category_slug: "bread" }), date: tomorrow }]);
    show(<RescueList initialCity="חיפה" />);
    await screen.findByText("עסק 4");
    fireEvent.click(screen.getByRole("button", { name: `${he.filters.sheet.title} · חיפה` }));
    const panel = await screen.findByTestId("rescue-filters-sheet");
    const scope = within(panel);
    expect(scope.queryByTestId("rescue-city-draft")).toBeNull();
    expect(scope.getByTestId("rescue-filters-day")).toBeTruthy();
    expect(scope.getByTestId("rescue-filters-kosher")).toBeTruthy();
    const order = () => within(scope.getByTestId("rescue-mobile-sort")).getByRole("radio", { checked: true }).dataset.value;
    fireEvent.click(within(scope.getByTestId("rescue-mobile-sort")).getByRole("radio", { name: he.producers.sort.price_asc }));
    expect(screen.getByTestId("rescue-list-sort").value).toBe("cheap");
    fireEvent.click(scope.getByTestId("rescue-filters-kosher"));
    expect(screen.queryByText("עסק 2")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: he.filters.sheet.clear }));
    await screen.findByText("עסק 2");
    expect(order()).toBe("time");
    expect(fetchOffers.mock.lastCall[0].city).toBe("חיפה");
  });

  it("the home module never registers as /rescue", async () => {
    fetchOffers.mockResolvedValue(MANY);
    show(<RescueList limit={3} />);
    await screen.findByTestId("rescue-list-rows");
    expect(screen.queryByTestId("header-bar-location")).toBeNull();
  });
});

describe("the bags the server already read (/rescue)", () => {
  const never = () => new Promise(() => {});

  it.each([
    ["no bags", [], 0],
    ["one bag", [MANY[0]], 1],
    ["many bags", MANY, 3],
  ])("%s: on the first paint, with no loading rows, while the browser asks again", (_name, rows, count) => {
    fetchOffers.mockImplementation(never);
    show(<RescueList initialOffers={rows} initialBusinesses={[]} />);
    expect(screen.queryByTestId("rescue-list-loading")).toBeNull();
    expect(screen.queryAllByTestId("rescue-row-price")).toHaveLength(count);
    expect(Boolean(screen.queryByTestId("rescue-list-empty"))).toBe(count === 0);
    expect(fetchOffers).toHaveBeenCalledTimes(1);
  });

  it("the browser's answer replaces them: a bag sold since is gone", async () => {
    fetchOffers.mockResolvedValue([MANY[1]]);
    show(<RescueList initialOffers={MANY} />);
    await waitFor(() => expect(screen.getAllByTestId("rescue-row-price")).toHaveLength(1));
  });

  it("yesterday's bag in a page kept overnight is not listed", () => {
    fetchOffers.mockImplementation(never);
    show(<RescueList initialOffers={[{ ...MANY[0], date: "2020-01-01" }]} />);
    expect(screen.queryByTestId("rescue-row-price")).toBeNull();
  });

  it("the server could not ask: the loading rows, as before", () => {
    fetchOffers.mockImplementation(never);
    show(<RescueList />);
    expect(screen.getByTestId("rescue-list-loading")).toBeVisible();
  });
});
