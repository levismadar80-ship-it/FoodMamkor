// MEH-3076 (Sapir 21/11) — one list of categories, complete everywhere.
//
// lib/category-taxonomy.js is the frontend's one category list, generated from
// the backend's (MEH-3531; tests/test_category_slug.py holds that source equal
// to the seeded and the admin-created rows). This guard fails when a category
// is missing a glyph, a /map group, or a name in either language, or when a
// registry carries a slug the list does not know. The seeded Hebrew names are
// read from category_slug.py as text: nothing in JS runs it.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { CATEGORY_TAXONOMY, slugsInGroup, taxonomyEntry } from "@/lib/category-taxonomy";
import { CATEGORY_GLYPHS, resolveCategoryGlyph } from "@/lib/category-registry";
import { CATEGORY_CHIPS } from "@/lib/map-chips";
import en from "@/messages/en.json";
import he from "@/messages/he.json";

const ROOT = path.resolve(__dirname, "../..");
const SLUG_PY = fs.readFileSync(path.join(ROOT, "backend/app/services/category_slug.py"), "utf8");
const start = SLUG_PY.indexOf("NAME_TO_SLUG = {");
const block = SLUG_PY.slice(start, SLUG_PY.indexOf("}", start));
const BACKEND = [...block.matchAll(/"([^"]+)":\s*"([a-z_]+)"/g)].map((m) => ({ name: m[1], slug: m[2] }));

const slugs = CATEGORY_TAXONOMY.map((c) => c.slug);
const groupKeys = CATEGORY_CHIPS.filter((c) => c.slugs).map((c) => c.key);

describe("category taxonomy = the backend's categories (MEH-3076)", () => {
  it("control: the backend file was parsed", () => {
    expect(BACKEND.length).toBe(block.split("\n").filter((l) => /^\s+"/.test(l)).length);
    expect(BACKEND.length).toBe(18);
  });

  it("every seeded category is in the list, and its Hebrew name in messages is the backend's", () => {
    // MEH-4467: the list holds no Hebrew name; messages category_names.<slug>
    // is the one frontend copy of it, pinned here to NAME_TO_SLUG.
    for (const b of BACKEND) {
      expect(CATEGORY_TAXONOMY.find((c) => c.slug === b.slug), b.slug).toBeTruthy();
      expect(he.category_names[b.slug], b.slug).toBe(b.name);
    }
  });

  it("every slug is English and appears once", () => {
    for (const slug of slugs) expect(slug, "English slug").toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});

describe("every category is complete in every registry (MEH-3076)", () => {
  it.each(slugs)("%s has a glyph, a /map group and a name in he + en", (slug) => {
    const entry = taxonomyEntry(slug);
    expect(resolveCategoryGlyph({ slug }).isFallback, "glyph").toBe(false);
    expect(groupKeys, "group").toContain(entry.group);
    expect(slugsInGroup(entry.group)).toContain(slug);
    expect(he.category_names[slug], "he name").toBeTruthy();
    expect(en.category_names[slug], "en name").toBeTruthy();
    expect(en.category_names[slug], "en name is English").not.toMatch(/[֐-׿]/);
  });

  it("no registry carries a slug the list does not know", () => {
    expect(Object.keys(CATEGORY_GLYPHS).sort()).toEqual([...slugs].sort());
    expect(Object.keys(he.category_names).sort()).toEqual([...slugs].sort());
    expect(Object.keys(en.category_names).sort()).toEqual([...slugs].sort());
  });

  it("every /map group holds at least one category", () => {
    for (const g of groupKeys) expect(slugsInGroup(g).length, g).toBeGreaterThan(0);
  });

  it("a row is found by its slug only, whatever its name (MEH-4467)", () => {
    expect(taxonomyEntry({ name: "שם חדש", slug: "honey" })?.slug).toBe("honey");
    expect(taxonomyEntry("honey")?.slug).toBe("honey");
    // The Hebrew-name fallback is gone: a name alone finds nothing.
    expect(taxonomyEntry({ name: "דבש" })).toBeUndefined();
    expect(taxonomyEntry("דבש")).toBeUndefined();
    expect(taxonomyEntry({ name: "לא קיימת", slug: "nope" })).toBeUndefined();
  });
});
