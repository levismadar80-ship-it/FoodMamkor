import { describe, it, expect, vi } from "vitest";
import { keepInRow } from "@/lib/keep-in-row";

const at = (left, right) => ({ getBoundingClientRect: () => ({ left, right }), scrollBy: vi.fn(), scrollIntoView: vi.fn() });

describe("keepInRow", () => {
  it.each([
    ["before the row", at(-60, 10), { left: -68 }],
    ["after the row", at(380, 450), { left: 83 }],
  ])("%s: the row moves, the page does not", (_, item, by) => {
    const row = at(0, 375);
    keepInRow(row, item);
    expect(row.scrollBy).toHaveBeenCalledExactlyOnceWith(by);
    expect(item.scrollIntoView).not.toHaveBeenCalled();
  });
  it("an item that is in the row, or is missing, moves nothing", () => {
    const row = at(0, 375);
    keepInRow(row, at(10, 90));
    keepInRow(row, null);
    expect(row.scrollBy).not.toHaveBeenCalled();
  });
});
