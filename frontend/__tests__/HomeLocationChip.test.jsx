import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import HomeLocationChip from "@/app/[locale]/home/HomeLocationChip";

// Sapir 13/12 (decision card, option ג): the home page's location question is
// one segment at the start of the search. The chip says where the list is
// (or asks «איפה אתם?») and opens HomeLocationSheet (Sapir 14/12).

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })) } }));

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns ? `${ns}.` : ""}${k}${v ? `:${JSON.stringify(v)}` : ""}`,
}));

const base = { onNearMe: vi.fn(), onCity: vi.fn(), onPickCity: vi.fn(), onSelectCity: vi.fn() };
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

  it("opens the location sheet; a choice runs it and closes the sheet", async () => {
    const onNearMe = vi.fn(() => Promise.resolve("ok"));
    render(<HomeLocationChip {...base} onNearMe={onNearMe} />);
    expect(screen.queryByTestId("home-location-panel")).toBeNull();
    fireEvent.click(chip());
    expect(chip()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("home-location-panel")).toContainElement(screen.getByTestId("home-location-near-me"));
    await act(async () => fireEvent.click(screen.getByTestId("home-location-near-me")));
    expect(onNearMe).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("home-location-panel")).toBeNull();
  });
});
