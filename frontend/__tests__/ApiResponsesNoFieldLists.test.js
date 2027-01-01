/**
 * MEH-1748 — one mechanism for response schemas.
 *
 * lib/api-responses.js (and its parts, api-responses-*.js) takes every schema from lib/generated/api.zod.js. A
 * hand-written field list there is how fields were stripped seven times
 * (MEH-826 … MEH-1719), so this file fails if one comes back, if the old
 * hand-written lib/api-schemas.js comes back, or if anything imports it. It
 * also holds the screen-level checks the module adds on top of the generated
 * schemas, because those are the only lines in it that are not generated.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as Shared from "@/lib/api-responses";
import * as Admin from "@/lib/api-responses-admin";
import * as Business from "@/lib/api-responses-business";
import * as Saved from "@/lib/api-responses-saved";
import { contractRow, uuidFor } from "./helpers/contract-row";

const ROOT = path.resolve(__dirname, "..");
const R = { ...Shared, ...Admin, ...Business, ...Saved };
const PARTS = fs.readdirSync(path.join(ROOT, "lib")).filter((f) => /^api-responses.*\.js$/.test(f)).sort();
const codeOf = (file) =>
  fs.readFileSync(path.join(ROOT, "lib", file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

it("the response schemas live in these files", () => {
  expect(PARTS).toEqual([
    "api-responses-admin.js",
    "api-responses-approvals.js",
    "api-responses-business.js",
    "api-responses-saved.js",
    "api-responses.js",
  ]);
});

describe.each(PARTS)("lib/%s declares no response field", (file) => {
  const CODE = codeOf(file);

  it("builds no object schema of its own", () => {
    expect(CODE).not.toMatch(/\bzod\.(object|looseObject|strictObject)\(/);
    expect(CODE).not.toMatch(/\bz\.object\(/);
  });

  // The shared file must not import a part: every page would get it back.
  it("imports zod/mini and the generated schemas only, and a part also the shared file", () => {
    const allowed = ["@/lib/generated/api.zod", "zod/mini", ...(file === "api-responses.js" ? [] : ["@/lib/api-responses"])];
    const imports = [...CODE.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
    expect(imports).toContain("@/lib/generated/api.zod");
    expect(imports.filter((spec) => !allowed.includes(spec))).toEqual([]);
  });

  // Discrimination: the regex above must catch the shape it bans.
  it("self-test: the ban matches a hand-written object", () => {
    expect('export const X = zod.object({ id: zod.string() });').toMatch(
      /\bzod\.(object|looseObject|strictObject)\(/,
    );
  });
});

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : walk(p);
    return /\.(js|jsx|ts|tsx|mjs)$/.test(e.name) ? [p] : [];
  });

// MEH-4467 (29/12/2026): /producers downloaded the schema of the admin's «new
// business» answer, because one file held everybody's.
describe("the admin's schemas stay with the admin", () => {
  it("only the admin's own files import them", () => {
    const importers = ["app", "components", "lib", "hooks"]
      .flatMap((d) => walk(path.join(ROOT, d)))
      .filter((f) => fs.readFileSync(f, "utf8").includes('"@/lib/api-responses-admin"'))
      .map((f) => path.relative(ROOT, f).split(path.sep).join("/"));
    expect(importers.length).toBeGreaterThan(10);
    expect(importers.filter((f) => !/^(app\/\[locale\]|components)\/admin\//.test(f))).toEqual([]);
  });

  it("the shared file builds nothing from an admin answer", () => {
    const generated = [...codeOf("api-responses.js").matchAll(/\b(\w*Admin\w*Response(?:Item)?)\b/g)].map((m) => m[1]);
    expect(generated).toEqual([]);
  });
});

describe("the hand-written module is gone", () => {
  const SCAN = ["app", "components", "lib", "e2e", "__tests__"];
  const files = SCAN.flatMap((d) => walk(path.join(ROOT, d)));

  it("scans real files (control)", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.some((f) => f.endsWith(path.join("lib", "api-responses.js")))).toBe(true);
  });

  it("lib/api-schemas.js does not exist", () => {
    expect(fs.existsSync(path.join(ROOT, "lib/api-schemas.js"))).toBe(false);
  });

  it("nothing imports it", () => {
    const importers = files.filter((f) =>
      /from\s+["'][^"']*\/api-schemas(\.js)?["']/.test(fs.readFileSync(f, "utf8")),
    );
    expect(importers).toEqual([]);
  });
});

describe("screen-level checks on top of the generated schemas", () => {
  const HOUR_LATER = "2026-12-01T10:00:00+00:00";

  it.each([
    ["ReviewInviteLinkSchema", { url: "https://mehamakor.co.il/p/x?rt=1" }, { url: "not a url" }],
    ["ProducerClaimLinkSchema", { url: "https://x.co/claim", expires_at: HOUR_LATER }, { url: "", expires_at: HOUR_LATER }],
    [
      "OwnerInviteCreatedSchema",
      { invite_url: "https://x.co/i", name: "מ", sent_at: HOUR_LATER, expires_at: HOUR_LATER },
      { invite_url: "x", name: "מ", sent_at: HOUR_LATER, expires_at: HOUR_LATER },
    ],
  ])("%s accepts a URL and rejects a non-URL", (name, good, bad) => {
    expect(R[name].safeParse(good).success).toBe(true);
    expect(R[name].safeParse(bad).success).toBe(false);
  });

  it("ProducerClaimPreviewSchema rejects an empty name", () => {
    expect(R.ProducerClaimPreviewSchema.safeParse({ name: "שיקוי" }).success).toBe(true);
    expect(R.ProducerClaimPreviewSchema.safeParse({ name: "  " }).success).toBe(false);
  });

  it("OwnerInvitePublicSchema rejects an empty business name", () => {
    const body = { producer_name: "שיקוי", requires_farmer_declaration: false, will_publish: true };
    expect(R.OwnerInvitePublicSchema.safeParse(body).success).toBe(true);
    expect(R.OwnerInvitePublicSchema.safeParse({ ...body, producer_name: "" }).success).toBe(false);
  });

  it("ProducerAdminCreatedSchema needs the id only", () => {
    const id = "3f1c2a4e-8b7d-4c6a-9e2f-1a2b3c4d5e6f";
    expect(R.ProducerAdminCreatedSchema.parse({ id, name: 1 })).toEqual({ id });
    expect(R.ProducerAdminCreatedSchema.safeParse({}).success).toBe(false);
  });

  it("DraftProductSchema keeps the five fields the panel prints and needs a name", () => {
    const id = "3f1c2a4e-8b7d-4c6a-9e2f-1a2b3c4d5e6f";
    const out = R.DraftProductSchema.parse({ id, name: "לבנה", price_min: "12.00", price_unit: "יח׳", extra: 1 });
    expect(Object.keys(out).sort()).toEqual(["id", "name", "price_min", "price_unit"].sort());
    expect(R.DraftProductSchema.safeParse({ id, name: "" }).success).toBe(false);
  });

  it("the group-buy status must be one of the four", () => {
    expect(R.GroupBuyStatusResultSchema.safeParse({ detail: "ok", status: "funded" }).success).toBe(true);
    expect(R.GroupBuyStatusResultSchema.safeParse({ detail: "ok", status: "won" }).success).toBe(false);
  });

  it("ReviewsPageSchema rejects stars outside 1–5", () => {
    const REVIEW = R.ReviewsPageSchema._zod.def.shape.reviews._zod.def.element;
    const page = (stars) => ({
      reviews: [contractRow(REVIEW, { id: uuidFor("r1"), producer_id: uuidFor("p1"), stars })],
      total: 1,
      page: 1,
      pages: 1,
    });
    expect(R.ReviewsPageSchema.safeParse(page(5)).success).toBe(true);
    expect(R.ReviewsPageSchema.safeParse(page(1)).success).toBe(true);
    expect(R.ReviewsPageSchema.safeParse(page(0)).success).toBe(false);
    expect(R.ReviewsPageSchema.safeParse(page(6)).success).toBe(false);
  });

  it("OwnerGroupBuySchema rejects a status outside the four", () => {
    const row = (status) =>
      contractRow(R.OwnerGroupBuySchema, { id: uuidFor("g"), producer_id: uuidFor("p"), status });
    for (const ok of ["open", "funded", "cancelled", "fulfilled"]) {
      expect(R.OwnerGroupBuySchema.safeParse(row(ok)).success, ok).toBe(true);
    }
    expect(R.OwnerGroupBuySchema.safeParse(row("deleted")).success).toBe(false);
  });

  it("SavedItemsResponseSchema keeps a bad row for the page to drop", () => {
    const body = { recipes: [{ nonsense: 1 }], events: [], experiences: [] };
    expect(R.SavedItemsResponseSchema.safeParse(body).success).toBe(true);
    expect(R.SavedRecipeSchema.safeParse(body.recipes[0]).success).toBe(false);
    expect(R.SavedItemsResponseSchema.safeParse({ recipes: [] }).success).toBe(false);
  });

  it("the invite emails accept any string the backend stored, or none", () => {
    const pub = { producer_name: "שיקוי", requires_farmer_declaration: false, will_publish: true };
    for (const email of ["נועה@דוגמה.ישראל", "x+y@b.co.il", null, undefined]) {
      expect(R.OwnerInvitePublicSchema.safeParse({ ...pub, email }).success, String(email)).toBe(true);
    }
    expect(R.OwnerInvitePublicSchema.safeParse({ ...pub, email: 7 }).success).toBe(false);
    const created = { invite_url: "https://x.co/i", name: "מ", sent_at: HOUR_LATER, expires_at: HOUR_LATER };
    expect(R.OwnerInviteCreatedSchema.safeParse({ ...created, email: "נועה@דוגמה.ישראל" }).success).toBe(true);
  });

  // The backend serialises naive DB columns with no offset (measured on
  // production GET /producers/{id}, 20/11); orval.config.js allows both.
  it("generated datetimes accept a value with and without a timezone", () => {
    const body = { url: "https://x.co/claim" };
    expect(R.ProducerClaimLinkSchema.safeParse({ ...body, expires_at: "2026-11-11T13:49:10.726940" }).success).toBe(true);
    expect(R.ProducerClaimLinkSchema.safeParse({ ...body, expires_at: "2026-11-11T13:49:10Z" }).success).toBe(true);
    expect(R.ProducerClaimLinkSchema.safeParse({ ...body, expires_at: "next week" }).success).toBe(false);
  });
});

describe("the review share card never prints the reviewer", () => {
  it("ReviewCardCanvas reads no user_name", () => {
    const src = fs.readFileSync(path.join(ROOT, "components/ReviewCardCanvas.jsx"), "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/user_name/);
    // the rows it keeps are cut to the three fields it draws (MEH-1748)
    expect(code).toMatch(/\.map\(\(\{ id, stars, body \}\) => \(\{ id, stars, body \}\)\)/);
    // control: the file is the card, and it does parse the reviews page
    expect(code).toMatch(/ReviewsPageSchema\.safeParse/);
  });
});
