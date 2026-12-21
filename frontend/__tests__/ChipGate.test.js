// @ts-check
// MEH-3128: the counted-row chip gate. Moved here from ChipRowGateGuard.test.js
// when that registry became the structural/chip-row-gate ESLint rule (MEH-3531).
import { describe, it, expect } from "vitest";
import { dropZeroChips } from "@/lib/chip-gate";

describe("dropZeroChips (MEH-3128)", () => {
  const chips = [{ key: "all" }, { key: "open" }, { key: "funded" }, { key: "fulfilled" }];
  const keys = (out) => out.map((c) => c.key);

  it("unknown counts → every chip (fail open)", () => {
    expect(keys(dropZeroChips({ chips, counts: null }))).toEqual(["all", "open", "funded", "fulfilled"]);
  });
  it("0 → dropped; many → kept", () => {
    expect(keys(dropZeroChips({ chips, counts: { open: 2, funded: 0, fulfilled: 5 }, keep: ["all"] })))
      .toEqual(["all", "open", "fulfilled"]);
  });
  it("the active chip stays even at 0 (the way back)", () => {
    expect(keys(dropZeroChips({ chips, counts: { all: 0, open: 0, funded: 0, fulfilled: 0 }, active: ["open"] })))
      .toEqual(["open"]);
  });
  it("a chip with no number in counts stays (partial knowledge fails open)", () => {
    expect(keys(dropZeroChips({ chips, counts: { open: 0 }, keep: ["all"] })))
      .toEqual(["all", "funded", "fulfilled"]);
  });
});
