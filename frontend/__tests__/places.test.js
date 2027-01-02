/**
 * MEH-1234 — lib/places provider abstraction.
 *
 * Covers: provider dispatch (key present → Google, absent → Nominatim),
 * dedupe of identical rows (the "שרה" ×4 bug), Google autocomplete/details
 * mapping into the normalized Place shape, and session-token minting.
 * `fetch` is stubbed — no network.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  hasGoogleKey,
  newSessionToken,
  autocompleteAddresses,
  resolveSuggestion,
  geocodeCity,
  composeScopedQuery,
} from "@/lib/places";

const KEY = "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY";

beforeEach(() => {
  vi.restoreAllMocks();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

function mockFetchOnce(payload, ok = true) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
    ok,
    json: async () => payload,
  });
}

describe("hasGoogleKey / newSessionToken", () => {
  it("hasGoogleKey reflects the env var at call time", () => {
    vi.stubEnv(KEY, "");
    expect(hasGoogleKey()).toBe(false);
    vi.stubEnv(KEY, "abc123");
    expect(hasGoogleKey()).toBe(true);
  });

  it("newSessionToken returns a non-empty string", () => {
    const t = newSessionToken();
    expect(typeof t).toBe("string");
    expect(t.length).toBeGreaterThan(0);
  });
});

describe("autocompleteAddresses — Nominatim fallback (no key)", () => {
  beforeEach(() => vi.stubEnv(KEY, ""));

  it("queries Nominatim (IL, he) and dedupes identical rows", async () => {
    // Four rows that render identically → the 'שרה ×4' bug. Expect 1 after dedupe.
    const dupRow = {
      place_id: 1,
      display_name: "שרה, רמת צבי - זכרון יעקב",
      address: { road: "שרה", suburb: "רמת צבי", city: "זכרון יעקב" },
      lat: "32.5",
      lon: "34.9",
    };
    const spy = mockFetchOnce([
      { ...dupRow, place_id: 1 },
      { ...dupRow, place_id: 2 },
      { ...dupRow, place_id: 3 },
      { ...dupRow, place_id: 4 },
    ]);

    const out = await autocompleteAddresses("שרה");
    const url = spy.mock.calls[0][0];
    expect(url).toContain("nominatim.openstreetmap.org");
    expect(url).toContain("countrycodes=il");
    expect(url).toContain("accept-language=he");
    // Deduped to one visible row.
    expect(out).toHaveLength(1);
    expect(out[0].provider).toBe("nominatim");
    expect(out[0].primary).toBe("שרה");
    expect(out[0].secondary).toBe("רמת צבי · זכרון יעקב");
  });

  it("resolveSuggestion returns the already-resolved Nominatim place (no network)", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const suggestion = {
      provider: "nominatim",
      raw: { street: "שרה 3", city: "חיפה", lat: 32.8, lng: 35.0 },
    };
    const place = await resolveSuggestion(suggestion);
    expect(place).toEqual(suggestion.raw);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("autocompleteAddresses — Google Places (key present)", () => {
  beforeEach(() => vi.stubEnv(KEY, "test-key"));

  it("calls the Places autocomplete endpoint and maps structuredFormat", async () => {
    const spy = mockFetchOnce({
      suggestions: [
        {
          placePrediction: {
            placeId: "p1",
            structuredFormat: {
              mainText: { text: "דרך שרה 12" },
              secondaryText: { text: "זכרון יעקב" },
            },
          },
        },
        // Duplicate visible row → deduped away.
        {
          placePrediction: {
            placeId: "p2",
            structuredFormat: {
              mainText: { text: "דרך שרה 12" },
              secondaryText: { text: "זכרון יעקב" },
            },
          },
        },
      ],
    });

    const out = await autocompleteAddresses("דרך שרה", {
      sessionToken: "sess-1",
    });
    expect(spy.mock.calls[0][0]).toContain("places.googleapis.com");
    const init = spy.mock.calls[0][1];
    expect(init.method).toBe("POST");
    expect(init.headers["X-Goog-Api-Key"]).toBe("test-key");
    const body = JSON.parse(init.body);
    expect(body.includedRegionCodes).toEqual(["il"]);
    expect(body.languageCode).toBe("he");
    expect(body.sessionToken).toBe("sess-1");
    // Deduped to one row, provider google.
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      provider: "google",
      primary: "דרך שרה 12",
      secondary: "זכרון יעקב",
    });
  });

  it("resolveSuggestion issues a Place Details call and normalizes the Place", async () => {
    const spy = mockFetchOnce({
      formattedAddress: "דרך שרה 12, זכרון יעקב",
      location: { latitude: 32.57, longitude: 34.95 },
      addressComponents: [
        { types: ["route"], longText: "דרך שרה" },
        { types: ["street_number"], longText: "12" },
        { types: ["locality"], longText: "זכרון יעקב" },
        { types: ["postal_code"], longText: "3095000" },
      ],
    });

    const place = await resolveSuggestion(
      { provider: "google", raw: { placeId: "p1" } },
      { sessionToken: "sess-1" },
    );
    expect(spy.mock.calls[0][0]).toContain("/v1/places/p1");
    expect(spy.mock.calls[0][0]).toContain("sessionToken=sess-1");
    expect(place).toEqual({
      displayName: "דרך שרה 12, זכרון יעקב",
      street: "דרך שרה 12",
      neighborhood: "",
      city: "זכרון יעקב",
      postcode: "3095000",
      lat: 32.57,
      lng: 34.95,
    });
  });
});

/**
 * MEH-2014 PR 2 — geocodeCity.
 *
 * Added after the CI reviewer noticed that `MapManualOrigin.test.jsx` mocks the
 * whole `@/lib/places` module, so geocodeCity's OWN body — the empty-query
 * guard, the `Array.isArray` guard, the resolve step and the `Number.isFinite`
 * extraction — was never executed by any test. The QA harness exercises it in a
 * real browser, but only along the happy path with both providers route-mocked;
 * the null branches had no coverage at all.
 *
 * Driven through the Nominatim path (no key) so the two-step
 * autocomplete → resolve runs for real against a stubbed `fetch`.
 */
