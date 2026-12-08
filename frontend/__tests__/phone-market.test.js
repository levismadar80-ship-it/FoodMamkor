/**
 * MEH-4465: lib/phone.js reads every notation in
 * tests/fixtures/phone-notations.json as the server does (the server half is
 * tests/test_meh4465_phone_parity.py), and the helpers built on it keep the
 * outputs they had before the market moved into MARKET.phone.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { marketNational, localMobile } from "@/lib/phone";
import { normalizePhone, toE164Phone } from "@/lib/utils";
import { validateIsraeliPhone } from "@/lib/validators";
import { sameIlPhone } from "@/lib/order-sheet";
import { localPhone } from "@/lib/product-orders";

// Test data shared with pytest, not source text (testing.md MEH-3531).
const FIXTURE = path.resolve(__dirname, "../../tests/fixtures/phone-notations.json");
const { rows, stray_plus_rows: strayPlusRows } = JSON.parse(readFileSync(FIXTURE, "utf8"));

describe("marketNational reads each notation as the server does", () => {
  it("the table holds both market numbers and foreign / noise rows", () => {
    expect(rows.filter((r) => r.national === null).length).toBeGreaterThanOrEqual(5);
    expect(rows.filter((r) => r.national !== null).length).toBeGreaterThanOrEqual(15);
  });
  it.each(rows.map((r) => [JSON.stringify(r.raw), r.raw, r.national]))("%s", (_label, raw, national) => {
    expect(marketNational(raw)).toBe(national);
  });
});

describe("normalizePhone builds a wa.me number exactly where the chat says it can", () => {
  // The server half: test_chat_offers_whatsapp_exactly_when_the_page_builds_the_link.
  it.each([...rows, ...strayPlusRows].map((r) => [JSON.stringify(r.raw), r.raw, r.whatsapp]))(
    "%s",
    (_label, raw, whatsapp) => {
      expect(normalizePhone(raw) !== "").toBe(whatsapp);
    },
  );
});

describe("the helpers keep their outputs", () => {
  it.each([
    ["052-123-4567", "972521234567"],
    ["+972501234567", "972501234567"],
    [" 0501234567 ", "972501234567"],
    ["072-2345678", "972722345678"],
    ["00972501234567", "972501234567"],
    ["501234567", "972501234567"],
    ["02-6234567", ""],
    ["+0501234567", "972501234567"],
    ["05012345", ""],
    ["+44 7911 123456", ""],
    ["", ""],
    [null, ""],
  ])("normalizePhone(%j) → %j", (raw, want) => {
    expect(normalizePhone(raw)).toBe(want);
  });

  it.each([
    ["02-6234567", "+97226234567"],
    ["050-123-4567", "+972501234567"],
    ["+972 3 6234567", "+97236234567"],
    ["09-7234567", "+97297234567"],
    ["*2700", "*2700"],
    ["+44 7911 123456", "+44 7911 123456"],
    ["", ""],
  ])("toE164Phone(%j) → %j", (raw, want) => {
    expect(toE164Phone(raw)).toBe(want);
  });

  it.each([
    ["050-1234567", true],
    ["+972-77-1234567", true],
    ["‪050‑1234567‬", true],
    ["02-6234567", false],
    ["071-1234567", false],
    ["05012345", false],
    ["00972501234567", false],
    ["", false],
  ])("validateIsraeliPhone(%j) → %j", (raw, want) => {
    expect(validateIsraeliPhone(raw)).toBe(want);
  });

  it("sameIlPhone matches notations of one mobile, never a landline or a foreign number", () => {
    expect(sameIlPhone("050-123-4567", "+972501234567")).toBe(true);
    expect(sameIlPhone("050-123-4567", "050-123-4568")).toBe(false);
    expect(sameIlPhone("02-6234567", "+97226234567")).toBe(false);
    expect(sameIlPhone("+44 501234567", "0501234567")).toBe(false);
    expect(sameIlPhone("+050-123-4567", "0501234567")).toBe(true);
  });

  it("localPhone shows a market mobile at home and anything else international", () => {
    expect(localPhone("972501234567")).toBe("050-123-4567");
    expect(localMobile("+972 52 123 4567")).toBe("052-123-4567");
    expect(localPhone("97226234567")).toBe("+97226234567");
    expect(localPhone("447911123456")).toBe("+447911123456");
    expect(localPhone("0501234567")).toBe("+0501234567");
  });
});
