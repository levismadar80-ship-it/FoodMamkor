/**
 * MEH-4049 — the «הוסף למהמקור» extension's page readers
 * (extensions/add-to-mehamakor/reader.js) and the admin side that decodes
 * them (lib/extension-import.js), end to end: page → payload → #fragment →
 * form values.
 *
 * The fixtures are hand-built in the shape of the live pages (Instagram's
 * <header> + og:title; Maps' data-item-id buttons), not saved copies: the
 * sandbox cannot load instagram.com. When a reader goes empty on the live
 * site, save the page's header HTML here as a fixture and fix the reader.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readImportHash, toFormPrefill } from "@/lib/extension-import";

/** @type {any} */
let R;
beforeAll(async () => {
  await import("../../extensions/add-to-mehamakor/reader.js");
  R = globalThis.MehamakorReader;
});

const page = (html, head = "") => new DOMParser().parseFromString(`<html><head>${head}</head><body>${html}</body></html>`, "text/html");

const IG_HEAD = '<meta property="og:title" content="דבש הרמה (@dvash_harama) • Instagram photos and videos">';
const IG_BODY = `
<main>
  <header>
    <h2>dvash_harama</h2>
    <div>120 posts</div><div>3,400 followers</div><div>210 following</div>
    <span dir="auto">דבש הרמה</span>
    <div>דבוראים משפחתיים ברמת הגולן 🐝</div>
    <div>הזמנות בוואטסאפ 052-123-4567</div>
    <a href="https://l.instagram.com/?u=https%3A%2F%2Fdvash.co.il%2F&e=x">dvash.co.il</a>
    <a href="https://l.instagram.com/?u=https%3A%2F%2Fchat.whatsapp.com%2FAbCdEf">קבוצה</a>
    <a href="https://www.facebook.com/dvashharama">Facebook</a>
    <div>Follow</div><div>Message</div>
  </header>
  <article>
    <a href="/p/AAA111/"><img src="x"></a>
    <a href="/p/BBB222/"><img src="x"></a>
    <a href="/reel/CCC333/"><img src="x"></a>
    <a href="/p/AAA111/"><img src="x"></a>
  </article>
</main>`;

const MAPS_BODY = `
<div role="main">
  <h1>מאפיית השדה</h1>
  <button jsaction="pane.rating.category">Bakery</button>
  <button data-item-id="address" aria-label="כתובת: הרצל 5, רחובות, 7610001, ישראל">הרצל 5</button>
  <button data-item-id="phone:tel:+972-8-945-1234" aria-label="טלפון: 08-945-1234"></button>
  <a data-item-id="authority" href="https://maafiyat-hasade.co.il/"></a>
  <table>
    <tr><td>ראשון</td><td>07:00–14:00</td></tr>
    <tr><td>שני</td><td>07:00–14:00</td></tr>
    <tr><td>שלישי</td><td>07:00–14:00</td></tr>
  </table>
</div>`;

const IG_URL = "https://www.instagram.com/dvash_harama/";
const MAPS_URL = "https://www.google.com/maps/place/x/@31.8,34.8,17z/data=!3m1";

describe("which pages get the button", () => {
  it("an Instagram profile and a Maps place, not a post, the feed or a Maps search", () => {
    expect(R.pageKind(IG_URL)).toBe("instagram");
    expect(R.pageKind("https://www.instagram.com/p/AAA111/")).toBe("");
    expect(R.pageKind("https://www.instagram.com/")).toBe("");
    expect(R.pageKind(MAPS_URL)).toBe("google_maps");
    expect(R.pageKind("https://www.google.com/maps/search/bakery")).toBe("");
    expect(R.pageKind("https://example.com/maps/place/x")).toBe("");
  });
});

describe("Instagram profile reader", () => {
  it("reads name, bio, phone, links and the latest posts — once each", () => {
    const p = R.readInstagram(page(IG_BODY, IG_HEAD), IG_URL);
    expect(p.name).toBe("דבש הרמה");
    expect(p.instagram).toBe("dvash_harama");
    expect(p.phone).toBe("0521234567");
    expect(p.website).toBe("https://dvash.co.il/");
    expect(p.whatsapp_group).toBe("https://chat.whatsapp.com/AbCdEf");
    expect(p.facebook).toBe("https://www.facebook.com/dvashharama");
    expect(p.description).toContain("דבוראים משפחתיים ברמת הגולן");
    expect(p.description).not.toMatch(/followers|Follow|Message|dvash_harama/);
    expect(p.photos).toEqual([
      "https://www.instagram.com/p/AAA111/",
      "https://www.instagram.com/p/BBB222/",
      "https://www.instagram.com/reel/CCC333/",
    ]);
    expect(p.category_slugs).toContain("honey");
  });

  it("a profile with no phone, links or posts leaves those empty instead of guessing", () => {
    const p = R.readInstagram(page("<main><header><div>רק טקסט</div></header></main>"), IG_URL);
    expect(p).toMatchObject({ phone: "", website: "", facebook: "", whatsapp_group: "", city: "", photos: [] });
  });
});

