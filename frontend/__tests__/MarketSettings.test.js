/**
 * MEH-4444 — one market settings table (lib/site-region.js). The callers read
 * the market from it, so a second region is a row there, not a code search.
 * Runs the real modules; nothing is read as text.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { MARKET, MARKET_TIME_ZONE, REGIONS, SITE_REGION } from "@/lib/site-region";
import { autocompleteAddresses } from "@/lib/places";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("market settings (MEH-4444)", () => {
  it("MARKET is the row of SITE_REGION, and the zone is its zone", () => {
    expect(MARKET).toBe(REGIONS[SITE_REGION]);
    expect(MARKET_TIME_ZONE).toBe(MARKET.timeZone);
  });

  it("every region names all six settings", () => {
    for (const [code, r] of Object.entries(REGIONS)) {
      expect(code).toMatch(/^[A-Z]{2}$/);
      expect(Intl.DateTimeFormat(undefined, { timeZone: r.timeZone }).resolvedOptions().timeZone).toBe(r.timeZone);
      expect(r.currency).toMatch(/^[A-Z]{3}$/);
      expect(r.phoneCountryCode).toMatch(/^\d{1,3}$/);
      expect(r.geocodeCountry).toBe(code.toLowerCase());
      expect(r.locale.length).toBeGreaterThan(1);
      expect(r.currencySymbol.length).toBeGreaterThan(0);
    }
  });

  it("the address search is limited to the market's country", async () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", "");
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({ ok: true, json: async () => [] });
    await autocompleteAddresses("הרצל 1");
    expect(f.mock.calls[0][0]).toContain(`countrycodes=${MARKET.geocodeCountry}`);
  });
});
