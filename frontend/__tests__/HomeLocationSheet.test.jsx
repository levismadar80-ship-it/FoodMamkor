/**
 * Sapir 14/12: «איפה אתם?» opens one screen that answers the question in one
 * step (Airbnb «Where»): «קרוב אליי» first, the saved city, a city field and
 * the big cities. Each choice runs the page's handler and closes the sheet;
 * no second modal asks the city.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (k, v) => `${k}${v ? `:${JSON.stringify(v)}` : ""}`,
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })) } }));

import HomeLocationSheet from "@/app/[locale]/home/HomeLocationSheet";

afterEach(() => vi.clearAllMocks());

function setup(extra = {}) {
  const p = { onNearMe: vi.fn(), onSelectCity: vi.fn(), onClose: vi.fn(), ...extra };
  render(<HomeLocationSheet open {...p} />);
  return p;
}

describe("HomeLocationSheet (Sapir 14/12)", () => {
  it("asks the question at the top, with «קרוב אליי» as the first choice", () => {
    setup();
    const panel = screen.getByTestId("home-location-panel");
    expect(panel).toHaveAttribute("role", "dialog");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("home.location.label");
    const buttons = panel.querySelectorAll("button");
    // [0] is the close X in the title row; the first choice is near-me.
    expect(buttons[1]).toBe(screen.getByTestId("home-location-near-me"));
  });

  it("«קרוב אליי» runs the page's near-me in place, and closes once it is found", async () => {
    let found;
    const p = setup({ onNearMe: vi.fn(() => new Promise((r) => { found = r; })) });
    fireEvent.click(screen.getByTestId("home-location-near-me"));
    expect(p.onNearMe).toHaveBeenCalledWith({ inPlace: true });
    // Still looking: the screen stays open (Sapir 14/12, as LocationModal did).
    expect(p.onClose).not.toHaveBeenCalled();
    await act(async () => found("ok"));
    expect(p.onClose).toHaveBeenCalledTimes(1);
  });

  it("a denied location is said in the screen, which stays open with the city field focused", async () => {
    const p = setup({ onNearMe: vi.fn(() => Promise.resolve("denied")) });
    await act(async () => fireEvent.click(screen.getByTestId("home-location-near-me")));
    expect(p.onClose).not.toHaveBeenCalled();
    expect(screen.getByText("modals.location.geo_denied")).toBeInTheDocument();
    expect(document.activeElement).toBe(document.getElementById("home-location-city-search"));
  });

  it("any other failure says so too", async () => {
    setup({ onNearMe: vi.fn(() => Promise.resolve("failed")) });
    await act(async () => fireEvent.click(screen.getByTestId("home-location-near-me")));
    expect(screen.getByText("modals.location.geo_failure")).toBeInTheDocument();
  });

  it("no saved city: no city row", () => {
    setup();
    expect(screen.queryByTestId("home-location-city")).toBeNull();
  });

  it("a saved city is one row that applies it and closes", () => {
    const p = setup({ userCity: "חיפה" });
    const row = screen.getByTestId("home-location-city");
    expect(row).toHaveTextContent('home.location.city_set:{"city":"חיפה"}');
    fireEvent.click(row);
    expect(p.onSelectCity).toHaveBeenCalledWith("חיפה");
    expect(p.onClose).toHaveBeenCalledTimes(1);
  });

  it("the four big cities each apply in one tap, by their canonical name", () => {
    const p = setup();
    fireEvent.click(screen.getByTestId("home-location-popular-tel_aviv"));
    expect(p.onSelectCity).toHaveBeenCalledWith("תל אביב-יפו");
    expect(screen.getAllByTestId(/^home-location-popular-/)).toHaveLength(4);
  });

  it("a typed city applies on Enter, not on each keystroke", async () => {
    const p = setup();
    const field = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.change(field, { target: { value: "רחובות" } });
    });
    expect(p.onSelectCity).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(p.onSelectCity).toHaveBeenCalledWith("רחובות");
  });

  it("closes on the X and on Escape", () => {
    const p = setup();
    fireEvent.click(screen.getByTestId("home-location-close"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(p.onClose).toHaveBeenCalledTimes(2);
  });
});
