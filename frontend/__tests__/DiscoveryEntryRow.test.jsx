import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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
});
