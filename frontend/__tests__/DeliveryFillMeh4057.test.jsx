/**
 * MEH-4057 — «ספרו לנו לאן אתם שולחים» on the owner's delivery card: a sentence
 * becomes a draft of the card (DeliveryFill → FormFillBox, form=delivery).
 * States: zones in the draft 0 / 1 / many; the box closed / open; owner card
 * vs the admin's (no box). A stated value replaces, an unstated one keeps the
 * card's value; nothing is saved until «שמירה».
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { DeliveryCard } from "@/app/[locale]/producer/dashboard/edit/cards";
import { deliveryDraftPatch } from "@/app/[locale]/producer/dashboard/edit/cards/DeliveryFill";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

const D = he.dashboard.producer.delivery;
const SENTENCE = "משלוח לכל הארץ 29 ש״ח, חינם מעל 500, ומפרדס חנה עד זכרון יעקב חינם מעל 250.";
const ZONE = { cities: ["פרדס חנה-כרכור", "זכרון יעקב"], delivery_fee: null, free_delivery_above: 250, delivery_min_order: null };
const DRAFT = {
  nationwide: "nationwide",
  delivery_cities: [],
  excluded_cities: [],
  delivery_fee: 29,
  free_delivery_above: 500,
  delivery_min_order: null,
  zones: [ZONE],
};
const pickupOnly = { has_physical_location: true, offers_delivery: false, delivery_areas: [], delivery_zones: [] };
const form0 = { nationwide: false, cities: [], excluded: [], zones: [], fee: "", freeAbove: "", minOrder: "40" };
const suggest = (c) => c.join(" + ");

function renderCard(profile, props = {}) {
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <DeliveryCard profile={profile} onSave={vi.fn()} {...props} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
  api.put.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: { form: "delivery", draft: DRAFT } });
});

describe("deliveryDraftPatch (MEH-4057)", () => {
  it("0 zones: nationwide and the money, nothing else touched", () => {
    const p = deliveryDraftPatch({ ...DRAFT, zones: [] }, form0, suggest);
    expect(p).toEqual({ offersDelivery: true, nationwide: true, cities: [], excluded: [], fee: 29, freeAbove: 500 });
    expect(p).not.toHaveProperty("minOrder"); // not stated: the card keeps «40»
    expect(p).not.toHaveProperty("zones");
  });

  it("1 zone: a named zone with its own free-above", () => {
    const [z] = deliveryDraftPatch(DRAFT, form0, suggest).zones;
    expect(z).toMatchObject({ name: "פרדס חנה-כרכור + זכרון יעקב", cities: ZONE.cities, free: 250, fee: "", min: "" });
  });

  it("many zones, and a drafted zone takes its cities out of an old one", () => {
    const old = { key: "z0", name: "צפון", cities: ["זכרון יעקב", "חיפה"], days: [], min: "", fee: "", free: "", dmin: "", dmax: "", cutDay: "", cutTime: "" };
    const north = { cities: ["עכו"], delivery_fee: 15, free_delivery_above: null, delivery_min_order: null };
    const zones = deliveryDraftPatch({ ...DRAFT, zones: [ZONE, north] }, { ...form0, zones: [old] }, suggest).zones;
    expect(zones.map((z) => z.cities)).toEqual([["חיפה"], ZONE.cities, ["עכו"]]);
  });

  it("cities mode: drafted cities and zone cities join the card's list", () => {
    const p = deliveryDraftPatch(
      { ...DRAFT, nationwide: null, delivery_cities: ["חיפה"] },
      { ...form0, cities: ["עכו"] },
      suggest,
    );
    expect(p.nationwide).toBe(false);
    expect(p.cities).toEqual(["עכו", "חיפה", ...ZONE.cities]);
  });

  it("applied twice: no emptied zone is left, and the names stay different", () => {
    const first = deliveryDraftPatch(DRAFT, form0, suggest);
    const second = deliveryDraftPatch(DRAFT, { ...form0, ...first }, suggest);
    expect(second.zones).toHaveLength(1);
    expect(new Set(second.zones.map((z) => z.name)).size).toBe(second.zones.length);
    expect(second.zones.every((z) => z.cities.length > 0)).toBe(true);
  });

  it("a fee alone turns delivery on, or the card would save it as null", () => {
    const p = deliveryDraftPatch({ nationwide: null, delivery_cities: [], excluded_cities: [], delivery_fee: 20, free_delivery_above: null, delivery_min_order: null, zones: [] }, form0, suggest);
    expect(p).toMatchObject({ offersDelivery: true, nationwide: false, fee: 20 });
  });

  it("never more zones than the save allows", () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ cities: [`עיר ${i}`], delivery_fee: 10, free_delivery_above: null, delivery_min_order: null }));
    expect(deliveryDraftPatch({ ...DRAFT, zones: many }, form0, suggest).zones).toHaveLength(20);
  });

  it("an empty draft changes nothing", () => {
    const empty = { nationwide: null, delivery_cities: [], excluded_cities: [], delivery_fee: null, free_delivery_above: null, delivery_min_order: null, zones: [] };
    expect(deliveryDraftPatch(empty, form0, suggest)).toEqual({});
  });
});

describe("the box on the card (MEH-4057)", () => {
  it("closed by default; open, read, the card fills, and «שמירה» sends it", async () => {
    renderCard(pickupOnly);
    expect(screen.getByTestId("form-fill-delivery-text")).not.toBeVisible();
    fireEvent.click(screen.getByTestId("form-fill-delivery-toggle"));
    expect(screen.getByTestId("form-fill-delivery-text")).toBeVisible();
    fireEvent.change(screen.getByTestId("form-fill-delivery-text"), { target: { value: SENTENCE } });
    fireEvent.click(screen.getByTestId("form-fill-delivery-read"));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/producers/me/ai-fill/delivery", { text: SENTENCE }));
    await waitFor(() => expect(screen.getByLabelText(D.delivery_nationwide)).toBeChecked());
    expect(api.put).not.toHaveBeenCalled(); // a draft, not a save
    fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const body = api.put.mock.calls.at(-1)[1];
    expect(body.delivery_nationwide).toBe(true);
    expect(body.delivery_fee).toBe(29);
    expect(body.free_delivery_above).toBe(500);
    expect(body.delivery_zones).toEqual([
      expect.objectContaining({ name: "פרדס חנה-כרכור וזכרון יעקב", cities: ZONE.cities, free_delivery_above: 250 }),
    ]);
  });

  it("not on the admin's card: the route fills the signed-in owner's business", () => {
    renderCard(pickupOnly, { saveUrl: "/admin/producers/abc" });
    expect(screen.queryByTestId("form-fill-delivery")).toBeNull();
  });
});
