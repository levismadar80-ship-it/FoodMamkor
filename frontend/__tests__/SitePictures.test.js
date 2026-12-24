/**
 * Every picture of a screen in the guides and on /join/orders is taken by
 * e2e/marketing/site-pictures.mjs, so none of them is left behind when the
 * screens change (Sapir 24/12/2026, MEH-4407).
 *
 * DISCRIMINATION: add a picture to DASHBOARD_PLACES with no row in
 * _site-pictures-list.mjs, or save a file at another size, and this fails.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { SITE_PICTURES } from "../e2e/marketing/_site-pictures-list.mjs";
import { DASHBOARD_PLACES } from "../lib/guide-dashboard-links";

const ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const rows = new Map(SITE_PICTURES.map((row) => [row.file, row]));

// The page keeps its list private, and what it draws is checked in
// OrdersGuidePage.test.jsx, so only the declarations are read from its text.
const ordersPage = fs.readFileSync(path.join(ROOT, "app/[locale]/join/orders/page.js"), "utf8");
const shown = [
  ...Object.values(DASHBOARD_PLACES).filter((p) => p.image).map((p) => ({ src: p.image, width: p.width, height: p.height })),
  ...[...ordersPage.matchAll(/src: "([^"]+)", width: (\d+), height: (\d+)/g)].map(([, src, width, height]) => ({ src, width: Number(width), height: Number(height) })),
];

describe("pictures of our own screens", () => {
  it("finds the pictures of both places", () => {
    expect(shown.filter((p) => p.src.startsWith("/images/guides/")).length).toBeGreaterThan(5);
    expect(shown.filter((p) => p.src.startsWith("/join/orders/")).length).toBeGreaterThan(5);
  });

  it.each(shown.map((p) => [p.src, p]))("%s is taken by the script, at the size the page declares", async (src, picture) => {
    const row = rows.get(src.slice(1));
    expect(row, `${src} has no row in _site-pictures-list.mjs`).toBeDefined();
    const file = await sharp(path.join(PUBLIC, src)).metadata();
    expect({ width: file.width, height: file.height }).toEqual({ width: picture.width, height: picture.height });
    expect({ width: row.width, height: row.height }).toEqual({ width: picture.width, height: picture.height });
  });

  it("no row takes a picture no page shows", () => {
    const used = new Set(shown.map((p) => p.src.slice(1)));
    expect([...rows.keys()].filter((file) => !used.has(file))).toEqual([]);
  });
});
