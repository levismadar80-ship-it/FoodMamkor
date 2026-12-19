/**
 * MEH-4467 — one popular-city chip set for both city pickers.
 *
 * The home LocationModal and the /map delivery CityPickerModal each kept their
 * own list and their own buttons (the /map ones 36px tall). Both now render
 * PopularCityChips; this pins that each picker shows the same four buttons, at
 * the 44px tap size, and sends the canonical Hebrew name the API searches by.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
}));
vi.mock("@phosphor-icons/react", () => ({
  X: () => <span />,
  Crosshair: () => <span />,
  CircleNotch: () => <span />,
}));
vi.mock("@/lib/use-focus-return", () => ({ useFocusReturn: () => {} }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [] })) },
}));

import LocationModal from "@/components/LocationModalDialog"; // the dialog itself; LocationModal.jsx is its lazy door
import CityPickerModal from "@/app/[locale]/map/components/CityPickerModal";
import { POPULAR_CITIES } from "@/components/PopularCityChips";

const PICKERS = [
  ["LocationModal", LocationModal],
  ["CityPickerModal (/map)", CityPickerModal],
];

describe.each(PICKERS)("%s popular cities", (_name, Picker) => {
  it("shows the four shared chips at tap size and sends the canonical name", () => {
    const onSelectCity = vi.fn();
    render(<Picker open onClose={() => {}} onSelectCity={onSelectCity} />);
    for (const { key, canonical } of POPULAR_CITIES) {
      const chip = screen.getByRole("button", { name: `modals.location.popular_cities.${key}` });
      expect(chip.className).toContain("min-h-touch");
      fireEvent.click(chip);
      expect(onSelectCity).toHaveBeenLastCalledWith(canonical);
    }
    expect(onSelectCity).toHaveBeenCalledTimes(POPULAR_CITIES.length);
  });
});

// The «not now» / «skip» line under each picker is a tap target too: the /map
// one was 36px tall (py-2 text) while the home one had the 44px floor.
describe.each([
  ["LocationModal", LocationModal, "modals.location.skip"],
  ["CityPickerModal (/map)", CityPickerModal, "map.city_picker.skip"],
])("%s skip button", (_name, Picker, label) => {
  it("has the 44px tap floor", () => {
    render(<Picker open onClose={() => {}} onSelectCity={() => {}} />);
    expect(screen.getByRole("button", { name: label }).className).toContain("min-h-touch");
  });
});
