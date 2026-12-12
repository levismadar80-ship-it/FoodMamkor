import { describe, it, expect } from "vitest";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { BRAND_NAME, BRAND_NAME_LATIN } from "@/lib/constants";

// MEH-4253: Google auto-corrected «mehamakor» to «hamakor». The WebSite /
// Organization JSON-LD already declares alternateName "Mehamakor" (MEH-2851),
// but no visible text on the page carried the Latin name, so nothing on the
// page backed the claim. The © line in both footers renders footer.copyright
// on every page; in Hebrew it now carries both spellings.
// Reads the message catalog (config shape): the footer test mocks t() to the
// key, so the rendered string is checked here instead.
describe("Latin brand name is visible on every page (MEH-4253)", () => {
  it("Hebrew © line carries the Hebrew and the Latin brand name", () => {
    expect(he.footer.copyright).toContain(BRAND_NAME);
    expect(he.footer.copyright).toContain(BRAND_NAME_LATIN);
  });

  it("English © line carries the Latin brand name", () => {
    expect(en.footer.copyright).toContain(BRAND_NAME_LATIN);
  });
});
