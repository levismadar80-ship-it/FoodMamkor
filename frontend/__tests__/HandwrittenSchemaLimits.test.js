/**
 * Module:   HandwrittenSchemaLimits.test
 * Purpose:  A form schema written by hand holds the same limits as the server:
 *           the longest text, the most items, the smallest and largest number.
 *           On 01/01/2027 the phone of a pickup point stopped at 20 characters
 *           here and at 30 on the server (MEH-4821).
 * Does NOT: compare a limit the server checks in code (a validator), which
 *           backend/openapi.json does not carry; or the Hebrew of a refusal.
 * Related:  HandwrittenSchemaNullParity.test.js (what the server may send).
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import openapi from "../../backend/openapi.json";
import * as schemas from "@/lib/schemas";

const PAIRS = [["LocationInputSchema", "ProducerLocationCreate"]];
const LIMITS = ["maxLength", "minLength", "maxItems", "minItems", "maximum", "minimum"];

const limitsOf = (/** @type {any} */ field) => {
  const real = field.anyOf?.find((/** @type {any} */ f) => f.type !== "null") ?? field;
  return Object.fromEntries(LIMITS.filter((k) => k in real).map((k) => [k, real[k]]));
};

const inputSchemas = Object.keys(schemas).filter((name) => name.endsWith("InputSchema"));

describe("limits of hand-written form schemas", () => {
  it("every form schema is compared", () => {
    expect(PAIRS.map(([site]) => site).sort()).toEqual(inputSchemas.sort());
  });

  it.each(PAIRS)("%s has the limits of %s", (site, server) => {
    const ours = /** @type {any} */ (z.toJSONSchema(/** @type {any} */ (schemas)[site])).properties;
    const theirs = /** @type {any} */ (openapi).components.schemas[server].properties;
    const shared = Object.keys(ours).filter((key) => key in theirs);
    expect(shared.length).toBeGreaterThan(5);
    const pick = (/** @type {any} */ from) => Object.fromEntries(shared.map((key) => [key, limitsOf(from[key])]));
    expect(pick(ours)).toEqual(pick(theirs));
  });
});
