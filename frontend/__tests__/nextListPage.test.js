import { describe, it, expect } from "vitest";
import { joinPages, nextListPage } from "@/lib/next-list-page";

const ORDER = (day) => Array.from({ length: 60 }, (_, i) => `b${(i * 7 + day * 13) % 60}`);

/** Walks the list as the scroll does; page 1 is from `days[0]`, the rest from `days[1]`. */
function walk(days, pageSize = 24, total = 60) {
  const pageOf = (day, page) => ORDER(day).slice((page - 1) * pageSize, page * pageSize);
  const shown = new Set(pageOf(days[0], 1));
  const asked = [];
  let state = { page: 2, rereading: false };
  while (state) {
    asked.push(state.page);
    const rows = pageOf(days[1], state.page);
    rows.forEach((id) => shown.add(id));
    state = nextListPage({ ...state, got: rows.length, pageSize, shown: shown.size, total });
  }
  return { shown: shown.size, asked };
}

describe("nextListPage — the infinite scroll under an order that changes each day", () => {
  it("one day: every business once, with no extra request", () => {
    expect(walk([1, 1])).toEqual({ shown: 60, asked: [2, 3] });
  });

  it("page 1 from yesterday: reads again from the start until every business is shown", () => {
    // Without the second pass this walk ends short of 60 (the control below).
    const onepass = new Set([...ORDER(1).slice(0, 24), ...ORDER(2).slice(24)]);
    expect(onepass.size).toBeLessThan(60);
    expect(walk([1, 2])).toEqual({ shown: 60, asked: [2, 3, 1] });
  });

  it("a count the pages never reach ends after one more pass", () => {
    expect(walk([1, 1], 24, 61)).toEqual({ shown: 60, asked: [2, 3, 1, 2, 3] });
  });

  it("no count (0) never reads again", () => {
    expect(nextListPage({ page: 2, got: 3, pageSize: 24, shown: 27, total: 0, rereading: false })).toBeNull();
  });
});

describe("joinPages", () => {
  it("Back after midnight: a business of today's page 1 that was on yesterday's page 2 shows once", () => {
    const names = joinPages([{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }]).map((item) => item.id);
    expect(names).toEqual(["a", "b", "c"]);
  });
  it("no more pages yet: the first page as it is", () => {
    expect(joinPages([{ id: "a" }], [])).toEqual([{ id: "a" }]);
  });
});
