/**
 * MEH-3080 (Sapir 23/12) — home's search bar offers the city of an earlier
 * visit: one tap applies it, no dialog. With no saved city, with a chosen
 * place, or on a page that passes no savedCity, the bar is as before.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToString } from "react-dom/server";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import DiscoverySearchBar from "@/components/DiscoverySearchBar";

const onLocation = vi.fn();
const onPick = vi.fn();
const bar = (props) => (
  <NextIntlClientProvider locale="he" messages={he}>
    <DiscoverySearchBar locationTestId="place" locationAriaName="עיר ואופן קבלה" onLocation={onLocation}
      searchTestId="search" searchLabel="חיפוש" onSearch={() => {}} {...props} />
  </NextIntlClientProvider>
);
const saved = (city, ready = true) => ({ savedCity: { city, ready, onPick } });

beforeEach(() => { onLocation.mockClear(); onPick.mockClear(); });

describe("the saved city in the search bar", () => {
  it("is offered, and a tap applies it without the dialog", () => {
    render(bar(saved("חיפה")));
    const place = screen.getByTestId("place");
    expect(place).toHaveTextContent(/^חיפה\?$/);
    expect(place).toHaveAccessibleName("ממשיכים עם חיפה");
    expect(place).not.toHaveAttribute("aria-haspopup");
    fireEvent.click(place);
    expect(onPick).toHaveBeenCalledExactlyOnceWith("חיפה");
    expect(onLocation).not.toHaveBeenCalled();
  });

  it.each([
    ["no saved city", saved(null), "בחרו עיר"],
    ["a chosen city wins", { ...saved("חיפה"), locationLabel: "עכו" }, "עכו"],
    ["a page that offers nothing", {}, "בחרו עיר"],
  ])("%s: the tap opens the dialog", (_, props, text) => {
    render(bar(props));
    const place = screen.getByTestId("place");
    expect(place).toHaveTextContent(text);
    expect(place).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(place);
    expect(onLocation).toHaveBeenCalledOnce();
    expect(onPick).not.toHaveBeenCalled();
  });

  it("the server HTML holds both texts, for globals.css to choose from", () => {
    const html = renderToString(bar(saved(null, false)));
    expect(html).toContain("data-saved-city-off");
    expect(html).toContain("data-saved-city-on");
  });
});
