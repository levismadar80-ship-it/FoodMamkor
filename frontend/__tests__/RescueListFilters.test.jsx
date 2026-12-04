/**
 * The /rescue chip row (04/12/2026, Sapir's placement א): drawn only when two
 * or more chips would each still show a bag; a tap filters the list; the home
 * module (`limit`) never shows it. 0 / 1 / many bags × no chip / chip picked.
 *
 * Shown red against a broken build (PR body): the row's `withChips` gate
 * forced true -> "one bag draws no row"; `filterBags` skipped -> "a tap
 * filters the list".
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";

import { renderHe as render } from "./helpers/render-with-he";
import he from "../messages/he.json";
import { israelToday } from "@/lib/israel-date";

const fetchOffers = vi.fn();
vi.mock("@/lib/rescue", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, rescueBagsEnabled: () => true, fetchOffers: (...a) => fetchOffers(...a) };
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
    producer: { id: `p-${id}`, name: `עסק ${id}`, city: "חיפה", location_city: "חיפה", ...producer },
    typical_items: [],
    distance_km: null,
  };
}

const MANY = [
  offer("1", { kosher_verified: true, category_slug: "bread" }),
  offer("2", { category_slug: "veg" }),
  offer("3", { kosher_verified: true, category_slug: "prepared" }),
];

beforeEach(() => fetchOffers.mockReset());

describe("RescueList filter chips", () => {
  it("0 bags: no row, the empty state", async () => {
    fetchOffers.mockResolvedValue([]);
    render(<RescueList />);
    await screen.findByTestId("rescue-list-empty");
    expect(screen.queryByTestId("rescue-filters")).toBeNull();
  });

  it("one bag draws no row", async () => {
    fetchOffers.mockResolvedValue([MANY[0]]);
    render(<RescueList />);
    await screen.findByTestId("rescue-list-rows");
    expect(screen.queryByTestId("rescue-filters")).toBeNull();
  });

  it("many bags: only chips that match a bag are drawn", async () => {
    fetchOffers.mockResolvedValue(MANY);
    render(<RescueList />);
    const row = await screen.findByTestId("rescue-filters");
    expect(row.textContent).toContain(f.kosher);
    expect(row.textContent).toContain(f.bakery);
    expect(row.textContent).not.toContain(f.vegan);
    expect(row.textContent).not.toContain(f.deli);
    // All three are today's, so «מחר» would empty the list.
    expect(row.textContent).not.toContain(f.tomorrow);
  });

  it("a tap filters the list, and «הכל» brings it back", async () => {
    fetchOffers.mockResolvedValue(MANY);
    render(<RescueList />);
    await screen.findByTestId("rescue-filters");
    fireEvent.click(screen.getByRole("button", { name: f.kosher }));
    await waitFor(() => expect(screen.queryByText("עסק 2")).toBeNull());
    expect(screen.getByText("עסק 1")).toBeTruthy();
    expect(screen.getByText("עסק 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: f.all }));
    await screen.findByText("עסק 2");
  });

  it("the home module (limit) never shows the row", async () => {
    fetchOffers.mockResolvedValue(MANY);
    render(<RescueList limit={3} />);
    await screen.findByTestId("rescue-list-rows");
    expect(screen.queryByTestId("rescue-filters")).toBeNull();
  });
});
