import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import HomeLocationChip from "@/app/[locale]/home/HomeLocationChip";

// Sapir 13/12 (decision card, option ג): the home page's location question is
// one segment at the start of the search. The chip says where the list is
// (or asks «איפה אתם?») and opens the one location window, LocationModal (Sapir 14/12).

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

  it("opens the existing location window; «קרוב אליי» runs the page's handler and closes it", async () => {
    const onNearMe = vi.fn(() => Promise.resolve("ok"));
    render(<HomeLocationChip {...base} onNearMe={onNearMe} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(chip());
    expect(chip()).toHaveAttribute("aria-expanded", "true");
    // The window is a lazy chunk (LocationModal.jsx): it appears once loaded.
    expect(await screen.findByRole("dialog")).toContainElement(screen.getByTestId("location-modal-near-me"));
    expect(screen.getByText("modals.location.title")).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByTestId("location-modal-near-me")));
    expect(onNearMe).toHaveBeenCalledWith({ inPlace: true });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a denied location stays in the window and says so; the saved city is one tap", async () => {
    const onNearMe = vi.fn(() => Promise.resolve("denied"));
    const onSelectCity = vi.fn();
    render(<HomeLocationChip {...base} onNearMe={onNearMe} onSelectCity={onSelectCity} userCity="חיפה" />);
    fireEvent.click(chip());
    await act(async () => fireEvent.click(await screen.findByTestId("location-modal-near-me")));
    expect(screen.getByRole("dialog")).toHaveTextContent("modals.location.geo_denied");
    fireEvent.click(screen.getByTestId("location-modal-saved-city"));
    expect(onSelectCity).toHaveBeenCalledWith("חיפה");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Esc closes the window and does not reach a sheet listening on window under it", async () => {
    const below = vi.fn();
    window.addEventListener("keydown", below);
    render(<HomeLocationChip {...base} />);
    fireEvent.click(chip());
    await screen.findByRole("dialog");
    fireEvent.keyDown(document, { key: "Escape" });
    window.removeEventListener("keydown", below);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(below).not.toHaveBeenCalled();
  });
});
