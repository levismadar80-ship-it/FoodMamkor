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
    // At the end of the row, outside the button.
    expect(screen.getByText(String(n), { selector: ".numeric" })).toBeVisible();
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
      expect(option("vegan")?.innerHTML).not.toContain("numeric");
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
  const settle = (ms = 200) => act(() => vi.advanceTimersByTimeAsync(ms));

  it("asks before the panel opens, once the page is idle, over the page's own list, for one row", async () => {
    get.mockResolvedValue({ headers: { "x-facet-counts": '{"vegan":2}' } });
    const { result } = renderHook(() => useFacetCounts(false, { kosher: true }));
    expect(result.current).toEqual({ counts: null, settled: false });
    await settle(400);
    expect(get).toHaveBeenCalledExactlyOnceWith("/producers", { params: { kosher: true, facets: true, limit: 1, offset: 0 } });
    expect(result.current).toEqual({ counts: { vegan: 2 }, settled: true });
  });

  it("an open before the idle ask starts it at once, and asks once", async () => {
    get.mockResolvedValue({ headers: { "x-facet-counts": '{"vegan":2}' } });
    const { result, rerender } = renderHook(({ open }) => useFacetCounts(open, {}), { initialProps: { open: false } });
    rerender({ open: true });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(get).toHaveBeenCalledTimes(1);
    await settle(1000);
    expect(get).toHaveBeenCalledTimes(1);
    expect(result.current.counts).toEqual({ vegan: 2 });
  });

  it("a list the server cannot count is not asked about", async () => {
    const { result } = renderHook(() => useFacetCounts(true, null));
    await settle();
    expect(get).not.toHaveBeenCalled();
    expect(result.current).toEqual({ counts: null, settled: true });
  });

  it("a new list keeps the old numbers up, not settled, until its own come", async () => {
    let next;
    get.mockResolvedValueOnce({ headers: { "x-facet-counts": '{"vegan":2}' } }).mockReturnValueOnce(new Promise((r) => { next = r; }));
    const { result, rerender } = renderHook(({ p }) => useFacetCounts(true, p), { initialProps: { p: {} } });
    await settle();
    rerender({ p: { kosher: true } });
    await settle();
    expect(result.current).toEqual({ counts: { vegan: 2 }, settled: false });
    await act(async () => next({ headers: { "x-facet-counts": '{"vegan":1}' } }));
    expect(result.current).toEqual({ counts: { vegan: 1 }, settled: true });
  });

  it("a failure after an answer drops the old numbers, and is settled", async () => {
    get.mockResolvedValueOnce({ headers: { "x-facet-counts": '{"vegan":2}' } }).mockRejectedValueOnce(new Error("down"));
    const { result, rerender } = renderHook(({ p }) => useFacetCounts(true, p), { initialProps: { p: {} } });
    await settle();
    expect(result.current.counts).toEqual({ vegan: 2 });
    rerender({ p: { kosher: true } });
    await settle();
    expect(result.current).toEqual({ counts: null, settled: true });
  });

  it("a late answer to an older list does not replace the newer one", async () => {
    let late;
    get.mockReturnValueOnce(new Promise((r) => { late = r; })).mockResolvedValueOnce({ headers: { "x-facet-counts": '{"vegan":1}' } });
    const { result, rerender } = renderHook(({ p }) => useFacetCounts(true, p), { initialProps: { p: {} } });
    await settle();
    rerender({ p: { kosher: true } });
    await settle();
    await act(async () => late({ headers: { "x-facet-counts": '{"vegan":9}' } }));
    expect(result.current.counts).toEqual({ vegan: 1 });
  });
});

