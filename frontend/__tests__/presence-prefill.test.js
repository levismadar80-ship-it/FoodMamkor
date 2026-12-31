import { describe, expect, it } from "vitest";
import { webLinkHost, linkKind, suggestFromLink, suggestFromScan } from "@/lib/presence-prefill";
import { QUESTIONS } from "@/lib/presence-check";

/** Every suggestion must be a real answer of a real question. */
function expectValidAnswers(suggestions) {
  for (const [qid, aid] of Object.entries(suggestions)) {
    const q = QUESTIONS.find((x) => x.id === qid);
    expect(q, qid).toBeDefined();
    expect(q.answers.map((a) => a.id)).toContain(aid);
  }
}

describe("linkKind", () => {
  it.each([
    ["instagram.com/some_bakery", "social"],
    ["https://www.facebook.com/profile.php?id=123", "social"],
    ["https://wolt.com/he/isr/haifa/venue/some-place", "ordering"],
    ["https://www.10bis.co.il/next/restaurants/menu/delivery/1/x", "ordering"],
    ["mypips.app/sandraperot", "ordering"],
    ["yummi.co.il/c/some-cook", "ordering"],
    ["https://nuna-rest.co.il/", "site"],
    ["www.פיתות-דוגמה.co.il", "site"],
  ])("%s is %s", (link, kind) => {
    expect(linkKind(link)).toBe(kind);
  });

  it("refuses what is not a web link", () => {
    expect(linkKind("")).toBeNull();
    expect(linkKind("hello")).toBeNull();
    expect(linkKind("javascript:alert(1)")).toBeNull();
    expect(webLinkHost("ftp://example.co.il")).toBeNull();
  });

  it("linktr.ee, wa.me and TikTok are never her own website", () => {
    expect(linkKind("https://linktr.ee/bakery")).toBe("other");
    expect(linkKind("wa.me/972541234567")).toBe("other");
    expect(linkKind("tiktok.com/@bakery")).toBe("other");
    expect(suggestFromLink("linktr.ee/bakery")).toEqual({});
  });

  it("a trailing dot or a user name in the link changes nothing", () => {
    expect(linkKind("https://instagram.com./x")).toBe("social");
    expect(webLinkHost("https://user@bakery.example.co.il")).toBeNull();
  });

  it("does not take a look-alike host for Instagram", () => {
    expect(linkKind("https://notinstagram.com/x")).toBe("site");
  });
});

describe("suggestFromLink", () => {
  it("a profile link suggests «only Instagram or Facebook»", () => {
    expect(suggestFromLink("instagram.com/a")).toEqual({ website: "social_only" });
  });
  it("a Wolt link suggests online ordering", () => {
    expect(suggestFromLink("https://wolt.com/he/isr/x")).toEqual({ ordering: "online" });
  });
  it("an own site suggests nothing before it is scanned", () => {
    expect(suggestFromLink("https://bakery.example.co.il")).toEqual({});
  });
});

describe("suggestFromScan", () => {
  it("a failed scan suggests nothing (the quiz stays as it is)", () => {
    expect(suggestFromScan({ ok: false, reason: "timeout" })).toEqual({});
    expect(suggestFromScan(null)).toEqual({});
  });

  it("a site that shows nothing else answers nothing: how it reads on a phone is hers to say", () => {
    const s = suggestFromScan({ ok: true, products: [], opening_hours: [], store: null, whatsapp_link: false });
    expect(s).toEqual({});
  });

  it("a Shopify store with priced products and hours fills three answers", () => {
    const s = suggestFromScan({
      ok: true,
      products: [{ name: "חלה", price_min: "22" }],
      opening_hours: ["Sunday 08:00-14:00"],
      store: "shopify",
      whatsapp_link: true,
    });
    expect(s).toEqual({ products: "with_prices", ordering: "online", hours: "partly" });
    expectValidAnswers(s);
  });

  it("products with no price leave the question open; a WhatsApp link suggests WhatsApp orders", () => {
    const s = suggestFromScan({ ok: true, products: [{ name: "גבינה", price_min: null }], whatsapp_link: true });
    expect(s).toEqual({ ordering: "whatsapp" });
    expectValidAnswers(s);
  });

  it("link suggestions are real answers too", () => {
    expectValidAnswers(suggestFromLink("instagram.com/a"));
    expectValidAnswers(suggestFromLink("wolt.com/x"));
  });
});
