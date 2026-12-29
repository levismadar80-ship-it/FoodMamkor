// MEH-3457: the signup request carries the ownership box only when she imported.
import { afterEach, describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import {
  PENDING_KEY, claimPendingImport, clearPendingImport, formFromScan, importConsentFields,
  readPendingImport, savePendingImport, usePendingImport,
} from "@/lib/signup-import";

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

  it("never takes the record of an earlier import left on this browser", () => {
    savePendingImport({ rows: [{ name: "פוקאצ׳ה" }], sourceUrl: "https://example.com/", consentedAt: AT });
    expect(importConsentFields()).toEqual({});
    expect(importConsentFields(null)).toEqual({});
  });
});

describe("whose rows they are", () => {
  const rows = [{ name: "פוקאצ׳ה" }];
  const shown = (email) => renderHook(() => usePendingImport(email)).result.current?.rows ?? null;

  it("shows the rows to the account that signed up with them, and to no other", () => {
    savePendingImport({ rows, consentedAt: AT });
    expect(shown("owner@example.com")).toBeNull(); // the signup was not sent yet
    claimPendingImport("Owner@example.com ", { consentedAt: AT });
    expect(shown("owner@example.com")).toEqual(rows);
    expect(shown("someone.else@example.com")).toBeNull();
    expect(shown(null)).toBeNull();
    // eslint-disable-next-line no-restricted-syntax -- a test reading what the helper stored, nothing on screen
    expect(localStorage.getItem(PENDING_KEY)).not.toMatch(/owner@/i);
  });

  it("another person's signup on this browser does not take them (MEH-4467)", () => {
    savePendingImport({ rows, consentedAt: AT });
    claimPendingImport("second@example.com", null);
    claimPendingImport("second@example.com", { consentedAt: "2026-12-22T09:00:00.000Z" });
    expect(shown("second@example.com")).toBeNull();
    // Nor from the account that has them already.
    claimPendingImport("owner@example.com", { consentedAt: AT });
    claimPendingImport("second@example.com", undefined);
    expect(shown("owner@example.com")).toEqual(rows);
  });

  it("a new import without products drops the rows of the one before", () => {
    savePendingImport({ rows, consentedAt: AT });
    savePendingImport({ rows: [], consentedAt: AT });
    expect(readPendingImport()).toBeNull();
  });
});

describe("formFromScan", () => {
  it("a site title longer than a business name may be is not filled in", () => {
    const title = "מאפיית שקד | לחמי מחמצת, עוגות ומאפים טריים למשלוח בכל הארץ";
    expect(formFromScan({ producer_name: "" }, { name: title }).producer_name).toBe("");
    expect(formFromScan({ producer_name: "" }, { name: "מאפיית שקד" }).producer_name).toBe("מאפיית שקד");
  });

  it("a link too long for the signup is kept without its tracking part", () => {
    const url = `https://a.example.com/shop?utm=${"x".repeat(300)}`;
    expect(formFromScan({}, { url }).website).toBe("https://a.example.com/shop");
  });
});
