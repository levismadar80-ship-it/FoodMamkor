/**
 * MEH-4478 — what a visitor finds at a business's place. The owner's picker
 * (PlaceFeaturesField) and the business-page lines (PlaceFeaturesLine), with
 * the real he.json. States: none declared → no line; place features only →
 * one line; accessibility only → one line; both → two lines; a home point
 * (approximate) → nothing; the primary place speaks for the page.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import PlaceFeaturesLine, { pageFeatures } from "@/components/public/PlaceFeaturesLine";
import PlaceFeaturesField, { PLACE_FEATURES } from "@/app/[locale]/producer/dashboard/edit/PlaceFeaturesField";

const wrap = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);
const loc = (over = {}) => ({ kind: "branch", precision: "exact", is_primary: true, place_features: [], ...over });

describe("PlaceFeaturesLine", () => {
  it("shows nothing when no place declared anything", () => {
    wrap(<PlaceFeaturesLine locations={[loc()]} />);
    expect(screen.queryByTestId("place-features-line")).toBeNull();
    expect(screen.queryByTestId("place-access-line")).toBeNull();
  });

  it("one line for the place, in the list's words", () => {
    wrap(<PlaceFeaturesLine locations={[loc({ place_features: ["dine_in", "takeaway"] })]} />);
    expect(screen.getByTestId("place-features-line").textContent).toBe("ישיבה במקום · טייקאווי");
    expect(screen.queryByTestId("place-access-line")).toBeNull();
  });

  it("accessibility on its own line", () => {
    wrap(
      <PlaceFeaturesLine
        locations={[loc({ place_features: ["outdoor_seating", "accessible_entrance", "accessible_restroom"] })]}
      />,
    );
    expect(screen.getByTestId("place-features-line").textContent).toBe("ישיבה בחוץ");
    expect(screen.getByTestId("place-access-line").textContent).toBe("כניסה נגישה · שירותים נגישים");
  });

  it("only accessibility → only the accessibility line", () => {
    wrap(<PlaceFeaturesLine locations={[loc({ place_features: ["accessible_parking"] })]} />);
    expect(screen.queryByTestId("place-features-line")).toBeNull();
    expect(screen.getByTestId("place-access-line").textContent).toBe("חניית נכים");
  });

  it("a home point (approximate) is never shown", () => {
    expect(pageFeatures([loc({ precision: "approximate", place_features: ["dine_in"] })])).toEqual([]);
  });

  it("the primary place speaks for the page; else the first that declared", () => {
    const a = loc({ is_primary: false, place_features: ["takeaway"] });
    const b = loc({ is_primary: true, place_features: ["dine_in"] });
    expect(pageFeatures([a, b])).toEqual(["dine_in"]);
    expect(pageFeatures([a, loc({ is_primary: true })])).toEqual(["takeaway"]);
  });
});

describe("PlaceFeaturesField", () => {
  it("offers the eight features and keeps the list's order on a tap", () => {
    const onChange = vi.fn();
    wrap(<PlaceFeaturesField value={["accessible_entrance"]} onChange={onChange} />);
    expect(PLACE_FEATURES).toHaveLength(8);
    expect(screen.getByTestId("place-feature-accessible_entrance").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("place-feature-dine_in"));
    expect(onChange).toHaveBeenLastCalledWith(["dine_in", "accessible_entrance"]);
  });

  it("a second tap takes a feature off", () => {
    const onChange = vi.fn();
    wrap(<PlaceFeaturesField value={["dine_in", "takeaway"]} onChange={onChange} />);
    fireEvent.click(screen.getByTestId("place-feature-dine_in"));
    expect(onChange).toHaveBeenLastCalledWith(["takeaway"]);
  });
});
