import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { PersonSimpleWalk, Crosshair, Ticket, CookingPot, ChalkboardTeacher } from "@phosphor-icons/react";
import { chipIconComponent } from "@/lib/chip-icons";
import { ExperienceIcon, PickupIcon, WorkshopIcon } from "@/lib/fulfillment-icons";
import { LocateMeIcon } from "@/lib/location-icons";
import { CATEGORY_ICON } from "@/components/EventEntryRow";
import { fulfillmentTags } from "@/lib/fulfillment-tags";

// Review 15/12: one action or meaning, one glyph. Pickup was a box (a parcel
// being shipped), «my location» had two glyphs, and the pot meant prepared
// food, cooking, workshops and experiences at once.
const svg = (C) => render(<C size={16} />).container.innerHTML;
const same = (A, B) => svg(A) === svg(B);

describe("one icon per meaning", () => {
  it("pickup is the walking person everywhere it is drawn from the chip map", () => {
    expect(chipIconComponent("pickup_points")).toBe(PickupIcon);
    expect(same(PickupIcon, PersonSimpleWalk)).toBe(true);
  });

  it("the card's pickup tag uses the same glyph (lib/fulfillment-tags.js)", () => {
    const tags = fulfillmentTags({ delivers: true, offersPickup: true }, (k) => k);
    expect(tags.find((x) => x.key === "pickup").Icon).toBe(PickupIcon);
  });

  it("«use my location» is the crosshair", () => {
    expect(same(LocateMeIcon, Crosshair)).toBe(true);
  });

  it("experiences and workshops no longer borrow the cooking pot", () => {
    expect(chipIconComponent("experience")).toBe(ExperienceIcon);
    expect(same(ExperienceIcon, Ticket)).toBe(true);
    expect(CATEGORY_ICON["סדנה"]).toBe(WorkshopIcon);
    expect(same(WorkshopIcon, ChalkboardTeacher)).toBe(true);
    expect(same(WorkshopIcon, CookingPot)).toBe(false);
    expect(CATEGORY_ICON["בישול"]).toBe(CookingPot);
  });

});