describe("geocodeCity (MEH-2014 PR 2)", () => {
  beforeEach(() => vi.stubEnv(KEY, ""));

  const row = (lat, lon) => [
    { place_id: 7, display_name: "חיפה, ישראל", lat, lon, address: { city: "חיפה" } },
  ];

  it("resolves a city name to {lat, lng}", async () => {
    mockFetchOnce(row("32.794", "34.9896"));
    await expect(geocodeCity("חיפה")).resolves.toEqual({ lat: 32.794, lng: 34.9896 });
  });

  it("returns null for an empty or whitespace query without calling the provider", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    await expect(geocodeCity("   ")).resolves.toBe(null);
    await expect(geocodeCity(null)).resolves.toBe(null);
    expect(spy).not.toHaveBeenCalled();
  });

  it("returns null when the provider matches nothing", async () => {
    mockFetchOnce([]);
    await expect(geocodeCity("עיר שלא קיימת")).resolves.toBe(null);
  });

  it("returns null when the matched row carries no usable coordinates", async () => {
    // Nominatim omits lat/lon on some row types; `Number(undefined)` is NaN,
    // and NaN coordinates would sort every producer to Infinity distance.
    mockFetchOnce([{ place_id: 8, display_name: "חיפה", address: { city: "חיפה" } }]);
    await expect(geocodeCity("חיפה")).resolves.toBe(null);
  });

  it("re-throws a provider rejection instead of reporting a no-match", async () => {
    // MEH-1766: "provider said no" must stay distinguishable from "no such
    // city". The caller turns both into the same toast, but only after it can
    // tell them apart.
    mockFetchOnce({}, false);
    await expect(geocodeCity("חיפה")).rejects.toThrow(/rejected/i);
  });
});


// MEH-2181 — city-scoped address lookup. The assertions read the URL / request
// body the provider was ACTUALLY called with, not a re-implementation of the
// composer, so a change that composes correctly in the helper but forgets to
// use it in one of the two branches still fails.
describe("composeScopedQuery (MEH-2181)", () => {
  it("appends the city when it is absent from the query", () => {
    expect(composeScopedQuery("דרך שרה", "זכרון יעקב")).toBe("דרך שרה, זכרון יעקב");
  });

  it("does NOT double-append when the seller already typed the city", () => {
    expect(composeScopedQuery("דרך שרה, זכרון יעקב", "זכרון יעקב")).toBe(
      "דרך שרה, זכרון יעקב",
    );
  });

  it("is a no-op with no city, a blank city, or a blank query", () => {
    expect(composeScopedQuery("דרך שרה")).toBe("דרך שרה");
    expect(composeScopedQuery("דרך שרה", "   ")).toBe("דרך שרה");
    expect(composeScopedQuery("   ", "זכרון יעקב")).toBe("");
  });
});

