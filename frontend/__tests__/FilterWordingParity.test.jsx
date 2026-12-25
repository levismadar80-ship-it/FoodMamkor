/**
 * Every list says the same thing for the same filter action (MEH-3080, sweep of
 * 22/12): the panel's button counts what is on the page and names it, and the
 * action that empties the filters has one word. The sweep found «הצגת תוצאות»
 * with no number on events and group buys, and four wordings for «clear all».
 */
import { NextIntlClientProvider } from "next-intl";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FilterSheet from "@/components/FilterSheet";
import he from "../messages/he.json";

const apply = (resultCount, resultKind) => {
  const { unmount } = render(
    <NextIntlClientProvider locale="he" messages={he}>
      <FilterSheet open onClose={() => {}} chips={[]} chipState={{}} onToggleChip={() => {}} onClearAll={() => {}}
        resultCount={resultCount} resultKind={resultKind} />
    </NextIntlClientProvider>,
  );
  const found = screen.getAllByRole("button").map((b) => b.textContent).find((text) => text.startsWith("הצגת"));
  unmount();
  return found;
};

describe("the panel's button", () => {
  it.each([
    ["businesses", ["הצגת 0 בתי עסק", "הצגת בית עסק אחד", "הצגת שני בתי עסק", "הצגת 7 בתי עסק"]],
    ["events", ["הצגת 0 אירועים", "הצגת אירוע אחד", "הצגת שני אירועים", "הצגת 7 אירועים"]],
    ["experiences", ["הצגת 0 חוויות", "הצגת חוויה אחת", "הצגת שתי חוויות", "הצגת 7 חוויות"]],
    ["group_buys", ["הצגת 0 קבוצות רכישה", "הצגת קבוצת רכישה אחת", "הצגת שתי קבוצות רכישה", "הצגת 7 קבוצות רכישה"]],
  ])("names %s with 0, 1, 2 and many", (kind, texts) => {
    expect([0, 1, 2, 7].map((n) => apply(n, kind))).toEqual(texts);
  });

  it("says no number while the count is not known yet", () => {
    expect(apply(null, "events")).toBe("הצגת תוצאות");
  });
});

it("«clear all» has one wording", () => {
  const { producers, filters } = he;
  expect(new Set([producers.filters.clear_all, filters.sheet.clear])).toEqual(new Set(["ניקוי הכול"]));
  // Every string of the discovery screens, not a list kept by hand.
  const strings = (/** @type {any} */ node) => (typeof node === "string" ? [node] : Object.values(node).flatMap(strings));
  const said = [he.producers, he.home.producers, he.events, he.group_buys, he.experiences, he.map, he.search, he.filters].flatMap(strings);
  expect(said.filter((text) => text.startsWith("ניקוי")).length).toBeGreaterThan(5);
  const imperative = said.filter((text) => /^נק[הו]( |$)/.test(text));
  expect(imperative).toEqual([]);
});
