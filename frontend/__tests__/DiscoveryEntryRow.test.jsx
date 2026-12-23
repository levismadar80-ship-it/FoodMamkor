import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import DiscoveryEntryRow from "@/components/DiscoveryEntryRow";

const ui = (props) => (
  <NextIntlClientProvider locale="he" messages={he}>
    <DiscoveryEntryRow onPick={vi.fn()} {...props} />
  </NextIntlClientProvider>
);
const L = he.home.location;

// MEH-3080 review 15/12: the row repeated «משלוח או איסוף» next to the page's
// own delivery chips and subtitle, and a screen reader heard only a city name.
describe("DiscoveryEntryRow", () => {
  it("shows no delivery summary for the default mode", () => {
    render(ui({ fulfillment: "all" }));
    expect(screen.queryByTestId("home-entry-fulfillment-summary")).toBeNull();
    expect(screen.queryByText(L.fulfillment_all)).toBeNull();
  });

  it("shows a chosen mode and names it in the button", () => {
    render(ui({ city: "חיפה", fulfillment: "pickup" }));
    expect(screen.getByTestId("home-entry-fulfillment-summary")).toHaveTextContent(L.fulfillment_pickup);
    expect(screen.getByRole("button")).toHaveAccessibleName(`${L.fulfillment_and_area} · חיפה · ${L.fulfillment_pickup}`);
  });

  it("names a city-only row by what it opens, without saying «בחרו עיר» twice", () => {
    const { rerender } = render(ui({ showFulfillment: false, fulfillment: "pickup" }));
    expect(screen.getByRole("button")).toHaveAccessibleName(L.choose_locality);
    expect(screen.queryByTestId("home-entry-fulfillment-summary")).toBeNull();
    rerender(ui({ showFulfillment: false, city: "חיפה" }));
    expect(screen.getByRole("button")).toHaveAccessibleName(`${L.choose_locality} · חיפה`);
  });

  // MEH-3080 (Sapir 23/12): the desktop row offers the city of an earlier visit, as the phone's bar does.
  describe("a saved city", () => {
    const onPick = vi.fn();
    const onOffer = vi.fn();
    const saved = (city, ready = true) => ({ onPick, savedCity: { city, ready, onPick: onOffer } });
    beforeEach(() => { onPick.mockClear(); onOffer.mockClear(); });

    it("is offered, and the tap applies it without the dialog", () => {
      render(ui(saved("חיפה")));
      const row = screen.getByRole("button", { name: "ממשיכים עם חיפה" });
      expect(row).toHaveTextContent(/^חיפה\?$/);
      expect(row).not.toHaveAttribute("aria-haspopup");
      fireEvent.click(row);
      expect(onOffer).toHaveBeenCalledExactlyOnceWith("חיפה");
      expect(onPick).not.toHaveBeenCalled();
    });

    it.each([
      ["a chosen city wins", { ...saved("חיפה"), city: "עכו" }, "עכו"],
      ["«near me» wins", { ...saved("חיפה"), near: true }, L.near_me],
      ["no saved city", saved(null), L.choose_locality],
    ])("%s: the tap opens the dialog", (_, props, text) => {
      render(ui(props));
      const row = screen.getByRole("button");
      expect(row).toHaveTextContent(text);
      expect(row).not.toHaveTextContent("?");
      expect(row).toHaveAttribute("aria-haspopup", "dialog");
      fireEvent.click(row);
      expect(onPick).toHaveBeenCalledOnce();
      expect(onOffer).not.toHaveBeenCalled();
    });

    it("before the page is ready it holds both texts, for globals.css to choose from", () => {
      const { container } = render(ui(saved("חיפה", false)));
      expect(container.querySelector('[data-saved-city-on="name"]')).not.toBeNull();
      expect(container.querySelector("[data-saved-city-off]")).toHaveTextContent(L.choose_locality);
    });
  });
});
