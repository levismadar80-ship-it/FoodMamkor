/**
 * Sapir 28/12: the search bar's city button says «בחרו עיר» until a place is
 * chosen. From 23/12 to 28/12 it offered the city of an earlier visit
 * («חיפה?»), which pushed the word «חיפוש» out at 375px and read as a chosen
 * place. That city is now first in the window the button opens (LocationModal).
 * The phone bar carries the bottom bar's look, its magnifier beside the word.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import DiscoverySearchBar from "@/components/DiscoverySearchBar";

const onLocation = vi.fn();
const bar = (props) => (
  <NextIntlClientProvider locale="he" messages={he}>
    <DiscoverySearchBar locationTestId="place" locationAriaName="עיר ואופן קבלה" onLocation={onLocation}
      searchTestId="search" searchLabel="חיפוש" onSearch={() => {}} {...props} />
  </NextIntlClientProvider>
);

beforeEach(() => { onLocation.mockClear(); localStorage.clear(); });

describe("the city button of the search bar", () => {
  it.each([
    ["no place chosen", {}, "בחרו עיר"],
    ["a chosen city", { locationLabel: "עכו" }, "עכו"],
  ])("%s, with an earlier city saved: it says so, and the tap opens the window", (_, props, text) => {
    localStorage.setItem("user_city", "חיפה");
    render(bar(props));
    const place = screen.getByTestId("place");
    expect(place).toHaveTextContent(text);
    expect(place).not.toHaveTextContent(/חיפה|\?/);
    expect(place).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(place);
    expect(onLocation).toHaveBeenCalledOnce();
  });

  it("the phone's word is the size of the city", () => {
    render(bar({}));
    expect(within(screen.getByTestId("search")).getByText("חיפוש")).toHaveClass("text-sm");
    expect(screen.getByTestId("place")).toHaveClass("text-sm");
  });

  it("a small arrow follows the city on a phone, silent and not part of the name; the computer's bar has none", () => {
    const { rerender } = render(bar({}));
    const place = screen.getByTestId("place");
    expect(place.querySelector("[data-city-arrow]")).toHaveAttribute("aria-hidden", "true");
    expect(place).toHaveTextContent(/^בחרו עיר$/);
    rerender(bar({ wide: true }));
    expect(screen.getByTestId("place").querySelector("[data-city-arrow]")).toBeNull();
  });
});
