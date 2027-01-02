/**
 * MEH-4467 (Sapir 23/12): the business page's practical facts as one list of
 * rows. Real he.json, so the words a customer reads are what is asserted.
 * Matrix: 0 / 1 / many rows × closed / open, for each way a row is opened.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="map-drawn" /> }));
vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/DeliveryChecker", () => ({ default: () => null }));

import BusinessInfo from "@/app/[locale]/producer/[id]/components/BusinessInfo";
import { infoGroupLabel, infoRowOpenSummary, infoRowSummary, infoRowsOf } from "@/app/[locale]/producer/[id]/lib/info-rows";
import { revealSection } from "@/app/[locale]/producer/[id]/lib/reveal-section";

const TODAY = "2026-12-23";
const PIN = { kind: "branch", is_primary: true, lat: 32, lng: 34, precision: "exact", id: 1 };
const POINT = { kind: "pickup", id: 2, label: "החווה", city: "עתלית", lat: 32.7, lng: 34.9 };
const BASE = { id: 7, name: "חוות", city: "חיפה", has_physical_location: false, offers_delivery: false, delivery_areas: [], locations: [] };
const DELIVERY = { offers_delivery: true, delivery_areas: [{ id: 1, city: "חיפה" }, { id: 2, city: "עכו" }] };
const HOURS = { opening_hours: "Sun-Sat 07:00-14:00" };
const PLACE = { has_physical_location: true, locations: [PIN] };
const MANY = { ...BASE, ...DELIVERY, ...HOURS, has_physical_location: true, locations: [PIN, POINT] };

const show = (producer) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <BusinessInfo producer={producer} />
    </NextIntlClientProvider>,
  );
const isOpen = (key) => screen.getByTestId(`info-${key}`).dataset.open;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.history.replaceState(null, "", "/x");
});
afterEach(() => window.history.replaceState(null, "", "/x"));

describe("how many rows", () => {
  it("0 facts: no section at all", () => {
    expect(show(BASE).container).toBeEmptyDOMElement();
  });

  it("1 fact: an open section under its own name, nothing to tap", () => {
    const { container } = show({ ...BASE, ...PLACE });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("הגעה ומיקום");
    expect(screen.queryByRole("button", { expanded: false })).toBeNull();
    expect(screen.getByTestId("map-drawn")).toBeInTheDocument();
    expect(container.innerHTML).toContain('id="section-location"');
  });

  it("only delivery, to the whole country: the open section says it once", () => {
    show({ ...BASE, offers_delivery: true, delivery_nationwide: true });
    expect(screen.getAllByText(/לכל הארץ/)).toHaveLength(1);
  });

  it("many, closed: each row says its line, the details are hidden on a phone and shown from lg", () => {
    show(MANY);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("משלוח, שעות והגעה");
    expect(screen.getAllByRole("heading", { level: 3 }).slice(0, 2).map((h) => h.textContent)).toEqual(["משלוח", "איסוף עצמי"]);
    expect(within(screen.getByTestId("info-location")).getByRole("heading", { level: 3 })).toHaveTextContent(/^מיקום$/);
    expect(screen.getByTestId("info-delivery")).toHaveTextContent("לשני יישובים");
    expect(screen.getByTestId("info-pickup")).toHaveTextContent("חינם · עתלית");
    expect(screen.getByTestId("info-hours")).toHaveTextContent("היום פתוח למבקרים 7:00–14:00");
    for (const key of ["delivery", "pickup", "hours", "location"]) {
      const toggle = screen.getByTestId(`info-${key}-toggle`);
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      const panel = document.getElementById(toggle.getAttribute("aria-controls"));
      expect(panel.className).toContain("hidden");
      expect(panel.className).toContain("lg:block");
    }
  });

  it("the closed line leaves when the details are in view: after a tap, and from lg", () => {
    show({ ...MANY, delivery_areas: [], delivery_nationwide: true, delivery_excluded_cities: ["אילת", "קצרין"] });
    const row = screen.getByTestId("info-delivery");
    const line = "לכל הארץ, למעט שני יישובים";
    expect(within(row).getByText(line).closest("p").className).toContain("lg:hidden");
    expect(screen.getByTestId("info-delivery-toggle")).toHaveAccessibleName(`משלוח ${line}`);
    fireEvent.click(screen.getByTestId("info-delivery-toggle"));
    expect(within(row).queryByText(line)).toBeNull();
    expect(screen.getByTestId("info-delivery-toggle")).toHaveAccessibleName("משלוח");
    expect(within(row).getByTestId("nationwide-except")).toBeInTheDocument();
  });

  it("many, open: a tap opens that row only, a second tap closes it; the map waits for its row", () => {
    show(MANY);
    expect(screen.queryByTestId("map-drawn")).toBeNull();
    fireEvent.click(screen.getByTestId("info-location-toggle"));
    expect([isOpen("location"), isOpen("hours")]).toEqual(["true", "false"]);
    expect(screen.getByTestId("map-drawn")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("info-location-toggle"));
    expect(isOpen("location")).toBe("false");
  });

  it("a row with nothing more to say has no toggle: pickup with no point, other stores", () => {
    show({ ...BASE, ...DELIVERY, pickup_points: true, partner_stores: ["פארמרים"] });
    expect(screen.getByTestId("info-pickup")).toHaveTextContent("איסוף עצמיחינם");
    expect(screen.queryByTestId("info-pickup-toggle")).toBeNull();
    expect(screen.getByTestId("info-stores")).toHaveTextContent("המוצרים נמכרים גם דרך פארמרים");
    expect(screen.queryByTestId("info-stores-toggle")).toBeNull();
  });
});

// Sapir 31/12: «חינם», and under it «הוד השרון» again as a list of one.
describe("a pickup row that is only a town", () => {
  const pickup = (...points) =>
    show({ ...BASE, ...DELIVERY, pickup_points: true, locations: points.map((p) => ({ kind: "pickup", city: "הוד השרון", ...p })) });
  const row = () => screen.getByTestId("info-pickup");

  it.each([
    ["an area on the map, not a door", { precision: "approximate", lat: 32.1, lng: 34.8 }],
    ["no place on the map", {}],
  ])("%s: the town once, on the line, nothing to open", (_, point) => {
    pickup(point);
    expect(row()).toHaveTextContent("איסוף עצמיחינם · הוד השרון");
    expect(within(row()).getAllByText(/הוד השרון/)).toHaveLength(1);
    expect(screen.queryByTestId("info-pickup-toggle")).toBeNull();
  });

  it.each([
    ["a name", [{ label: "שוק הנמל" }]],
    ["hours", [{ opening_hours: "ראשון 10:00-12:00" }]],
    ["a phone", [{ phone: "0501234567" }]],
    ["pickup days", [{ pickup_days: ["שלישי"] }]],
    ["an order cutoff", [{ order_cutoff_day: "שני", order_cutoff_time: "20:00" }]],
    ["a group link", [{ pickup_group_url: "https://chat.whatsapp.com/x" }]],
    ["an exact point, with navigation", [{ precision: "exact", lat: 32.1, lng: 34.8 }]],
    ["two points", [{}, { city: "רעננה" }]],
  ])("%s: the details stay", (_, points) => {
    pickup(...points);
    expect(screen.getByTestId("info-pickup-toggle")).toBeInTheDocument();
  });
});

describe("a link to a row opens it", () => {
  it("on arrival, from the address", () => {
    window.history.replaceState(null, "", "/x#section-business-hours");
    show(MANY);
    expect([isOpen("hours"), isOpen("delivery")]).toEqual(["true", "false"]);
  });

  it("when the address changes, and from the search inside the page", () => {
    show(MANY);
    window.history.replaceState(null, "", "/x#section-delivery");
    act(() => void window.dispatchEvent(new HashChangeEvent("hashchange")));
    expect(isOpen("delivery")).toBe("true");
    act(() => revealSection("section-location"));
    expect(isOpen("location")).toBe("true");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("on every tap, also the second on the same link after the row was closed", () => {
    show(MANY);
    const link = document.createElement("a");
    link.href = "#section-location";
    link.innerHTML = "<span>עיר</span>";
    document.body.append(link);
    try {
      for (let tap = 0; tap < 2; tap += 1) {
        fireEvent.click(within(link).getByText("עיר"));
        expect(isOpen("location"), `tap ${tap + 1}`).toBe("true");
        fireEvent.click(screen.getByTestId("info-location-toggle"));
        expect(isOpen("location")).toBe("false");
      }
    } finally {
      link.remove();
    }
  });

  it("delivery and pickup each have a row only when the business set them", () => {
    const keysOf = (producer) => infoRowsOf(producer, TODAY).map((r) => r.key);
    expect(keysOf({ ...BASE, ...DELIVERY })).toEqual(["delivery"]);
    expect(keysOf({ ...BASE, offers_delivery: false, pickup_points: true })).toEqual(["pickup"]);
  });

  it("#section-delivery leads to pickup, or to the stores, when there is no delivery", () => {
    const idOf = (producer) => infoRowsOf(producer, TODAY)[0].id;
    expect(idOf({ ...BASE, pickup_points: true, locations: [POINT] })).toBe("section-delivery");
    expect(idOf({ ...BASE, partner_stores: ["פארמרים"] })).toBe("section-delivery");
    expect(infoRowsOf(MANY, TODAY).map((r) => r.id)).toEqual([
      "section-delivery", "section-pickup", "section-business-hours", "section-location",
    ]);
  });
});

describe("the words", () => {
  const t = createTranslator({ locale: "he", messages: he });
  // Wednesday 23/12/2026, 12:00 in Israel.
  const now = new Date("2026-12-23T10:00:00Z");
  const say = (key, producer) => infoRowSummary(key, { ...BASE, ...producer }, { t, now });

  it("prints a town in the page's language, in the three rows that name one", () => {
    const inEnglish = (key, producer) =>
      infoRowSummary(key, { ...BASE, ...producer }, { t, now, cityLabel: (city) => ({ עכו: "Acre", עתלית: "Atlit", חיפה: "Haifa" })[city] });
    expect(inEnglish("delivery", { offers_delivery: true, delivery_areas: [{ city: "עכו" }] })).toBe("Acre");
    expect(inEnglish("pickup", { locations: [POINT] })).toMatch(/Atlit$/);
    expect(inEnglish("location", {})).toBe("Haifa");
  });

  it.each([
    ["the whole country", { delivery_nationwide: true }, "לכל הארץ"],
    ["one town", { offers_delivery: true, delivery_areas: [{ city: "עכו" }] }, "עכו"],
    ["two zones of one town count once", { delivery_areas: [{ city: "עכו" }, { city: "עכו" }] }, "עכו"],
    ["two names of one town count once", { delivery_areas: [{ city: "הרצליה" }, { city: "הרצלייה" }] }, "הרצליה"],
    ["the country except two towns", { delivery_nationwide: true, delivery_excluded_cities: ["אילת", "קצרין"] }, "לכל הארץ, למעט שני יישובים"],
    ["no towns listed", { offers_delivery: true }, "בתיאום מראש"],
  ])("delivery, %s", (_name, producer, line) => expect(say("delivery", producer)).toBe(line));

  it.each([
    ["closed today", { opening_hours: "Sun-Mon 09:00-17:00" }, "היום סגור למבקרים"],
    ["by arrangement", { opening_hours: "Sun-Sat 09:00-17:00", by_arrangement: true, has_physical_location: true }, "בתיאום מראש"],
    ["text nobody can read by machine", { opening_hours: "לפי מזג האוויר" }, null],
    ["overnight hours are not \"closed\"", { opening_hours: "Sun-Sat 22:00-02:00" }, null],
    ["a day the parser skipped is not \"closed\"", { opening_hours: "Sun-Tue 09:00-17:00, Wed by phone" }, null],
    ["a span over Saturday is not \"closed\" on its later days", { opening_hours: "Tue-Sun 09:00-17:00" }, null],
    ["not open yet", { opening_hours: "Sun-Sat 07:00-14:00", opening_date: "2027-01-10" }, null],
    ["on vacation", { opening_hours: "Sun-Sat 07:00-14:00", availability_state: "on_vacation" }, null],
    ["a special date today beside visiting hours", { opening_hours: "Sun-Sat 07:00-14:00", special_hours: { "2026-12-23": { ranges: [] } } }, null],
    ["orders only", { order_window: { wednesday: [{ open: "09:00", close: "14:00" }] } }, "היום מקבלים הזמנות 9:00–14:00"],
    ["orders only, a day off", { order_window: { sunday: [{ open: "09:00", close: "14:00" }] } }, "היום לא מקבלים הזמנות"],
    ["orders only, a special date shuts today", { order_window: { wednesday: [{ open: "09:00", close: "14:00" }] }, special_hours: { "2026-12-23": { ranges: [] } } }, "היום לא מקבלים הזמנות"],
  ])("hours, %s", (_name, producer, line) => expect(say("hours", producer)).toBe(line));

  // Sapir 26/12: «למה כתוב פעמיים 3 ישוביים». An open row's line says only what
  // its details do not.
  it.each([
    ["the country", "delivery", { delivery_nationwide: true, delivery_excluded_cities: ["אילת", "קצרין"] }, null],
    ["one town, named in the details", "delivery", { delivery_areas: [{ city: "עכו" }] }, null],
    ["no towns: the details say \"בתיאום מראש\"", "delivery", { offers_delivery: true }, null],
    ["several towns: only the line counts them", "delivery", { delivery_areas: [{ city: "עכו" }, { city: "חיפה" }] }, "לשני יישובים"],
    ["the pickup place is in the details, its price is not", "pickup", { locations: [POINT] }, "חינם"],
    ["several points in one town: the line says it, so the rows do not", "pickup", { locations: [POINT, { ...POINT, label: "שוק" }] }, "חינם · שתי נקודות איסוף בעתלית"],
    ["two spellings of one town are one town", "pickup", { locations: [{ ...POINT, city: "תל אביב-יפו" }, { ...POINT, city: "תל אביב" }] }, "חינם · שתי נקודות איסוף בתל אביב-יפו"],
    ["points in two towns: each row says its own", "pickup", { locations: [POINT, { ...POINT, city: "עכו" }] }, "חינם"],
    ["visits by arrangement: the title of the hours says it", "hours", { opening_hours: "Sun-Sat 09:00-17:00", by_arrangement: true, has_physical_location: true }, null],
    ["today's hours", "hours", { opening_hours: "Sun-Mon 09:00-17:00" }, "היום סגור למבקרים"],
  ])("open: %s", (_name, key, producer, line) => expect(infoRowOpenSummary(key, { ...BASE, ...producer }, { t, now })).toBe(line));

  it("the group and its tab name only what the business has", () => {
    const tEn = createTranslator({ locale: "en", messages: en });
    const label = (keys, short) => infoGroupLabel(keys, t, { locale: "he", short });
    expect(label(["delivery", "pickup", "hours", "location"], true)).toBe("משלוח ושעות");
    expect(label(["pickup", "hours"], false)).toBe("איסוף ושעות");
    expect(label(["delivery", "pickup"], true)).toBe("משלוח ואיסוף");
    expect(label(["delivery", "pickup", "hours"], true)).toBe("משלוח ושעות");
    expect(label(["hours", "location"], false)).toBe("שעות והגעה");
    expect(label(["delivery", "stores"], true)).toBe("משלוח");
    expect(infoGroupLabel(["delivery", "hours"], tEn, { locale: "en", short: true })).toMatch(/^[A-Z]/);
  });
});
