// @ts-check
/**
 * MEH-3113, rewritten 24/12/2026: the head of a «מה קורה» page is words on the
 * page's own colour. The photo band over which it used to sit (one stock photo
 * of trees on four pages) is gone, so nothing may bring back a picture, a
 * scrim or a reserved height above the tabs.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const SRC = fs.readFileSync(path.join(__dirname, "..", "components", "HubShell.jsx"), "utf8");

function headClass() {
  const m = SRC.match(/data-testid="hub-head"\s+className="([^"]+)"/);
  if (!m) throw new Error("hub-head not found in HubShell.jsx");
  return m[1];
}

describe("HubShell head (MEH-3113)", () => {
  it("reserves no height, so it grows with 200% text and the list starts high", () => {
    expect(headClass()).not.toMatch(/(^|\s)(md:|lg:)?(min-)?h-/);
  });
});
