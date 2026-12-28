// MEH-4451 — lib/distinct-text decides whether a second line repeats the first.
import { describe, it, expect } from "vitest";
import { sameText, distinctFrom } from "@/lib/distinct-text";

describe("sameText", () => {
  it.each([
    ["ארגז אבוקדו, 5 ק\"ג", "ארגז  אבוקדו 5 ק״ג"],
    ["Olive Oil", "olive oil."],
    ["דבש — פרחי בר", "דבש פרחי בר"],
  ])("«%s» and «%s» are the same words", (a, b) => {
    expect(sameText(a, b)).toBe(true);
  });

  it.each([
    ["ארגז אבוקדו", "ארגז אבוקדו 5 ק\"ג"],
    ["שמן זית", "שמן זית כתית"],
    ["", ""],
    [null, null],
  ])("«%s» and «%s» are not", (a, b) => {
    expect(sameText(a, b)).toBe(false);
  });
});

describe("sameText — numbers", () => {
  it("keeps a decimal point: 5.5 is not 55", () => {
    expect(sameText("ארגז 5.5 ק\"ג", "ארגז 55 ק\"ג")).toBe(false);
    expect(sameText("ארגז 5.5 ק\"ג", "ארגז 5.5 ק״ג")).toBe(true);
  });
});

describe("distinctFrom", () => {
  it("keeps a value that adds words", () => {
    expect(distinctFrom("קמח כוסמין מלא, טחינת אבן", "שק קמח כוסמין")).toBe("קמח כוסמין מלא, טחינת אבן");
  });
  it("drops a value that only repeats one of the others", () => {
    expect(distinctFrom("שמן זית", "אחר", "שמן  זית")).toBeNull();
  });
  it("drops an empty value", () => {
    expect(distinctFrom("  ", "x")).toBeNull();
    expect(distinctFrom(undefined, "x")).toBeNull();
  });
});
