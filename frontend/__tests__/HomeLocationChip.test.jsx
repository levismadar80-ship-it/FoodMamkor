import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import HomeLocationChip from "@/app/[locale]/home/HomeLocationChip";

// Sapir 13/12 (decision card, option ג): the home page's location question is
// one chip at the start of the filter row, not a row of its own under the
// hero. The chip says where the list is (or asks «איפה אתם?») and opens the
// two existing choices, «קרוב אליי» and «משלוח לעיר שלי». No new copy.

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns ? `${ns}.` : ""}${k}${v ? `:${JSON.stringify(v)}` : ""}`,
}));

const base = { onNearMe: vi.fn(), onCity: vi.fn(), onPickCity: vi.fn() };
const chip = () => screen.getByTestId("home-location-chip");

describe("HomeLocationChip (Sapir 13/12)", () => {
  it("asks «איפה אתם?» when no location is in use, and is not lit", () => {
    render(<HomeLocationChip {...base} />);
    expect(chip()).toHaveTextContent("home.location.label");
    expect(chip()).not.toHaveAttribute("data-active");
    expect(chip()).toHaveAttribute("aria-expanded", "false");
  });

  it("says «קרוב אליי» while near-me is on, and the list city while a city is on; lit in both", () => {
    const { rerender } = render(<HomeLocationChip {...base} geoActive />);
    expect(chip()).toHaveTextContent("home.location.near_me");
    expect(chip()).toHaveAttribute("data-active");
    rerender(<HomeLocationChip {...base} cityActive="חיפה" />);
    expect(chip()).toHaveTextContent('home.location.city_set:{"city":"חיפה"}');
    expect(chip()).toHaveAttribute("data-active");
  });

  it("says «בחיפוש…» while the browser looks for the location", () => {
    render(<HomeLocationChip {...base} geoLoading />);
    expect(chip()).toHaveTextContent("home.location.searching");
  });

  it("opens the two choices; picking one runs it and closes the panel", () => {
    const onNearMe = vi.fn();
    render(<HomeLocationChip {...base} onNearMe={onNearMe} />);
    expect(screen.queryByTestId("home-location-near-me")).toBeNull();
    fireEvent.click(chip());
    expect(chip()).toHaveAttribute("aria-expanded", "true");
    const panel = screen.getByTestId("home-location-panel");
    expect(panel).toContainElement(screen.getByTestId("home-location-city"));
    expect(panel).toContainElement(screen.getByTestId("home-location-near-me"));
    // The chip already asks the question, so the panel does not repeat it.
    expect(panel).not.toHaveTextContent("home.location.label");
    fireEvent.click(screen.getByTestId("home-location-near-me"));
    expect(onNearMe).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("home-location-panel")).toBeNull();
  });

  it("the city choice is forwarded too (the page applies the saved city or opens the picker)", () => {
    const onCity = vi.fn();
    render(<HomeLocationChip {...base} onCity={onCity} />);
    fireEvent.click(chip());
    fireEvent.click(screen.getByTestId("home-location-city"));
    expect(onCity).toHaveBeenCalledTimes(1);
  });
});
