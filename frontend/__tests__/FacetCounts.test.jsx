import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, renderHook, screen, act } from "@testing-library/react";

const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...args) => get(...args) } }));
vi.mock("@/lib/use-chip-copy", async () => (await import("./helpers/he-chip-copy")).chipCopyMock);
vi.mock("@/lib/use-badge-copy", async () => (await import("./helpers/he-badge-copy")).badgeCopyMock);
vi.mock("next-intl", () => ({
  useTranslations: () => (key, values) =>
    values && values.count !== undefined ? `${key}#${values.count}` : key,
}));

import FilterSheet from "@/components/FilterSheet";
import { facetCountFor, readFacetCounts, useFacetCounts } from "@/lib/use-facet-counts";

// MEH-4239 (Sapir 22/12): each choice in the «סינון» panel says how many
// businesses it leaves, and a choice that would leave none is not offered.

function sheet(optionCounts, on = {}) {
  render(
    <FilterSheet
      open
      onClose={() => {}}
      chipState={{ categoryKeys: [], ...on }}
      onToggleChip={() => {}}
      resultCount={12}
      onClearAll={() => {}}
      optionCounts={optionCounts}
    />,
  );
}
const option = (key) => screen.queryByTestId(`chip-${key}`);

describe("the numbers in the filter panel", () => {
  it.each([[1], [2], [30]])("%i left: the number is on the choice, and read after its name", (n) => {
    sheet({ vegan: n });
    expect(option("vegan")).toHaveTextContent(String(n));
    expect(option("vegan")).toHaveAccessibleName("מתאים לטבעונים");
    expect(option("vegan")).toHaveAccessibleDescription(expect.stringContaining(`option_count#${n}`));
  });

  it("0 left: the choice is not offered, and a group left empty has no heading", () => {
    sheet({ vegan: 0, vegetarian: 0, gluten_free: 0, lactose_free: 0, no_added_sugar: 0 });
    expect(option("vegan")).toBeNull();
    expect(screen.queryByTestId("filter-group-diet")).toBeNull();
    expect(option("verified")).toBeInTheDocument();
  });

  it("0 left but switched on: it stays, so it can be switched off", () => {
    sheet({ vegan: 0 }, { vegan: true });
    expect(option("vegan")).toHaveAttribute("aria-checked", "true");
  });

  it.each([["no answer yet or a failure", null], ["an answer without this choice", { kosher: 3 }]])(
    "%s: every choice is offered, without a number",
    (_name, counts) => {
      sheet(counts);
      expect(option("vegan")).toHaveTextContent(/^מתאים לטבעונים$/);
      expect(document.querySelector("[data-testid='chip-vegan'] .numeric")).toBeNull();
    },
  );
});

describe("reading the header", () => {
  it("keeps whole numbers only, and answers null to anything that is not an object", () => {
    expect(readFacetCounts('{"vegan":3,"kosher":-1,"x":"9"}')).toEqual({ vegan: 3 });
    for (const raw of [undefined, "", "not json", "[1]", "null"]) expect(readFacetCounts(raw)).toBeNull();
  });

  it("tells a counted 0 from no number", () => {
    expect(facetCountFor({ vegan: 0 }, "vegan")).toBe(0);
    expect(facetCountFor({}, "vegan")).toBeNull();
    expect(facetCountFor(null, "vegan")).toBeNull();
  });
});

describe("useFacetCounts", () => {
  beforeEach(() => { vi.useFakeTimers(); get.mockReset(); });
  afterEach(() => vi.useRealTimers());
  const settle = () => act(() => vi.advanceTimersByTimeAsync(200));

  it("asks once the panel opens, over the page's own list, for one row", async () => {
    get.mockResolvedValue({ headers: { "x-facet-counts": '{"vegan":2}' } });
    const { result, rerender } = renderHook(({ open }) => useFacetCounts(open, { kosher: true }), { initialProps: { open: false } });
    await settle();
    expect(get).not.toHaveBeenCalled();
    rerender({ open: true });
    await settle();
    expect(get).toHaveBeenCalledExactlyOnceWith("/producers", { params: { kosher: true, facets: true, limit: 1, offset: 0 } });
    expect(result.current).toEqual({ vegan: 2 });
  });

  it("a list the server cannot count is not asked about", async () => {
    const { result } = renderHook(() => useFacetCounts(true, null));
    await settle();
    expect(get).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
  });

  it("a failure after an answer drops the old numbers", async () => {
    get.mockResolvedValueOnce({ headers: { "x-facet-counts": '{"vegan":2}' } }).mockRejectedValueOnce(new Error("down"));
    const { result, rerender } = renderHook(({ p }) => useFacetCounts(true, p), { initialProps: { p: {} } });
    await settle();
    expect(result.current).toEqual({ vegan: 2 });
    rerender({ p: { kosher: true } });
    await settle();
    expect(result.current).toBeNull();
  });

  it("a late answer to an older list does not replace the newer one", async () => {
    let late;
    get.mockReturnValueOnce(new Promise((r) => { late = r; })).mockResolvedValueOnce({ headers: { "x-facet-counts": '{"vegan":1}' } });
    const { result, rerender } = renderHook(({ p }) => useFacetCounts(true, p), { initialProps: { p: {} } });
    await settle();
    rerender({ p: { kosher: true } });
    await settle();
    await act(async () => late({ headers: { "x-facet-counts": '{"vegan":9}' } }));
    expect(result.current).toEqual({ vegan: 1 });
  });
});
