/**
 * MEH-2474 (audit MEH-2470 findings 11–12) — what the owner wrote and linked
 * reaches Google: the card tagline joins the meta description, Instagram and
 * Facebook join `sameAs`, and the founding year becomes `foundingDate`.
 */
import { describe, it, expect } from "vitest";
import { buildDescription, buildJsonLd, clampDescription } from "@/lib/seo";

const base = { id: 1, slug: "farm", name: "משק הגליל", city: "קצרין", categories: [] };
const business = (p) => buildJsonLd(p)["@graph"].find((e) => e["@type"] === "FoodEstablishment");

describe("buildDescription — the tagline", () => {
  it("tagline + description → «tagline — description», capped at 160", () => {
    const d = buildDescription({ ...base, short_description: "גבינות עיזים מהגולן", description: "x".repeat(300) });
    expect(d.startsWith("גבינות עיזים מהגולן — ")).toBe(true);
    expect(d.length).toBeLessThanOrEqual(160);
    expect(d.endsWith("...")).toBe(true);
  });

  it("tagline only → the tagline", () => {
    expect(buildDescription({ ...base, short_description: "גבינות עיזים מהגולן" })).toBe("גבינות עיזים מהגולן");
  });

  it("description only → unchanged behaviour", () => {
    expect(buildDescription({ ...base, description: "תיאור קצר" })).toBe("תיאור קצר");
  });

  it("blank tagline is ignored", () => {
    expect(buildDescription({ ...base, short_description: "  ", description: "תיאור" })).toBe("תיאור");
  });
});

describe("buildJsonLd — sameAs and foundingDate", () => {
  it("website + instagram handle + facebook → three absolute profile URLs", () => {
    const b = business({
      ...base,
      website: "farm.co.il",
      instagram: "@farm_galil",
      facebook: "https://facebook.com/farmgalil",
    });
    expect(b.sameAs).toEqual([
      "https://farm.co.il",
      "https://instagram.com/farm_galil",
      "https://facebook.com/farmgalil",
    ]);
  });

  it("the same URL as website and Facebook appears once", () => {
    const b = business({ ...base, website: "https://facebook.com/farm", facebook: "https://facebook.com/farm" });
    expect(b.sameAs).toEqual(["https://facebook.com/farm"]);
  });

  it("a TikTok page joins sameAs", () => {
    const tiktok = "https://www.tiktok.com/@farm_galil";
    expect(business({ ...base, tiktok }).sameAs).toEqual([tiktok]);
  });

  it("instagram only → sameAs carries just it", () => {
    expect(business({ ...base, instagram: "farm_galil" }).sameAs).toEqual(["https://instagram.com/farm_galil"]);
  });

  it("a facebook value that is not an http(s) URL is left out", () => {
    expect(business({ ...base, facebook: "javascript:alert(1)" }).sameAs).toBeUndefined();
  });

  it("a website that is the business's own Mehamakor page is not a sameAs (MEH-4147)", () => {
    expect(business({ ...base, website: "https://mehamakor.co.il/he/ariel-power" }).sameAs).toBeUndefined();
  });

  it("no links → no sameAs key", () => {
    expect(business(base).sameAs).toBeUndefined();
  });

  it("established_year → foundingDate; a non-year is ignored", () => {
    expect(business({ ...base, established_year: 1998 }).foundingDate).toBe("1998");
    expect(business({ ...base, established_year: 98 }).foundingDate).toBeUndefined();
    expect(business(base).foundingDate).toBeUndefined();
  });
});

// MEH-4459: Bing's site scan (08/12) — owner text reached the meta description
// with its line breaks, bullets and emoji, and was cut inside a word.
describe("clampDescription / buildDescription — one clean line", () => {
  it("a bullet list with line breaks and an emoji becomes one comma line", () => {
    const d = buildDescription({
      ...base,
      short_description: "קינוחים בעבודת יד:\n•מגולגלות\n•כדורי שוקולד \n•ועוד מגוון רחב של קינוחים❤️",
    });
    expect(d).toBe("קינוחים בעבודת יד: מגולגלות, כדורי שוקולד, ועוד מגוון רחב של קינוחים");
  });

  it("a long text is cut after a whole word, never inside one", () => {
    const words = Array.from({ length: 60 }, (_, i) => `מילה${i}`).join(" ");
    const d = clampDescription(words);
    expect(d.length).toBeLessThanOrEqual(160);
    expect(d.endsWith("...")).toBe(true);
    const lastWord = d.slice(0, -3).split(" ").pop();
    expect(words.split(" ")).toContain(lastWord);
  });

  it("a business with no text of its own gets its product names, signature first", () => {
    const d = buildDescription({
      ...base,
      categories: [{ slug: "honey", name: "דבש" }],
      top_product_id: 2,
      products: [{ id: 1, name: "דבש אבוקדו" }, { id: 2, name: "דבש פרחי בר" }, { id: 3, name: "דבש אבוקדו" }],
    });
    expect(d.endsWith(": דבש פרחי בר, דבש אבוקדו")).toBe(true);
  });

  it("no text and no products keeps the generated sentence alone", () => {
    expect(buildDescription({ ...base })).not.toContain(":");
  });
});
