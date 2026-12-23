// The English site prints towns and event tags in English, from one list; the
// Hebrew site prints exactly what is stored (MEH-4467, survey of 23/12, topic 7).
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import en from "@/messages/en.json";
import he from "@/messages/he.json";
import NAMES from "@/data/place-names-en.json";
import { ISRAEL_CITIES } from "@/data/cities";
import { REGIONS } from "@/data/regions";
import { cityLabel, foldPlace } from "@/lib/city-label";
import { eventCategoryLabel, EVENT_CATEGORIES, EXPERIENCE_CATEGORIES } from "@/lib/event-categories";
import PlaceNamesProvider from "@/components/i18n/PlaceNamesProvider";
import EventEntryRow from "@/components/EventEntryRow";
import { OfferLine } from "@/components/SearchOffers";
import PopularCityChips from "@/components/PopularCityChips";
import CitySearch from "@/components/CitySearch";
import AreaTermsRow from "@/components/AreaTermsRow";
import DiscoverySearchBar from "@/components/DiscoverySearchBar";
import DiscoveryEntryRow from "@/components/DiscoveryEntryRow";
import { HomeHero } from "@/app/[locale]/home/HomeHero";
import { onlyPickupPlace, pickupPlaces } from "@/lib/order-sheet";
import { typedDir } from "@/lib/typed-dir";

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }), useOptionalAuth: () => null }));

const HEBREW = /[\u0590-\u05ff]/;

function show(ui, locale) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : he} timeZone="Asia/Jerusalem">
      <PlaceNamesProvider names={locale === "en" ? NAMES.places : null}>{ui}</PlaceNamesProvider>
    </NextIntlClientProvider>,
  );
}

describe("the English list of towns", () => {
  it("is keyed by the folded spelling, with an English value for every key", () => {
    const bad = Object.entries(NAMES.places).filter(([k, v]) => foldPlace(k) !== k || !v.trim() || HEBREW.test(v));
    expect(bad).toEqual([]);
  });

  it("knows every town the site offers to pick, and every region", () => {
    const missing = [...ISRAEL_CITIES, ...REGIONS.flatMap((r) => [r.name, ...r.cities])]
      .filter((name) => HEBREW.test(cityLabel(NAMES.places, name)));
    expect([...new Set(missing)]).toEqual([]);
  });

  it.each([
    ["חיפה", "Haifa"],
    ["באר שבע", "Be'er Sheva"],
    ["תל אביב-יפו", "Tel Aviv-Yafo"],
    ["תל אביב יפו", "Tel Aviv-Yafo"],
    ["פרדס חנה-כרכור", "Pardes Hanna-Karkur"],
    ["פרדס חנה כרכור", "Pardes Hanna-Karkur"],
    ["קריית אתא", cityLabel(NAMES.places, "קרית אתא")],
  ])("%s → %s", (stored, shown) => {
    expect(cityLabel(NAMES.places, stored)).toBe(shown);
  });

  it("hands back what it was given for a town it does not know, for nothing, and on a Hebrew page", () => {
    expect(cityLabel(NAMES.places, "הבית של סבתא")).toBe("הבית של סבתא");
    expect(cityLabel(NAMES.places, "constructor")).toBe("constructor");
    expect(cityLabel(NAMES.places, null)).toBeNull();
    expect(cityLabel(NAMES.places, "")).toBe("");
    expect(cityLabel(null, "חיפה")).toBe("חיפה");
  });
});

describe("event and workshop tags", () => {
  const t = (messages) => (key) => key.split(".").reduce((node, part) => node[part], messages.events);

  it("every stored tag has an English name, and the Hebrew page keeps the stored one", () => {
    for (const [type, list] of [["event", EVENT_CATEGORIES], ["experience", EXPERIENCE_CATEGORIES]]) {
      for (const { key } of list) {
        expect(eventCategoryLabel(t(en), key, type, "en")).not.toMatch(HEBREW);
        expect(eventCategoryLabel(t(he), key, type, "he")).toBe(key);
      }
    }
  });

  it("a value that is on no list is shown as it is", () => {
    expect(eventCategoryLabel(t(en), "פיקניק", "event", "en")).toBe("פיקניק");
    expect(eventCategoryLabel(t(en), null, "event", "en")).toBeNull();
  });
});

const EVENT = {
  id: 1, type: "event", title: "Market day", who: "Dana", city: "חיפה", category: "שוק", date: "2026-12-29",
  time: "10:00", price: 0, accent: "green", href: "/events/1",
};

