// MEH-4015: a valid mobile pasted from WhatsApp / contacts (hidden direction
// marks), or typed with parens, dots or a bare 972, passes the client check —
// at producer signup and in the order sheet. The server
// (backend/app/utils/phone.py::canonical_il_msisdn) already strips every
// non-digit; the client used to strip only dashes and spaces.
import { describe, it, expect } from "vitest";
import { validateIsraeliPhone } from "@/lib/validators";

const LRE = "\u202A"; // what an iPhone copy of a WhatsApp number carries
const PDF = "\u202C";

describe("validateIsraeliPhone — pasted and loosely typed mobiles (MEH-4015)", () => {
  it.each([
    ["WhatsApp/contacts paste with direction marks", `${LRE}+972 50-123-4567${PDF}`],
    ["left-to-right mark around a local number", "\u200E050-123-4567\u200E"],
    ["parentheses", "(050) 1234567"],
    ["972 without a plus", "972501234567"],
    ["dots", "050.123.4567"],
    ["non-breaking spaces", "050 123 4567"],
    ["a trunk zero after 972 (MEH-4465: as the server)", "+972 (0)50 1234567"],
    ["a stray plus before a local number (MEH-4465: as before)", "+050-123-4567"],
  ])("accepts %s", (_label, input) => {
    expect(validateIsraeliPhone(input)).toBe(true);
  });

  it.each([
    ["the plain local form", "0501234567"],
    ["the dashed local form", "050-1234567"],
    ["the +972 form", "+972501234567"],
    ["a 07X mobile", "0721234567"],
  ])("still accepts %s", (_label, input) => {
    expect(validateIsraeliPhone(input)).toBe(true);
  });

  it.each([
    ["a landline", "04-6981234"],
    ["a 06X prefix", "0601234567"],
    ["a foreign number", "+14155550123"],
    ["one digit short", "050123456"],
    ["one digit long", "05012345678"],
    // MEH-4465: «+972 (0)50 1234567» moved to the accepted list — the server
    // takes it (schemas.py _phone_validator `^(972)?0?…`). 00972 it does not.
    ["the 00 international prefix", "00972501234567"],
    ["the 00 prefix split by a space", "0 0972501234567"],
    ["letters only", "abc"],
    ["empty", ""],
  ])("rejects %s", (_label, input) => {
    expect(validateIsraeliPhone(input)).toBe(false);
  });
});
