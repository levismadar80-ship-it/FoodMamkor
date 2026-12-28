/**
 * MEH-2572: the site counts exactly the businesses the server's filter returns.
 *
 * The rows and the answers come from the server itself
 * (tests/test_meh2572_filter_gate_contract.py writes and checks
 * fixtures/filter-gate-contract.json). Here the site's own count rules
 * run on those rows. The two rules drifted twice before (MEH-4237, MEH-2572),
 * so every count-gated switch must be compared, or be one server-made flag.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { CUISINE_STYLE_CODES, cuisineAxisKey, FILTER_AXES, SUPERVISOR_CODES, supervisorAxisKey } from "@/lib/filter-taxonomy";
import { GATED_AXIS_PREDICATES } from "@/lib/producer-filters";

const { rows, matches } = JSON.parse(
  readFileSync(resolve(__dirname, "fixtures/filter-gate-contract.json"), "utf8"),
);

// The server computes the answer into one field, so there is no second rule to
// drift: the switch only asks whether the field is set.
const SERVER_FLAGS = {
  site_orders: "takes_site_orders",
  open_saturday: "open_saturday",
  rescue_today: "rescue_today",
  group_buy: "has_open_group_buy",
  event: "has_upcoming_event",
  experience: "has_listed_experience",
};
const CUISINES = CUISINE_STYLE_CODES.map(cuisineAxisKey);
const SUPERVISORS = SUPERVISOR_CODES.map(supervisorAxisKey);

const gated = Object.keys(FILTER_AXES).filter((key) => FILTER_AXES[key].gate === "count");

/** A row that refuses to be read outside the contract's fields. */
const strict = (row) =>
  new Proxy(row, {
    get(target, field) {
      if (typeof field === "string" && !(field in target)) {
        throw new Error(`the count rule reads «${field}», which the contract does not carry`);
      }
      return target[field];
    },
  });

describe("the site counts what the server's filter returns", () => {
  it("covers every count-gated switch, once", () => {
    const covered = [...Object.keys(matches), ...Object.keys(SERVER_FLAGS), ...CUISINES, ...SUPERVISORS];
    expect(covered.sort()).toEqual([...gated].sort());
  });

  it.each(Object.keys(matches))("%s", (key) => {
    const counted = rows.filter((row) => GATED_AXIS_PREDICATES[key](strict(row))).map((row) => row.name);
    expect(counted.sort()).toEqual(matches[key]);
  });

  it.each(Object.entries(SERVER_FLAGS))("%s only asks for the server's own %s", (key, field) => {
    expect(GATED_AXIS_PREDICATES[key](strict({ [field]: true }))).toBe(true);
    expect(GATED_AXIS_PREDICATES[key](strict({ [field]: false }))).toBe(false);
  });

  it.each(CUISINE_STYLE_CODES)("cuisine %s reads the declared list", (code) => {
    const counts = GATED_AXIS_PREDICATES[cuisineAxisKey(code)];
    expect(counts(strict({ cuisine_styles: [code] }))).toBe(true);
    expect(counts(strict({ cuisine_styles: [] }))).toBe(false);
  });

  // MEH-4467: the server lists only live, checked bodies, the rows its filter reads.
  it.each(SUPERVISOR_CODES)("supervisor %s reads the bodies the server lists", (code) => {
    const counts = GATED_AXIS_PREDICATES[supervisorAxisKey(code)];
    const held = (c) => strict({ kashrut_supervision: { bodies: [{ code: c, name: c }], kosher_shown: false } });
    expect(counts(held(code))).toBe(true);
    expect(counts(held("sup-other"))).toBe(false);
    expect(counts(strict({ kashrut_supervision: null }))).toBe(false);
  });
});