// 26/12 (Sapir, iPhone): «לרגע זה הראה דף עם סינונים אחרים ותוך שנייה התחלף».
// The panel drew every choice while its numbers loaded, then dropped the ones
// that leave nothing. It must open once, with the choices it will keep.
describe("the panel opens once, with the right choices", () => {
  beforeEach(() => { vi.useFakeTimers(); get.mockReset(); });
  afterEach(() => vi.useRealTimers());

  function Page({ open, params }) {
    const { counts, settled } = useFacetCounts(open, params);
    return (
      <FilterSheet open={open} onClose={() => {}} chipState={{ categoryKeys: [] }} onToggleChip={() => {}}
        resultCount={12} onClearAll={() => {}} optionCounts={counts} optionCountsSettled={settled} />
    );
  }
  const shown = () => screen.queryAllByTestId(/^chip-/).map((el) => el.dataset.testid).sort();
  const ZERO_DIET = '{"vegan":0,"vegetarian":0,"gluten_free":0,"lactose_free":0,"no_added_sugar":0,"kosher":3}';

  it("focus on the waiting panel and then its first control never scrolls the page", async () => {
    let answer;
    get.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    try {
      render(<Page open params={{ city: "x" }} />);
      const panel = screen.getByRole("dialog");
      expect(panel).toHaveFocus();
      expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
      focus.mockClear();
      await act(async () => answer({ headers: { "x-facet-counts": ZERO_DIET } }));
      expect(panel).not.toHaveFocus();
      expect(panel).toContainElement(document.activeElement);
      expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    } finally {
      focus.mockRestore();
    }
  });

  it("opened while the numbers load: nothing it will take away is ever drawn", async () => {
    let answer;
    get.mockReturnValue(new Promise((r) => { answer = r; }));
    const frames = [];
    const { rerender } = render(<Page open={false} params={{ city: "x" }} />);
    rerender(<Page open params={{ city: "x" }} />);
    frames.push(shown());
    await act(() => vi.advanceTimersByTimeAsync(500));
    frames.push(shown());
    expect(screen.getByTestId("filter-sheet-choices-pending")).toHaveAttribute("aria-busy", "true");
    // Focus waits on the panel, not on a button that the choices then push down.
    expect(screen.getByRole("dialog")).toHaveFocus();
    await act(async () => answer({ headers: { "x-facet-counts": ZERO_DIET } }));
    expect(screen.getByRole("dialog")).not.toHaveFocus();
    const last = shown();
    expect(last).not.toContain("chip-vegan");
    expect(last.length).toBeGreaterThan(0);
    for (const frame of frames) for (const key of frame) expect(last).toContain(key);
  });

  // The height itself is measured by e2e/flows/27 (layout shift on the home page).
  it("opened while the numbers load: the room kept for the choices stays after they come", async () => {
    let answer;
    get.mockReturnValue(new Promise((r) => { answer = r; }));
    render(<Page open params={{ city: "x" }} />);
    const kept = screen.getByTestId("filter-sheet-choices").className;
    expect(kept).toContain("min-h-");
    await act(async () => answer({ headers: { "x-facet-counts": ZERO_DIET } }));
    expect(screen.queryByTestId("filter-sheet-choices-pending")).toBeNull();
    expect(screen.getByTestId("filter-sheet-choices").className).toBe(kept);
  });

  it("numbers asked before the open: the first frame is already the final one", async () => {
    get.mockResolvedValue({ headers: { "x-facet-counts": ZERO_DIET } });
    const { rerender } = render(<Page open={false} params={{ city: "x" }} />);
    await act(() => vi.advanceTimersByTimeAsync(400));
    rerender(<Page open params={{ city: "x" }} />);
    expect(screen.queryByTestId("filter-sheet-choices-pending")).toBeNull();
    expect(shown()).not.toContain("chip-vegan");
    expect(shown()).toContain("chip-kosher");
  });

  it("a tap inside the open panel keeps its choices up while the next numbers load", async () => {
    get.mockResolvedValueOnce({ headers: { "x-facet-counts": ZERO_DIET } }).mockReturnValueOnce(new Promise(() => {}));
    const { rerender } = render(<Page open params={{}} />);
    await act(() => vi.advanceTimersByTimeAsync(200));
    const before = shown();
    rerender(<Page open params={{ kosher: true }} />);
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.queryByTestId("filter-sheet-choices-pending")).toBeNull();
    expect(shown()).toEqual(before);
  });

  it("a prefetch that failed is asked again on open, and the panel holds for it", async () => {
    get.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ headers: { "x-facet-counts": ZERO_DIET } });
    const { rerender } = render(<Page open={false} params={{}} />);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(get).toHaveBeenCalledTimes(1);
    rerender(<Page open params={{}} />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByTestId("filter-sheet-choices-pending")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(get).toHaveBeenCalledTimes(2);
    expect(shown()).not.toContain("chip-vegan");
  });

  it("two bars on one page (/map) share one request for the same list", async () => {
    get.mockResolvedValue({ headers: { "x-facet-counts": ZERO_DIET } });
    render(<><Page open={false} params={{ city: "x" }} /><Page open={false} params={{ city: "x" }} /></>);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("after giving up, a late answer does not take choices away while the panel is open", async () => {
    let late;
    get.mockReturnValue(new Promise((r) => { late = r; }));
    render(<Page open params={{}} />);
    await act(() => vi.advanceTimersByTimeAsync(3100));
    const before = shown();
    expect(before).toContain("chip-vegan");
    await act(async () => late({ headers: { "x-facet-counts": ZERO_DIET } }));
    expect(shown()).toEqual(before);
  });

  it("a server that does not answer is waited for 3 s, then every choice is offered", async () => {
    get.mockReturnValue(new Promise(() => {}));
    render(<Page open params={{}} />);
    await act(() => vi.advanceTimersByTimeAsync(2900));
    expect(screen.getByTestId("filter-sheet-choices-pending")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.queryByTestId("filter-sheet-choices-pending")).toBeNull();
    expect(shown()).toContain("chip-vegan");
  });

  it("choices the page itself draws (events) wait too, while the page does not know them", async () => {
    const sheet = (hold) => (
      <FilterSheet open onClose={() => {}} chipState={{}} chips={[]} onToggleChip={() => {}}
        holdBeforeGroups={hold} beforeGroups={<p>קטיף</p>} />
    );
    const { rerender } = render(sheet(true));
    expect(screen.queryByText("קטיף")).not.toBeInTheDocument();
    rerender(sheet(false));
    expect(screen.getByText("קטיף")).toBeVisible();
    // A later tap reloads the list: the open panel keeps its choices.
    rerender(sheet(true));
    expect(screen.getByText("קטיף")).toBeVisible();
  });
});
