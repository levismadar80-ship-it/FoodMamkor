// MEH-3457: the signup request carries the ownership box only when she imported.
import { afterEach, describe, expect, it } from "vitest";
import { clearPendingImport, importConsentFields, savePendingImport } from "@/lib/signup-import";

const AT = "2026-12-21T09:00:00.000Z";

afterEach(() => clearPendingImport());

describe("importConsentFields", () => {
  it("sends nothing when she imported nothing", () => {
    expect(importConsentFields()).toEqual({});
  });

  it("sends the tick time and the link the page holds", () => {
    expect(importConsentFields({ consentedAt: AT, sourceUrl: "https://nuna-rest.co.il/" })).toEqual({
      import_consented_at: AT,
      import_source_url: "https://nuna-rest.co.il/",
    });
  });

  it("sends the time alone for a menu file", () => {
    expect(importConsentFields({ consentedAt: AT, sourceUrl: null })).toEqual({ import_consented_at: AT });
  });

  it("falls back to the record saved with the product rows after a reload", () => {
    savePendingImport({ rows: [{ name: "פוקאצ׳ה" }], sourceUrl: "https://example.com/", consentedAt: AT });
    expect(importConsentFields()).toEqual({
      import_consented_at: AT,
      import_source_url: "https://example.com/",
    });
  });
});
