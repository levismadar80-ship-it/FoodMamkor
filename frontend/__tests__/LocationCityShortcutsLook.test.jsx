import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { LocationCityShortcuts } from "@/components/LocationQuickActions";
import he from "../messages/he.json";

// 15/12 (Sapir: one look across the site): a city shortcut is drawn like the
// other choice chips in the filter sheets, not in the gold accent.
describe("city shortcuts", () => {
  it("share the sheets' neutral choice-chip look", () => {
    render(
      <NextIntlClientProvider locale="he" messages={{ modals: he.modals }}>
        <LocationCityShortcuts onPick={() => {}} cities={[{ key: null, canonical: "חיפה" }, { key: null, canonical: "תל אביב" }]} />
      </NextIntlClientProvider>,
    );
    for (const name of ["חיפה", "תל אביב"]) {
      const chip = screen.getByRole("button", { name });
      expect(chip.className).toContain("bg-surface");
      expect(chip.className).toContain("text-text");
      expect(chip.className).not.toMatch(/gold|accent/);
    }
  });
});