describe("on the screen", () => {
  it("an event row: town and tag in English on /en, as stored on /he", () => {
    const { unmount } = show(<EventEntryRow entry={EVENT} freeLabel="free" />, "en");
    expect(screen.getByText(/Dana · Haifa/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(HEBREW);
    unmount();
    show(<EventEntryRow entry={EVENT} freeLabel="free" />, "he");
    expect(screen.getByText(/Dana · חיפה/)).toBeInTheDocument();
    expect(screen.getByText("שוק")).toBeInTheDocument();
  });

  it("a search hit", () => {
    show(<OfferLine offer={{ kind: "event", id: "1", title: "Market day", producer_name: "Dana", city: "באר שבע" }} />, "en");
    expect(screen.getByText(/Be'er Sheva/)).toBeInTheDocument();
  });

  it("a delivery row lists its towns in English", () => {
    show(<ul><AreaTermsRow rows={[{ city: "חיפה" }, { city: "עכו" }]} /></ul>, "en");
    expect(screen.getByTestId("area-plain-cities-names")).toHaveTextContent(/^Haifa, (Acre|Akko)$/);
  });

  it("a town chip shows English and still picks the stored town", () => {
    const onPick = vi.fn();
    show(<PopularCityChips onPick={onPick} cities={[{ canonical: "זכרון יעקב" }]} />, "en");
    const chip = screen.getByRole("button");
    expect(chip.textContent).not.toMatch(HEBREW);
    chip.click();
    expect(onPick).toHaveBeenCalledWith("זכרון יעקב");
  });

  it("the town picker shows both names on /en, only the Hebrew on /he", () => {
    const picker = <CitySearch id="town" label="Town" value="זכרון" onChange={() => {}} />;
    const { unmount } = show(picker, "en");
    screen.getByRole("combobox").focus();
    return Promise.resolve().then(async () => {
      const option = (await screen.findAllByRole("option"))[0];
      expect(within(option).getByText("זכרון יעקב")).toBeInTheDocument();
      expect(option.textContent).toMatch(/[A-Z][a-z]+.*זכרון יעקב/);
      unmount();
      show(picker, "he");
      screen.getByRole("combobox").focus();
      expect((await screen.findAllByRole("option"))[0].textContent).toBe("זכרון יעקב");
    });
  });
});

describe("the order sheet's pickup place", () => {
  const label = (city) => cityLabel(NAMES.places, city);
  const slot = (id) => ({ start: "2026-11-20T08:00:00Z", location_id: id });
  const points = [
    { id: "a", label: "החנות", city: "חיפה", address: "הרצל 1" },
    { id: "b", label: null, city: "חיפה", address: null },
    { id: "c", label: "חיפה", city: "חיפה", address: null },
  ];

  it("shows the town in English after the business's own name for the place", () => {
    expect(onlyPickupPlace([slot("a")], { points, locations: [], cityLabel: label })).toBe("החנות, Haifa");
    expect(onlyPickupPlace([slot("b")], { points, locations: [], cityLabel: label })).toBe("Haifa");
    expect(onlyPickupPlace([{ start: "x" }], { points: [], locations: [{ label: null, city: "חיפה", is_primary: true }], cityLabel: label })).toBe("Haifa");
  });

  it("does not repeat the town when the place is named after it", () => {
    expect(onlyPickupPlace([slot("c")], { points, locations: [], cityLabel: label })).toBe("Haifa");
  });

  it("the choice between points keeps the point's id, and Hebrew without a list", () => {
    expect(pickupPlaces([slot("a"), slot("b")], points, label)).toEqual([{ id: "a", text: "החנות, Haifa" }, { id: "b", text: "Haifa" }]);
    expect(pickupPlaces([slot("a"), slot("b")], points)).toEqual([{ id: "a", text: "החנות, חיפה" }, { id: "b", text: "חיפה" }]);
  });
});

describe("a sentence around a region", () => {
  const REGION_NAMES = REGIONS.map((r) => cityLabel(NAMES.places, r.name));

  it("does not say «the the» or «area area»", () => {
    const templates = JSON.stringify(en).match(/"[^"]*\{region\}[^"]*"/g);
    expect(templates.length).toBeGreaterThan(2);
    const bad = templates.flatMap((t) => REGION_NAMES.map((r) => t.replaceAll("{region}", r))).filter((t) => /\bthe the\b|\barea area\b/i.test(t));
    expect(bad).toEqual([]);
  });
});

describe("the direction of a field someone types into", () => {
  it.each([
    ["", undefined],
    [null, undefined],
    ["12", undefined],
    ["Dana", undefined],
    ["דנה", "rtl"],
    ["100% טבעי (בלי סוכר).", "rtl"],
  ])("%s → %s", (typed, dir) => {
    expect(typedDir(typed)).toBe(dir);
  });
});

describe("the city of an earlier visit", () => {
  it.each([
    ["the search bar", (/** @type {any} */ savedCity) => (
      <DiscoverySearchBar locationTestId="place" locationAriaName="Town" onLocation={() => {}}
        searchTestId="search" searchLabel="Search" onSearch={() => {}} savedCity={savedCity} />
    )],
    ["the desktop row", (/** @type {any} */ savedCity) => <DiscoveryEntryRow testId="place" onPick={() => {}} savedCity={savedCity} />],
  ])("%s offers it in English and applies the stored name", (_, ui) => {
    const onPick = vi.fn();
    show(ui({ city: "חיפה", ready: true, onPick }), "en");
    const place = screen.getByTestId("place");
    expect(place).toHaveTextContent(/^Haifa\?$/);
    expect(place.getAttribute("aria-label")).toContain("Haifa");
    fireEvent.click(place);
    expect(onPick).toHaveBeenCalledExactlyOnceWith("חיפה");
  });
});

describe("the home search bar with a town chosen", () => {
  it.each([["en", "Haifa"], ["he", "חיפה"]])("on /%s it reads %s", (locale, shown) => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    show(<HomeHero locale={locale} discoveryEntry={{ city: "חיפה", onPick: () => {} }} />, locale);
    expect(screen.getByTestId("home-entry-location")).toHaveTextContent(shown);
    vi.unstubAllGlobals();
  });
});
