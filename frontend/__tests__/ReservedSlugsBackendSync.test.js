// A business must never get an address a site page uses. The backend refuses
// the names in backend/app/data/site_route_names.json, generated from
// lib/static-routes.json by scripts/site_route_names.py. tests/ (pytest) checks
// the copy is fresh, but pytest does not run on a frontend-only PR, which is
// exactly the PR that adds a page — so the same check runs here too
// (03/12/2026, refs MEH-2109; /order and /draft-preview had been missed).
// Reads files as data: they are registries, nothing here executes them.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import staticRoutes from "../lib/static-routes.json";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_NAMES = path.join(HERE, "..", "..", "backend", "app", "data", "site_route_names.json");
const SLUG_SHAPED = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

describe("reserved slugs — backend copy of the site's page names", () => {
  it("every page name a business could take is refused by the backend", () => {
    const backend = new Set(JSON.parse(readFileSync(BACKEND_NAMES, "utf8")).names);
    const pages = staticRoutes.routes
      .map((r) => r.replace(/^\/+/, "").split("/")[0])
      .filter((s) => SLUG_SHAPED.test(s));
    expect(pages.length).toBeGreaterThan(30);
    const missing = pages.filter((s) => !backend.has(s));
    // On failure run: python scripts/site_route_names.py
    expect(missing).toEqual([]);
  });
});
