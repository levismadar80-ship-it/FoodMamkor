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
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import { renderHe as render } from "./helpers/render-with-he";
import he from "../messages/he.json";
import { israelToday } from "@/lib/israel-date";

const fetchOffers = vi.fn();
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
vi.mock("@/lib/use-israel-today", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, default: () => fakeDay ?? israelToday() };
});
vi.mock("@/components/CitySearch", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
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
});

describe("RescueList filters", () => {
  it("0 bags: no button, the empty state", async () => {
    fetchOffers.mockResolvedValue([]);
    render(<RescueList />);
    await screen.findByTestId("rescue-list-empty");
    expect(screen.queryByTestId("rescue-filters")).toBeNull();
  });

  it("one bag: no button", async () => {
    fetchOffers.mockResolvedValue([MANY[0]]);
    render(<RescueList />);
    await screen.findByTestId("rescue-list-rows");
    expect(screen.queryByTestId("rescue-filters")).toBeNull();
  });

  it("many bags: the panel opens on tap and offers only what matches a bag", async () => {
    fetchOffers.mockResolvedValue(MANY);
    render(<RescueList />);
    expect(screen.queryByTestId("rescue-filters-sheet")).toBeNull();
    fireEvent.click(await screen.findByTestId("rescue-filters"));
    const panel = await screen.findByTestId("rescue-filters-sheet");
    expect(within(panel).getByText(he.filters.sheet.title)).toBeTruthy();
    expect(within(panel).queryByTestId("rescue-filters-kosher")).not.toBeNull();
    expect(within(panel).queryByTestId("rescue-filters-bakery")).not.toBeNull();
    expect(within(panel).queryByTestId("rescue-filters-vegan")).toBeNull();
    expect(within(panel).queryByTestId("rescue-filters-deli")).toBeNull();
    // All three are today's, so a day choice would say nothing: no day group.
    expect(within(panel).queryByTestId("rescue-filters-day")).toBeNull();
  });

  it("a switch filters the list, the button counts it, «ניקוי הכל» brings it back", async () => {
    fetchOffers.mockResolvedValue(MANY);
    render(<RescueList />);
    fireEvent.click(await screen.findByTestId("rescue-filters"));
    fireEvent.click(screen.getByTestId("rescue-filters-kosher"));
    await waitFor(() => expect(screen.queryByText("עסק 2")).toBeNull());
    expect(screen.getByText("עסק 1")).toBeTruthy();
    expect(screen.getByText("עסק 3")).toBeTruthy();
    expect(screen.getByTestId("rescue-filters-apply").textContent).toBe(
      "הצגת שני סלים",
    );
    expect(screen.getByTestId("rescue-filters-count").textContent).toBe("1");
    fireEvent.click(screen.getByTestId("rescue-filters-clear"));
    await screen.findByText("עסק 2");
  });

  it("«הצגת N סלים» closes the panel", async () => {
    fetchOffers.mockResolvedValue(MANY);
    render(<RescueList />);
    fireEvent.click(await screen.findByTestId("rescue-filters"));
    fireEvent.click(screen.getByTestId("rescue-filters-apply"));
    await waitFor(() =>
      expect(screen.queryByTestId("rescue-filters-sheet")).toBeNull(),
    );
  });

  it("the home module (limit) never shows the button", async () => {
    fetchOffers.mockResolvedValue(MANY);
    render(<RescueList limit={3} />);
    await screen.findByTestId("rescue-list-rows");
    expect(screen.queryByTestId("rescue-filters")).toBeNull();
  });

  it("a choice that the data moved away from: a «no match» line and the way back, never a blank", async () => {
    const today = israelToday();
    const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const rows = [
      offer("1", { category_slug: "bread" }),
      { ...offer("2", { category_slug: "veg" }), date: tomorrow },
    ];
    fetchOffers.mockResolvedValue(rows);
    const view = render(<RescueList />);
    fireEvent.click(await screen.findByTestId("rescue-filters"));
    fireEvent.click(within(screen.getByTestId("rescue-filters-day")).getByText(he.events.list.when_tomorrow));
    await waitFor(() => expect(screen.queryByText("עסק 1")).toBeNull());
    fireEvent.click(screen.getByTestId("rescue-filters-apply"));
    // Midnight: tomorrow's bag is today's now, so «מחר» matches nothing.
    fakeDay = tomorrow;
    view.rerender(<RescueList />);
    const none = await screen.findByTestId("rescue-list-no-match");
    expect(none.textContent).toContain(f.no_match);
    expect(screen.getByTestId("rescue-filters")).toBeTruthy();
    fireEvent.click(within(none).getByText(he.filters.sheet.clear));
    await screen.findByText("עסק 2");
  });
});
