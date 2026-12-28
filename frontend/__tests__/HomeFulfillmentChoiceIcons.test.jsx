import { describe, it, expect, vi } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";

// MEH-3080 (Sapir 15/12, from her preview): «איך מקבלים?» shows a truck for
// delivery and a package for pickup, both on «משלוח או איסוף». The glyphs are
// decorative: each radio's name is still its words.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k) => `${ns}.${k}`,
}));

import HomeFulfillmentChoice from "@/app/[locale]/home/HomeFulfillmentChoice";

// The glyphs sit inside the radio, hidden from its name.
const glyphs = (radio) => radio.querySelectorAll('[aria-hidden="true"] svg').length;

describe("HomeFulfillmentChoice icons", () => {
  it("all = truck + package, delivery = truck, pickup = package; names stay the words", () => {
    render(<HomeFulfillmentChoice value="all" onChange={() => {}} />);
    const group = screen.getByRole("radiogroup", { name: "home.location.fulfillment_prompt" });
    const all = within(group).getByRole("radio", { name: "home.location.fulfillment_all" });
    const delivery = within(group).getByRole("radio", { name: "home.location.fulfillment_delivery_only" });
    const pickup = within(group).getByRole("radio", { name: "home.location.fulfillment_pickup_only" });
    expect([glyphs(all), glyphs(delivery), glyphs(pickup)]).toEqual([2, 1, 1]);
    expect(all).toBeChecked();
    // Her preview's layout: three equal tiles in one row, glyph above the words. One column when the text is enlarged.
    expect(all.parentElement.className).toContain("33%");
  });

  it("the kept «both» value also carries both glyphs, and a tap still picks", () => {
    const onChange = vi.fn();
    render(<HomeFulfillmentChoice value="both" onChange={onChange} />);
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(4);
    expect(glyphs(radios[3])).toBe(2);
    fireEvent.click(radios[1]);
    expect(onChange).toHaveBeenCalledWith("delivery");
  });
});
