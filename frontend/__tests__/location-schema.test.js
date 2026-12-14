import { describe, it, expect } from "vitest";
import { LocationInputSchema, LOCATION_INPUT_ERROR_KEYS } from "@/lib/schemas";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

// MEH-1421 (MEH-1388 chunk 4a): the Rule-19 payload guard LocationsEditor
// safeParse's before every POST/PUT to /producers/me/locations. Bounds mirror
// the backend ProducerLocationCreate.

describe("LocationInputSchema (MEH-1421)", () => {
  const valid = {
    kind: "pickup",
    label: "נקודת איסוף צפון",
    city: "חיפה",
    address: "הרצל 5",
    lat: 32.79,
    lng: 34.98,
    opening_hours: "א'-ה' 9-17",
    phone: "050-1234567",
    is_primary: false,
    location_precision: "exact",
  };

  it("accepts a full valid payload", () => {
    expect(LocationInputSchema.safeParse(valid).success).toBe(true);
  });

  it("accepts a minimal payload (only kind; coords null)", () => {
    const r = LocationInputSchema.safeParse({ kind: "branch", lat: null, lng: null });
    expect(r.success).toBe(true);
  });

  it("rejects an unknown kind", () => {
    const r = LocationInputSchema.safeParse({ ...valid, kind: "warehouse" });
    expect(r.success).toBe(false);
  });

  it("rejects latitude out of bounds", () => {
    const r = LocationInputSchema.safeParse({ ...valid, lat: 200 });
    expect(r.success).toBe(false);
  });

  it("rejects longitude out of bounds", () => {
    const r = LocationInputSchema.safeParse({ ...valid, lng: -200 });
    expect(r.success).toBe(false);
  });

  it("rejects an invalid precision", () => {
    const r = LocationInputSchema.safeParse({ ...valid, location_precision: "fuzzy" });
    expect(r.success).toBe(false);
  });
});

// MEH-3158: the schema's hand-written messages are message keys, translated by
// LocationsEditor from settings.locations.form.errors. A key the schema emits
// with no entry in a locale would show the raw key in the form.
describe("LocationInputSchema error keys (MEH-3158)", () => {
  const base = { kind: "pickup", lat: null, lng: null };
  const firstMessage = (payload) => LocationInputSchema.safeParse(payload).error?.issues[0].message;

  it("emits a listed key for a bad kind, latitude and longitude", () => {
    expect(firstMessage({ ...base, kind: "shop" })).toBe("kind_required");
    expect(firstMessage({ ...base, lat: 200 })).toBe("lat_invalid");
    expect(firstMessage({ ...base, lng: -200 })).toBe("lng_invalid");
  });

  it("every listed key has a message in he.json and en.json", () => {
    for (const key of LOCATION_INPUT_ERROR_KEYS) {
      expect(he.settings.locations.form.errors[key], `he ${key}`).toBeTruthy();
      expect(en.settings.locations.form.errors[key], `en ${key}`).toBeTruthy();
    }
  });
});
