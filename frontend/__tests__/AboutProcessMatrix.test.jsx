import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { resolveCategoryGlyph } from "@/lib/category-registry";
import AboutProcessClient from "@/app/[locale]/about/process/AboutProcessClient";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => Object.assign((key) => `${ns}.${key}`, { rich: (key) => `${ns}.${key}` }),
}));
vi.mock("@/components/ClosingCtaBand", () => ({ default: () => null }));

vi.mock("@/lib/category-registry", async (original) => {
  const real = await original();
  return { ...real, resolveCategoryGlyph: vi.fn(real.resolveCategoryGlyph) };
});

// Sapir 29/12: «מאומת · רישיון רשמי בתוקף.» stood on nine rows one under the
// other, and the categories had no icons.
describe("/about/process: what is checked, by category", () => {
  it("says the tag and its document once, above the nine names", () => {
    render(<AboutProcessClient />);
    const group = within(screen.getByTestId("process-matrix-a"));
    expect(group.getAllByTestId("process-matrix-row")).toHaveLength(9);
    expect(group.getAllByText("process.tier.verified")).toHaveLength(1);
    expect(group.getAllByText("process.matrix.groupA_doc")).toHaveLength(1);
  });

  it("every category in both groups has its own icon, never the general one", () => {
    render(<AboutProcessClient />);
    const rows = screen.getAllByTestId("process-matrix-row");
    expect(rows).toHaveLength(16);
    for (const row of rows) expect(row.querySelector(".cat-ink[style*=color] > svg")).toHaveAttribute("aria-hidden", "true");
    const drawn = vi.mocked(resolveCategoryGlyph).mock.results.map((call) => call.value);
    expect(drawn.length).toBeGreaterThanOrEqual(rows.length);
    expect(drawn.filter((glyph) => glyph.isFallback)).toEqual([]);
  });
});
