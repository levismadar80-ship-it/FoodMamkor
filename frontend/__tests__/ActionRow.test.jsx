import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import ActionRow from "@/components/ui/ActionRow";

// MEH-4606 — a row of actions, all one width: stacked full width on a phone,
// side by side from `sm` with every column as wide as the widest label.
describe("ActionRow", () => {
  it("stacks on a phone and makes equal columns from sm", () => {
    render(<ActionRow data-testid="row"><button type="button">א</button><button type="button">ארוך יותר</button></ActionRow>);
    const cls = screen.getByTestId("row").className.split(" ");
    expect(cls).toEqual(expect.arrayContaining(["grid", "grid-cols-1", "sm:w-fit", "sm:grid-cols-none", "sm:grid-flow-col", "sm:auto-cols-fr", "sm:self-start", "sm:justify-self-start"]));
    expect(screen.getByTestId("row").hasAttribute("data-action-row")).toBe(true);
  });

  it("starts its own line, so a text button before it never touches it", () => {
    render(<ActionRow data-testid="row">x</ActionRow>);
    expect(screen.getByTestId("row").className).not.toContain("inline");
  });

  it("keeps the caller's extra classes", () => {
    render(<ActionRow data-testid="row" className="mt-2">x</ActionRow>);
    expect(screen.getByTestId("row").className).toContain("mt-2");
  });

  // Every save/cancel and confirm pair in the owner dashboard goes through the
  // shared row, so the next screen does not grow its own widths again.
  it.each([
    "components/dashboard/options/OptionGroupsPanel.jsx",
    "components/dashboard/options/OptionGroupEditor.jsx",
    "components/ProductOrganizer.jsx",
    "components/dashboard/ProductVariantsField.jsx",
    "components/dashboard/RescueScheduleStrip.jsx",
    "components/dashboard/RescueRoutineEditor.jsx",
    "components/dashboard/RescueOfferCancel.jsx",
    "components/dashboard/orders/OrderPaymentForm.jsx",
    "components/dashboard/orders/OrderDestinationForm.jsx",
    "components/dashboard/orders/OwnerNoteField.jsx",
    "components/dashboard/orders/FreeLines.jsx",
    "app/[locale]/producer/dashboard/edit/cards/VideoCard.jsx",
  ])("%s lays its action pairs out with ActionRow", (file) => {
    const src = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    expect(src).toContain('import ActionRow from "@/components/ui/ActionRow"');
    expect(src).toMatch(/<ActionRow[\s>]/);
  });
});
