// MEH-4098: /admin/analytics lists the results-page searches that found no
// business («חיפושים שלא מצאו כלום»). States: 0 / 1 / many rows.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import AdminSearchMisses from "@/components/admin/AdminSearchMisses";

const copy = he.admin.analytics;
const mount = (rows) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <AdminSearchMisses rows={rows} />
    </NextIntlClientProvider>,
  );

describe("AdminSearchMisses", () => {
  it("no rows: the empty line, no list", () => {
    mount([]);
    expect(screen.getByText(copy.search_misses)).toBeInTheDocument();
    expect(screen.getByText(copy.search_misses_empty)).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("one row searched once says «פעם אחת»", () => {
    mount([{ query: "קומבוצ'ה", count: 1 }]);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent("קומבוצ'ה");
    expect(items[0]).toHaveTextContent("פעם אחת");
  });

  it("many rows keep the server's order and count each", () => {
    mount([
      { query: "kombucha", count: 3 },
      { query: "שמן זית אשדוד", count: 2 },
    ]);
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["kombucha3 פעמים", "שמן זית אשדודפעמיים"]);
    expect(screen.queryByText(copy.search_misses_empty)).toBeNull();
    expect(screen.queryByText(/ערים שנבחרו/)).toBeNull(); // an answer from before the towns
  });

  it("the towns chosen in a search, and no line when none was", () => {
    mount([
      { query: "קומבוצ'ה", count: 4, cities: [{ city: "רחובות", count: 2 }, { city: "אשדוד", count: 1 }] },
      { query: "טמפה", count: 1, cities: [] },
    ]);
    const [first, second] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent("ערים שנבחרו: רחובות (2), אשדוד (1)");
    expect(second).not.toHaveTextContent("ערים");
  });
});
