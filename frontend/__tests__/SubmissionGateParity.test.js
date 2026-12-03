/**
 * MEH-2100 / MEH-2460 — the client submit gate speaks the SAME code strings as
 * the server.
 *
 * The codes come back from the server in `detail.params.missing`, and the
 * banner keys its rows off them. The lists and their order are the server's
 * (backend/app/services/submission_gate.py), read from the generated
 * lib/server-constants.json, which tests/test_shared_constants.py keeps fresh
 * (03/12/2026; this file used to parse the Python source). What can still
 * drift is the NAMED constants the client's rules return: a rule that returns
 * a code the server does not know would leave the banner row unmatched.
 */
import { describe, it, expect } from "vitest";
import * as gate from "@/lib/submission-gate";
import SHARED from "@/lib/server-constants.json";

const named = Object.entries(gate)
  .filter(([name, value]) => /^(ORGANIZER_)?MISSING_/.test(name) && typeof value === "string")
  .map(([, value]) => value);

describe("submit-gate codes — client names equal the server lists", () => {
  it("control: the module exports named codes", () => {
    expect(named.length).toBeGreaterThanOrEqual(8);
  });

  it("the client lists are the server's, in order", () => {
    expect(gate.SUBMISSION_REQUIREMENTS).toEqual(SHARED.submission_requirements);
    expect(gate.ORGANIZER_SUBMISSION_REQUIREMENTS).toEqual(SHARED.organizer_submission_requirements);
  });

  it("every named code is on a server list, and every listed code has a name", () => {
    const listed = new Set([...SHARED.submission_requirements, ...SHARED.organizer_submission_requirements]);
    expect(named.filter((c) => !listed.has(c))).toEqual([]);
    expect([...listed].filter((c) => !named.includes(c))).toEqual([]);
  });
});
