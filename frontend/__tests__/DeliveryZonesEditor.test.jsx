/**
 * MEH-3484 — «אזורי משלוח» inside the DeliveryCard (owner dashboard + admin).
 * States: 0 / 1 / many zones; a city ticked in a zone takes the zone's values
 * (its own boxes give way to «באזור …»); a city sits in one zone only; the
 * save sends `delivery_zones`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { DeliveryCard } from "@/app/[locale]/producer/dashboard/edit/cards";
import DeliveryZonesEditor, {
  suggestZoneName,
  pickCities,
  zonesFromProfile,
  zonesForSave,
} from "@/app/[locale]/producer/dashboard/edit/cards/DeliveryZonesEditor";
import { shownText } from "./helpers/shown-text";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

const D = he.dashboard.producer.delivery;

const base = {
  has_physical_location: true,
  offers_delivery: true,
  delivery_nationwide: false,
  delivery_areas: [
    { city: "קריית ביאליק", delivery_day: "שני", delivery_days: ["שני", "חמישי"], zone_name: "קריות", min_order: 120 },
    { city: "קריית מוצקין", delivery_day: "שני", delivery_days: ["שני", "חמישי"], zone_name: "קריות", min_order: 120 },
    { city: "חיפה", delivery_day: "ראשון" },
  ],
  delivery_zones: [
    { name: "קריות", cities: ["קריית ביאליק", "קריית מוצקין"], delivery_days: ["שני", "חמישי"], min_order: 120, delivery_fee: 25, free_delivery_above: 300 },
  ],
};

function renderCard(profile) {
  const onSave = vi.fn();
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <DeliveryCard profile={profile} onSave={onSave} />
    </NextIntlClientProvider>,
  );
  return { onSave };
}

const save = () => fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
const sent = () => api.put.mock.calls.at(-1)[1];

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
  api.put.mockResolvedValue({ data: {} });
});

describe("DeliveryZonesEditor (MEH-3484)", () => {
  it("0 zones: the empty line and the add button; the save sends []", async () => {
    renderCard({ ...base, delivery_zones: [], delivery_areas: [{ city: "חיפה", delivery_day: "ראשון" }] });
    expect(screen.getByTestId("delivery-zones-empty").textContent).toBe(D.zone_empty);
    expect(screen.getByTestId("delivery-day-select-חיפה")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("delivery-day-select-חיפה"), { target: { value: "שני" } });
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(sent().delivery_zones).toEqual([]);
  });

  it("1 zone: its cities show the zone instead of their own boxes", () => {
    renderCard(base);
    expect(screen.queryByTestId("delivery-zones-empty")).toBeNull();
    expect(screen.getByTestId("delivery-city-zone-קריית ביאליק").textContent).toContain("באזור קריות");
    expect(screen.queryByTestId("delivery-day-select-קריית ביאליק")).toBeNull();
    expect(screen.getByTestId("delivery-day-select-חיפה")).toBeInTheDocument();
    expect(screen.getByTestId("delivery-zone-0-day-חמישי")).toBeChecked();
    expect(screen.getByTestId("delivery-zone-0-free")).toHaveValue(300);
  });

  it("many zones: a city ticked in a second zone leaves the first", async () => {
    renderCard(base);
    fireEvent.click(screen.getByRole("button", { name: D.zone_add }));
    fireEvent.change(screen.getByTestId("delivery-zone-1-name"), { target: { value: "חיפה והסביבה" } });
    fireEvent.click(screen.getByTestId("delivery-zone-1-city-קריית מוצקין"));
    fireEvent.click(screen.getByTestId("delivery-zone-1-day-ראשון"));
    expect(screen.getByTestId("delivery-zone-0-city-קריית מוצקין")).not.toBeChecked();
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(sent().delivery_zones).toEqual([
      { name: "קריות", cities: ["קריית ביאליק"], delivery_days: ["שני", "חמישי"], min_order: 120, delivery_fee: 25, free_delivery_above: 300, delivery_days_min: null, delivery_days_max: null, order_cutoff_day: null, order_cutoff_time: null },
      { name: "חיפה והסביבה", cities: ["קריית מוצקין"], delivery_days: ["ראשון"], min_order: null, delivery_fee: null, free_delivery_above: null, delivery_days_min: null, delivery_days_max: null, order_cutoff_day: null, order_cutoff_time: null },
    ]);
  });

  it("deleting the only zone gives each city its own boxes back", () => {
    renderCard(base);
    fireEvent.click(screen.getByTestId("delivery-zone-0-remove"));
    expect(screen.getByTestId("delivery-zones-empty")).toBeInTheDocument();
    expect(screen.getByTestId("delivery-day-select-קריית ביאליק")).toBeInTheDocument();
  });

  it("a city outside every zone keeps its other stored days on save", async () => {
    renderCard({
      ...base,
      delivery_zones: [],
      delivery_areas: [{ city: "עכו", delivery_day: "שלישי", delivery_days: ["שלישי", "שישי"] }],
    });
    fireEvent.change(screen.getByTestId("delivery-min-input-עכו"), { target: { value: "90" } });
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(sent().delivery_areas[0].delivery_days).toEqual(["שלישי", "שישי"]);
  });

  // MEH-3511 reversed this (was «nationwide sends no zones»): a nationwide
  // business keeps its zones as areas on other terms, and their cities are
  // its own — there is no city list to drop them against.
  it("nationwide keeps its zones and their cities (MEH-3511)", async () => {
    renderCard(base);
    fireEvent.click(screen.getByLabelText(D.delivery_nationwide));
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(sent().delivery_areas).toEqual([]);
    expect(sent().delivery_zones.map((z) => [z.name, z.cities])).toEqual([
      ["קריות", ["קריית ביאליק", "קריית מוצקין"]],
    ]);
  });

  it("pickup only sends no zones", async () => {
    renderCard(base);
    fireEvent.click(screen.getByLabelText(D.offers_delivery));
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(sent().delivery_zones).toEqual([]);
  });
});

// MEH-4056: the zones of a nationwide business stand on their own, after the
// «חוץ מ» list, in the owner's words; a zone with no name gets one from its cities.
describe("nationwide zones, clearer (MEH-4056)", () => {
  const nationwide = {
    ...base,
    delivery_nationwide: true,
    delivery_areas: [],
    delivery_excluded_cities: ["אילת"],
  };

  it("the zones block is not inside the «חוץ מ» block", () => {
    renderCard(nationwide);
    const zones = screen.getByTestId("delivery-zones");
    const excluded = screen.getByText(D.delivery_excluded_label).parentElement;
    expect(excluded.contains(zones)).toBe(false);
    expect(within(zones).getByText(D.zones_label_nationwide)).toBeInTheDocument();
  });

  it("0 zones × nationwide: its own empty line, not «each city on its own»", () => {
    renderCard({ ...nationwide, delivery_zones: [] });
    expect(screen.getByTestId("delivery-zones-empty").textContent).toBe(D.zone_empty_nationwide);
  });

  it("many zones × nationwide: every zone is listed in the block", () => {
    renderCard({
      ...nationwide,
      delivery_zones: [
        ...nationwide.delivery_zones,
        { name: "צפון", cities: ["חיפה"], delivery_days: [], free_delivery_above: 250 },
      ],
    });
    const zones = screen.getByTestId("delivery-zones");
    expect(within(zones).getByTestId("delivery-zone-0")).toBeInTheDocument();
    expect(within(zones).getByTestId("delivery-zone-1")).toBeInTheDocument();
    // A hint is said in the first zone only.
    for (const hint of [he.search.cities_autocomplete.paste_hint, D.zone_days_hint, D.zone_free_above_hint, D.zone_cutoff_hint]) {
      expect(within(zones).getAllByText(shownText(hint))).toHaveLength(1);
      expect(within(screen.getByTestId("delivery-zone-0")).getByText(shownText(hint))).toBeInTheDocument();
    }
  });

  it("the days hint moves to the first zone that has the field; no zones, no hint", () => {
    const zones = [{ ...nationwide.delivery_zones[0], key: "a" }, { name: "צפון", cities: [], key: "b" }].map((z) => ({ days: [], ...z }));
    const editor = (list) => (
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <DeliveryZonesEditor zones={list} cities={[]} onChange={() => {}} hourDays={{ קריות: ["שני"] }} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(editor(zones));
    expect(within(screen.getByTestId("delivery-zone-1")).getByText(shownText(D.zone_days_hint))).toBeInTheDocument();
    expect(screen.getAllByText(shownText(D.zone_days_hint))).toHaveLength(1);
    rerender(editor([]));
    expect(screen.queryByText(shownText(D.zone_days_hint))).toBeNull();
  });

  const fmt = (key, v) => (key === "two" ? `${v.a} ו${v.b}` : `${v.a} ועוד ${v.n}`);

  it("suggestZoneName: 0 / 1 / 2 / many cities", () => {
    expect(suggestZoneName([], fmt)).toBe("");
    expect(suggestZoneName(["קיסריה"], fmt)).toBe("קיסריה");
    expect(suggestZoneName(["קיסריה", "זכרון יעקב"], fmt)).toBe("קיסריה וזכרון יעקב");
    expect(suggestZoneName(["פרדס חנה-כרכור", "בנימינה-גבעת עדה", "קיסריה"], fmt)).toBe("פרדס חנה-כרכור ועוד 2");
  });

  it("the name follows the cities until the owner types one", () => {
    const empty = { key: "n1", name: "", cities: [], days: [], min: "", fee: "", free: "", dmin: "", dmax: "", cutDay: "", cutTime: "" };
    const suggest = (c) => suggestZoneName(c, fmt);
    let zones = pickCities([empty], 0, ["קיסריה"], suggest);
    expect(zones[0].name).toBe("קיסריה");
    zones = pickCities(zones, 0, ["קיסריה", "זכרון יעקב"], suggest);
    expect(zones[0].name).toBe("קיסריה וזכרון יעקב");
    zones = pickCities([{ ...zones[0], name: "הצפון שלי" }], 0, ["קיסריה"], suggest);
    expect(zones[0].name).toBe("הצפון שלי");
  });

  it("a city taken by another zone leaves the first zone's auto-name too", () => {
    const blank = { name: "", cities: [], days: [], min: "", fee: "", free: "", dmin: "", dmax: "", cutDay: "", cutTime: "" };
    const suggest = (c) => suggestZoneName(c, fmt);
    let zones = pickCities([{ ...blank, key: "a" }, { ...blank, key: "b" }], 0, ["קיסריה", "חיפה"], suggest);
    expect(zones[0].name).toBe("קיסריה וחיפה");
    zones = pickCities(zones, 1, ["קיסריה"], suggest);
    expect(zones.map((z) => z.name)).toEqual(["חיפה", "קיסריה"]);
  });

  it("a long pair is never cut inside a city name", () => {
    const long = "קריית ביאליק הצפונית והמערבית";
    const name = suggestZoneName([long, "זכרון יעקב"], fmt);
    expect(name).toBe(`${long} ועוד 1`);
    expect(name.length).toBeLessThanOrEqual(40);
  });

  it("1 zone × nationwide: the zone and no empty line", () => {
    renderCard(nationwide);
    expect(screen.getByTestId("delivery-zone-0")).toBeInTheDocument();
    expect(screen.queryByTestId("delivery-zones-empty")).toBeNull();
  });

  it("through the card: an unnamed zone saves with the name of its ticked cities, no autoName in the body", async () => {
    renderCard({ ...base, delivery_zones: [] });
    fireEvent.click(screen.getByTestId("delivery-zone-add"));
    fireEvent.click(screen.getByTestId("delivery-zone-0-city-חיפה"));
    expect(screen.getByTestId("delivery-zone-0-name").value).toBe("חיפה");
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(sent().delivery_zones).toHaveLength(1);
    expect(sent().delivery_zones[0].name).toBe("חיפה");
    expect(sent().delivery_zones[0]).not.toHaveProperty("autoName");
  });

  it("a new nationwide zone shows the area example as its name placeholder", async () => {
    renderCard({ ...nationwide, delivery_zones: [] });
    fireEvent.click(screen.getByTestId("delivery-zone-add"));
    expect(screen.getByTestId("delivery-zone-0-name").getAttribute("placeholder")).toBe(D.zone_name_placeholder_nationwide);
  });
});

describe("a renamed zone says its old name (MEH-4197)", () => {
  const stored = [
    { name: "השרון", cities: ["נתניה"], delivery_days: ["שלישי"] },
    { name: "הגליל", cities: ["כרמיאל"], delivery_days: ["שני"] },
  ];

  it("an unchanged zone sends no previous_name", () => {
    const body = zonesForSave(zonesFromProfile(stored), null);
    expect(body.map((z) => z.previous_name)).toEqual([undefined, undefined]);
  });

  it("a renamed zone sends the name it was stored with; the others do not", () => {
    const form = zonesFromProfile(stored);
    form[0] = { ...form[0], name: "  שרון וחוף " };
    const body = zonesForSave(form, null);
    expect(body[0]).toMatchObject({ name: "שרון וחוף", previous_name: "השרון" });
    expect("previous_name" in body[1]).toBe(false);
  });

  it("a zone added in the editor has no previous name", () => {
    const form = [...zonesFromProfile([]), { key: "n1", name: "העמק", cities: [], days: [], min: "", fee: "", free: "", dmin: "", dmax: "", cutDay: "", cutTime: "" }];
    expect("previous_name" in zonesForSave(form, null)[0]).toBe(false);
  });
});

describe("two renames in one visit (MEH-4197 review)", () => {
  it("the second save names the zone as the first save stored it", async () => {
    renderCard(base);
    const name = () => screen.getByTestId("delivery-zone-0-name");
    fireEvent.change(name(), { target: { value: "קריות וחיפה" } });
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(sent().delivery_zones[0]).toMatchObject({ name: "קריות וחיפה", previous_name: "קריות" });
    await waitFor(() => expect(name()).toHaveValue("קריות וחיפה"));
    fireEvent.change(name(), { target: { value: "המפרץ" } });
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(sent().delivery_zones[0]).toMatchObject({ name: "המפרץ", previous_name: "קריות וחיפה" });
  });
});