describe("autocompleteAddresses — city scoping reaches BOTH providers (MEH-2181)", () => {
  it("Nominatim: the city rides the q= parameter", async () => {
    vi.stubEnv(KEY, "");
    const f = mockFetchOnce([]);
    await autocompleteAddresses("דרך שרה", { city: "זכרון יעקב" });
    const url = f.mock.calls[0][0];
    expect(decodeURIComponent(url)).toContain("q=דרך שרה, זכרון יעקב");
    // The MEH-1234 provider contract is untouched by the scoping.
    expect(url).toContain("countrycodes=il");
    expect(url).toContain("accept-language=he");
    // ...and none of the geographic-restriction knobs the ticket forbids.
    expect(url).not.toContain("bounded=");
    expect(url).not.toContain("viewbox=");
  });

  it("Google: the city rides the `input` field", async () => {
    vi.stubEnv(KEY, "abc123");
    const f = mockFetchOnce({ suggestions: [] });
    await autocompleteAddresses("דרך שרה", { city: "זכרון יעקב" });
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body.input).toBe("דרך שרה, זכרון יעקב");
    expect(body.includedRegionCodes).toEqual(["il"]);
    // No locationRestriction / locationBias — scoping is query-side only.
    expect(body).not.toHaveProperty("locationRestriction");
    expect(body).not.toHaveProperty("locationBias");
  });

  // Split per provider on purpose: both branches share one `fetch` spy, so
  // asserting them in a single test reads call[0] twice and silently checks
  // the Nominatim call for a Google body. (That is exactly how the first
  // version of this test failed — worth the two extra lines.)
  it("omitting `city` leaves Nominatim byte-identical to before", async () => {
    vi.stubEnv(KEY, "");
    const nom = mockFetchOnce([]);
    await autocompleteAddresses("דרך שרה");
    expect(decodeURIComponent(nom.mock.calls[0][0])).toContain("q=דרך שרה&");
  });

  it("omitting `city` leaves Google byte-identical to before", async () => {
    vi.stubEnv(KEY, "abc123");
    const goog = mockFetchOnce({ suggestions: [] });
    await autocompleteAddresses("דרך שרה");
    expect(JSON.parse(goog.mock.calls[0][1].body).input).toBe("דרך שרה");
  });
});

describe("a picked place with no street (Refs MEH-4467)", () => {
  it("Google: its line comes without the country, in the page's language", async () => {
    vi.stubEnv(KEY, "abc123");
    mockFetchOnce({
      formattedAddress: "שוק תלפיות, חיפה, ישראל",
      addressComponents: [
        { longText: "חיפה", types: ["locality", "political"] },
        { longText: "ישראל", shortText: "IL", types: ["country", "political"] },
      ],
      location: { latitude: 32.8, longitude: 35 },
    });
    const place = await resolveSuggestion({ provider: "google", raw: { placeId: "p1" } }, {});
    expect(place).toMatchObject({ street: "", city: "חיפה", displayName: "שוק תלפיות, חיפה" });
  });

  it("Nominatim: the same, and a line that is only the country stays", async () => {
    vi.stubEnv(KEY, "");
    mockFetchOnce([
      { place_id: 1, display_name: "Talpiot Market, Haifa, Israel", lat: "32.8", lon: "35", address: { city: "Haifa", country: "Israel" } },
      { place_id: 2, display_name: "Israel", lat: "31", lon: "35", address: { country: "Israel" } },
    ]);
    const rows = await autocompleteAddresses("Talpiot");
    const places = await Promise.all(rows.map((row) => resolveSuggestion(row, {})));
    expect(places.map((place) => place.displayName)).toEqual(["Talpiot Market, Haifa", "Israel"]);
  });
});
