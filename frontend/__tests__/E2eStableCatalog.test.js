import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { stableCatalog, SPEC_ONLY_SLUGS } from "../e2e/flows/_stable-catalog";

// MEH-3845 + MEH-4084 — the "any business" picks of the E2E suite skip the
// businesses other runs create and delete, and the PR backend's order-taking
// business (its page leads with «להזמנה», not the contact button).

const SEED = path.resolve(__dirname, "../../backend/scripts/seed_order_journey_demo.py");

describe("stableCatalog", () => {
  it("drops the order-journey business by slug and keeps the rest", () => {
    const list = [
      { slug: "ruach-hasadeh", name: "רוח השדה" },
      { slug: "order-journey-demo", name: "מאפיית הזמנות דמו" },
      { slug: "golden-products", name: "גולדן" },
    ];
    expect(stableCatalog(list).map((p) => p.slug)).toEqual(["ruach-hasadeh", "golden-products"]);
  });

  it("still drops other runs' temporary businesses by name", () => {
    const list = [{ slug: "a", name: "בדיקת E2E-MEH216-1700000000000" }, { slug: "b", name: "עסק" }];
    expect(stableCatalog(list).map((p) => p.slug)).toEqual(["b"]);
  });

  it("names the slug the seed writes (read as text: nothing runs the seed here)", () => {
    const slug = /^ORDER_SLUG = "([^"]+)"/m.exec(fs.readFileSync(SEED, "utf8"))?.[1];
    expect(slug).toBeTruthy();
    expect(SPEC_ONLY_SLUGS).toContain(slug);
  });
});
