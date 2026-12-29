/**
 * Module:   AdminProducersCsv.test
 * Purpose:  The admin's business file: a business types its own name, so no
 *           cell may run as a formula when the file is opened (ASVS 5.0 1.2.10).
 * Touches:  a fake download (Blob, URL, <a>.click).
 * Related:  lib/admin-producers-export.js · lib/admin-billing-export.js (csvCell)
 * History:  MEH-4869 (creation, 26/12/2026).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { exportProducersToCSV } from "@/lib/admin-producers-export";
import { csvCell as customersCell } from "@/lib/order-customers";

let parts;
beforeEach(() => {
  parts = [];
  vi.stubGlobal("Blob", class { constructor(p) { parts.push(...p); } });
  vi.stubGlobal("URL", { createObjectURL: () => "blob:x", revokeObjectURL: () => {} });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const file = (businesses) => {
  exportProducersToCSV(businesses);
  return parts.join("").slice(1).split("\n");
};
const business = (extra) => ({ name: "מאפיית הגליל", city: "צפת", status: "approved", slug: "x", ...extra });

describe("exportProducersToCSV (MEH-4869)", () => {
  it.each(['=HYPERLINK("https://x.example","לחצו")', " =1+1", "@SUM(A1)", "\u200F=1", "-1", "\t=1"])(
    "a business named %j is written as text",
    (name) => {
      const [, line] = file([business({ name })]);
      expect(line.startsWith(`"'${name.replace(/"/g, '""')}",`)).toBe(true);
    },
  );

  it("every text column is guarded, not only the name", () => {
    const [, line] = file([
      business({ city: "=a", phone: "=b", instagram: "=c", website: "=d", slug: "=e", delivery_areas: [{ city: "=f" }] }),
    ]);
    expect(line).not.toMatch(/"=/);
    expect(line.match(/"'=/g)).toHaveLength(6);
  });

  it("a phone keeps its leading 0: with a dash a spreadsheet reads text, not a number", () => {
    const phone = (raw) => file([business({ phone: raw })])[1].split(",")[2];
    expect(phone("0501234567")).toBe('"050-123-4567"');
    parts = [];
    expect(phone("972501234567")).toBe('"050-123-4567"');
    parts = [];
    expect(phone(null)).toBe('""');
  });

  it("0, 1 and many businesses: a header and that many lines, ordinary names unchanged", () => {
    expect(file([])).toHaveLength(1);
    parts = [];
    const one = file([business()]);
    expect(one).toHaveLength(2);
    expect(one[1].startsWith('"מאפיית הגליל","צפת",')).toBe(true);
    parts = [];
    expect(file([business(), business(), business()])).toHaveLength(4);
  });
});

it("the customers' file has the same guard: a space or an invisible mark before = does not pass", () => {
  expect(customersCell(" =1")).toBe(`"' =1"`);
  expect(customersCell("\u200B=1")).toBe(`"'\u200B=1"`);
});