describe("Google Maps place reader", () => {
  it("reads name, address → settlement, phone, website, hours and category", () => {
    const p = R.readGoogleMaps(page(MAPS_BODY), MAPS_URL);
    expect(p.name).toBe("מאפיית השדה");
    expect(p.address).toBe("הרצל 5, רחובות, 7610001, ישראל");
    expect(p.city).toBe("רחובות");
    expect(p.phone).toBe("089451234");
    expect(p.website).toBe("https://maafiyat-hasade.co.il/");
    expect(p.opening_hours.split("\n")).toHaveLength(3);
    expect(p.external_category).toBe("Bakery");
    expect(p.category_slugs).toContain("bread");
    expect(p.source_url).toBe("https://www.google.com/maps/place/x/@31.8,34.8,17z/data=!3m1");
  });

  it("a settlement with no street is its own city", () => {
    expect(R.cityFromAddress("מושב נטף")).toBe("מושב נטף");
    expect(R.cityFromAddress("")).toBe("");
  });
});

describe("phone normaliser", () => {
  it.each([
    ["052-123-4567", "0521234567"],
    ["+972 52 123 4567", "0521234567"],
    ["04-6543210", "046543210"],
    ["073 2345678", "0732345678"],
    ["שעות 9-17", ""],
  ])("%s → %s", (raw, want) => {
    expect(R.normalizePhone(raw)).toBe(want);
  });
});

describe("payload → #fragment → form values", () => {
  const notes = { header: "H", source: "S", address: "A", externalCategory: "C", hours: "O", photos: "P" };
  const categories = [{ id: 20, slug: "honey" }, { id: 4, slug: "bread" }];

  it("round-trips Hebrew text and maps category slugs to ids", () => {
    const payload = R.readInstagram(page(IG_BODY, IG_HEAD), IG_URL);
    const url = R.draftUrl("staging", payload);
    expect(url.startsWith("https://staging.mehamakor.co.il/he/admin/producers/new#import=")).toBe(true);
    const imp = readImportHash(url.slice(url.indexOf("#")));
    expect(imp?.name).toBe("דבש הרמה");
    const values = toFormPrefill(/** @type {any} */ (imp), { categories, notes });
    expect(values).toMatchObject({ name: "דבש הרמה", phone: "0521234567", instagram: "dvash_harama", category_ids: [20] });
    expect(values.admin_notes.split("\n")).toEqual([
      "H",
      "S: https://www.instagram.com/dvash_harama/",
      "P:",
      "https://www.instagram.com/p/AAA111/",
      "https://www.instagram.com/p/BBB222/",
      "https://www.instagram.com/reel/CCC333/",
    ]);
    expect(values).not.toHaveProperty("city");
  });

  it("Maps hours go to the note, not the hours field (its format differs)", () => {
    const imp = readImportHash("#" + R.draftUrl("production", R.readGoogleMaps(page(MAPS_BODY), MAPS_URL)).split("#")[1]);
    const values = toFormPrefill(/** @type {any} */ (imp), { categories, notes });
    expect(values).not.toHaveProperty("opening_hours");
    expect(values.admin_notes).toContain("O:\nראשון: 07:00–14:00");
    expect(values).toMatchObject({ city: "רחובות", phone: "089451234", category_ids: [4] });
  });

  it("production is the default target", () => {
    expect(R.draftUrl("nonsense", { v: 1 }).startsWith("https://mehamakor.co.il/")).toBe(true);
  });
});

describe("readImportHash — the fragment is untrusted", () => {
  const enc = (obj) => "#import=" + R.encodePayload(obj);
  const base = { v: 1, source: "instagram", name: "שם" };

  it("ignores anything that is not our fragment", () => {
    expect(readImportHash("")).toBeNull();
    expect(readImportHash("#section")).toBeNull();
    expect(readImportHash("#import=%%%")).toBeNull();
    expect(readImportHash(enc({ ...base, v: 2 }))).toBeNull();
    expect(readImportHash(enc({ ...base, source: "tiktok" }))).toBeNull();
  });

  it("drops non-http links, unknown keys, foreign photo URLs, and caps lengths", () => {
    const imp = readImportHash(
      enc({
        ...base,
        name: "x".repeat(500),
        website: "javascript:alert(1)",
        facebook: "https://facebook.com/ok",
        admin_notes: "injected",
        status: "approved",
        photos: ["https://evil.example/p/1/", "https://www.instagram.com/p/OK1/"],
        category_slugs: ["honey", "<script>"],
      }),
    );
    expect(imp?.name).toHaveLength(200);
    expect(imp?.website).toBe("");
    expect(imp?.facebook).toBe("https://facebook.com/ok");
    expect(imp).not.toHaveProperty("status");
    expect(imp).not.toHaveProperty("admin_notes");
    expect(imp?.photos).toEqual(["https://www.instagram.com/p/OK1/"]);
    expect(imp?.category_slugs).toEqual(["honey"]);
  });
});

describe("photos travel outside the fragment", () => {
  it("the grid image URLs (with CDN tokens) never enter the #fragment; the one-time key does", () => {
    const body = IG_BODY.replace('<a href="/p/AAA111/"><img src="x">', '<a href="/p/AAA111/"><img src="https://scontent.cdninstagram.com/v/a.jpg?_nc_tok=SECRET">');
    const payload = R.readInstagram(page(body, IG_HEAD), IG_URL);
    expect(payload.photo_srcs).toEqual(["https://scontent.cdninstagram.com/v/a.jpg?_nc_tok=SECRET"]);
    const url = R.draftUrl("production", { ...payload, photos_key: "a".repeat(32) });
    const imp = readImportHash(url.slice(url.indexOf("#")));
    expect(JSON.stringify(imp)).not.toContain("SECRET");
    expect(imp?.photos_key).toBe("a".repeat(32));
    expect(readImportHash(R.draftUrl("production", { ...payload, photos_key: "../x" }).replace(/^[^#]*/, ""))?.photos_key).toBe("");
  });
});
