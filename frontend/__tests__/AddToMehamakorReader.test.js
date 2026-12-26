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
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
const DRAFT_ID = "0b6f2a4e-5d1c-4a8e-9f3b-2c7d1e0a9b84";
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

  // Shape measured on the live profile instagram.com/peteleretz (30/11, Smadar's
  // Chrome, English UI): og:title wrapped in U+200E marks, the bio cut by a
  // «more» button, the account's category ("Farm") as a bare line, «Options»
  // and «Similar accounts» buttons as text, and the full bio only in the
  // description meta tag.
  it("live shape: bidi marks off the name, the full bio from the meta tag, no UI chrome", () => {
    const head =
      '<meta property="og:title" content="\u200eפטל ארץ משק שגיא\u200e (@peteleretz) • Instagram photos and videos">' +
      '<meta name="description" content="12K Followers, 1,166 Following, 167 Posts - \u200eפטל ארץ משק שגיא (@peteleretz)\u200e on Instagram: &quot;\u200eמתמחים בגידול פירות יער וירקות אורגניים, למרגלות הרי יהודה.\nמארחים אירועים בעלי תוכן מותאם אישית, בדגש על חקלאות.&quot;">';
    const body = `<main><header>
      <div><span>Options</span></div>
      <h2>peteleretz</h2><span dir="auto">פטל ארץ משק שגיא</span>
      <div>167</div><div>posts</div>
      <div>Farm</div>
      <span>מתמחים בגידול פירות יער וירקות אורגניים, למרגלות הרי יהודה.<br>מארחים אירועים בעלי תוכן מותאם אישית, בדגש על חקלאות,</span>
      <div>...</div><div role="button">more</div>
      <div role="button"><span>Link icon</span><span>tbit.be/TTlCFn and 1 more</span></div>
      <div role="button"><span>Similar accounts</span></div>
    </header></main>`;
    const p = R.readInstagram(page(body, head), "https://www.instagram.com/peteleretz/");
    expect(p.name).toBe("פטל ארץ משק שגיא");
    expect(p.description).toBe(
      "מתמחים בגידול פירות יער וירקות אורגניים, למרגלות הרי יהודה.\nמארחים אירועים בעלי תוכן מותאם אישית, בדגש על חקלאות.",
    );
  });

  it("without the meta tag, the header fallback still drops UI chrome", () => {
    const body = `<main><header>
      <div><span>Options</span></div><h2>peteleretz</h2>
      <div>167</div><div>posts</div><div>12.3K</div><div>followers</div>
      <div>מתמחים בגידול פירות יער</div><div>...</div>
      <span>Link icon</span><span>Similar accounts</span>
    </header></main>`;
    const p = R.readInstagram(page(body), "https://www.instagram.com/peteleretz/");
    expect(p.description).toBe("מתמחים בגידול פירות יער");
  });

  // Live on instagram.com/dvash_harama (30/11): the bio link is the business's
  // own Mehamakor page, wrapped by Instagram with utm_* and fbclid.
  it("a bio link to Mehamakor itself is not the business's website; tracking params are dropped", () => {
    const mk = (u) => `<main><header><a href="https://l.instagram.com/?u=${encodeURIComponent(u)}&e=x">x</a></header></main>`;
    expect(R.readInstagram(page(mk("https://mehamakor.co.il/dvash-harama?utm_source=ig&fbclid=PAZ")), IG_URL).website).toBe("");
    expect(R.readInstagram(page(mk("https://dvash.co.il/shop?utm_source=ig&utm_medium=social&fbclid=PAZ&id=7")), IG_URL).website).toBe(
      "https://dvash.co.il/shop?id=7",
    );
  });

  // Live on peteleretz, meshek_havivian_, funngiz (30/11): the bio links sit
  // behind one button, «Link icon <first link> and N more», with no <a> in the
  // header until it is clicked. The first link is the website.
  it("links behind the «and N more» button: the first one is read from the button text", () => {
    const mk = (t) => `<main><header><div role="button"><span>Link icon</span><span>${t}</span></div></header></main>`;
    expect(R.readInstagram(page(mk("tbit.be/TTlCFn and 1 more")), IG_URL).website).toBe("https://tbit.be/TTlCFn");
    expect(R.readInstagram(page(mk("www.havivian.co.il/shop and 1 more")), IG_URL).website).toBe("https://www.havivian.co.il/shop");
    expect(R.readInstagram(page(mk("www.funngiz.co.il and 4 more")), IG_URL).website).toBe("https://www.funngiz.co.il/");
    // A WhatsApp group or Mehamakor link in that slot is sorted, not taken as the website.
    expect(R.readInstagram(page(mk("chat.whatsapp.com/AbCd and 1 more")), IG_URL)).toMatchObject({
      website: "",
      whatsapp_group: "https://chat.whatsapp.com/AbCd",
    });
    expect(R.readInstagram(page(mk("mehamakor.co.il/x and 1 more")), IG_URL).website).toBe("");
    // A real <a> wins over the button text.
    const both = `<main><header><a href="https://dvash.co.il/">dvash.co.il</a><div role="button"><span>Link icon</span><span>tbit.be/X and 1 more</span></div></header></main>`;
    expect(R.readInstagram(page(both), IG_URL).website).toBe("https://dvash.co.il/");
  });

  it("a profile with no phone, links or posts leaves those empty instead of guessing", () => {
    const p = R.readInstagram(page("<main><header><div>רק טקסט</div></header></main>"), IG_URL);
    expect(p).toMatchObject({ phone: "", website: "", facebook: "", whatsapp_group: "", city: "", photos: [] });
  });
});

describe("Instagram profile picture → logo (MEH-3611)", () => {
  const PIC = "https://scontent.cdninstagram.com/v/pic.jpg?stp=1";
  const OG = "https://scontent.cdninstagram.com/v/og.jpg?stp=1";
  it("the header's profile picture, else og:image, else nothing", () => {
    const withAvatar = `<main><header><img alt="dvash_harama's profile picture" src="${PIC}"></header></main>`;
    expect(R.readInstagram(page(withAvatar, `<meta property="og:image" content="${OG}">`), IG_URL).logo_src).toBe(PIC);
    expect(R.readInstagram(page("<main><header></header></main>", `<meta property="og:image" content="${OG}">`), IG_URL).logo_src).toBe(OG);
    expect(R.readInstagram(page("<main><header></header></main>"), IG_URL).logo_src).toBe("");
  });

  it("the picture link never enters the #fragment (it carries CDN tokens)", () => {
    const payload = R.readInstagram(page(`<main><header><img alt="x's profile picture" src="${PIC}"></header></main>`), IG_URL);
    const url = R.draftUrl("production", payload);
    const b64 = url.split("#import=")[1].replace(/-/g, "+").replace(/_/g, "/");
    const raw = new TextDecoder().decode(Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0)));
    expect(raw).toContain("dvash_harama");
    expect(raw).not.toContain("logo_src");
    expect(raw).not.toContain("cdninstagram");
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

  // Live on «המחלבה הקטנה» (30/11): an address with no street is a Plus Code
  // plus the settlement, and the hours table has an empty third cell.
  it("a Plus Code address keeps only the settlement; hours read from the live 3-cell rows", () => {
    const body = `<div role="main"><h1>המחלבה הקטנה - בית מלאכה לגבינות</h1>
      <button data-item-id="address" aria-label="כתובת: 9WXP+36, גבעת חיים איחוד"></button>
      <table>${["יום שני|סגור", "יום שלישי|9:00–15:00", "יום רביעי|9:00–15:00"].map((r) => `<tr><td>${r.split("|")[0]}</td><td>${r.split("|")[1]}</td><td></td></tr>`).join("")}</table>
      <table><tr><td>5</td><td></td></tr><tr><td>4</td><td></td></tr><tr><td>3</td><td></td></tr></table></div>`;
    const p = R.readGoogleMaps(page(body), MAPS_URL);
    expect(p.address).toBe("גבעת חיים איחוד");
    expect(p.city).toBe("גבעת חיים איחוד");
    expect(p.opening_hours).toBe("יום שני: סגור\nיום שלישי: 9:00–15:00\nיום רביעי: 9:00–15:00");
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
    expect(url.startsWith("https://staging.mehamakor.co.il/admin/producers/new#import=")).toBe(true);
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

// ---------- 30/11 additions (Sapir: «מאשרת שתוסיף את כולם») ----------

describe("Google place id from the Maps URL", () => {
  // The two halves of `!1s0x…:0x…` are the place's two 64-bit ids; a ChIJ
  // place_id is their protobuf, base64url. Anchored to a live pair: «פטל ארץ»
  // on Maps (30/11) and the place_id Google's Places API returned for it.
  const PETEL =
    "https://www.google.com/maps/place/x/@31.80,34.97,17z/data=!3m1!4b1!4m6!3m5!1s0x1502c5dc53088f41:0x502316876fb5958d!8m2!3d31.8!4d34.9";

  it("derives the exact place_id Google returned for the same place", () => {
    expect(R.placeIdFromMapsUrl(PETEL)).toBe("ChIJQY8IU9zFAhURjZW1b4cWI1A");
    expect(R.readGoogleMaps(page(MAPS_BODY), PETEL).google_place_id).toBe("ChIJQY8IU9zFAhURjZW1b4cWI1A");
  });

  it("no id pair in the URL → empty, never a guess", () => {
    expect(R.placeIdFromMapsUrl(MAPS_URL)).toBe("");
    expect(R.placeIdFromMapsUrl("not a url")).toBe("");
    expect(R.readInstagram(page(IG_BODY, IG_HEAD), IG_URL).google_place_id).toBe("");
  });

  it("rides the fragment into the form's Google Place field; a foreign value is dropped", () => {
    const enc = (obj) => "#import=" + R.encodePayload(obj);
    const imp = readImportHash(enc({ v: 1, source: "google_maps", name: "x", google_place_id: "ChIJQY8IU9zFAhURjZW1b4cWI1A" }));
    const notes = { header: "H", source: "S", address: "A", externalCategory: "C", hours: "O", photos: "P" };
    expect(toFormPrefill(/** @type {any} */ (imp), { categories: [], notes }).google_place_id).toBe("ChIJQY8IU9zFAhURjZW1b4cWI1A");
    expect(readImportHash(enc({ v: 1, source: "google_maps", name: "x", google_place_id: "<script>" }))?.google_place_id).toBe("");
  });
});

describe("Instagram: the links dialog and the category line", () => {
  // Live on peteleretz (30/11) after a click on «… and 1 more»: a dialog titled
  // «Links» holds every bio link, each wrapped by l.instagram.com.
  it("reads the WhatsApp group and the site from the open links dialog", () => {
    const wrap = (u) => `https://l.instagram.com/?u=${encodeURIComponent(u)}&e=x`;
    const body = `<main><header><h2>peteleretz</h2><div>Farm</div>
      <div role="button"><span>Link icon</span><span>tbit.be/TTlCFn and 1 more</span></div></header></main>
      <div role="dialog"><h1>Links</h1>
        <a href="${wrap("https://tbit.be/TTlCFn")}">הזמנת מקומות לאירוח</a>
        <a href="${wrap("https://chat.whatsapp.com/JZUKUb6kjeuEkhTuw3JC0A?mode=gi_t")}">WhatsApp updates</a></div>`;
    const p = R.readInstagram(page(body), "https://www.instagram.com/peteleretz/");
    expect(p.website).toBe("https://tbit.be/TTlCFn");
    expect(p.whatsapp_group).toBe("https://chat.whatsapp.com/JZUKUb6kjeuEkhTuw3JC0A?mode=gi_t");
  });

  it("another dialog (a post, «Followers») is not read for links", () => {
    const body = `<main><header><h2>x</h2></header></main><div role="dialog"><h1>Followers</h1><a href="https://other.co.il/">o</a></div>`;
    expect(R.readInstagram(page(body), IG_URL).website).toBe("");
  });

  // The profile's category line («Farm», «Bakery»): a short header line that
  // is not the name, a count or a button.
  it("the category line becomes the external category and a category hint", () => {
    const body = `<main><header><h2>peteleretz</h2><span dir="auto">פטל ארץ משק שגיא</span>
      <div>167</div><div>posts</div><div>Farm</div><div>Follow</div></header></main>`;
    const p = R.readInstagram(page(body), "https://www.instagram.com/peteleretz/");
    expect(p.external_category).toBe("Farm");
    expect(p.category_slugs).toContain("veg");
  });

  it("no category line and a long bio line → empty", () => {
    const body = `<main><header><h2>x</h2><div>מתמחים בגידול פירות יער וירקות אורגניים, למרגלות הרי יהודה</div></header></main>`;
    expect(R.readInstagram(page(body), IG_URL).external_category).toBe("");
  });

  // Review of #5552 (30/11): a short bio line passes every length test.
  it("a short bio line known from the meta tag is not taken for the category", () => {
    const head = `<meta name="description" content='12 Followers - x (@x) on Instagram: "דבש טבעי\nמהכוורת שלנו בגליל"'>`;
    const body = `<main><header><h2>x</h2><div>דבש טבעי</div><div>מהכוורת שלנו בגליל</div></header></main>`;
    const p = R.readInstagram(page(body, head), IG_URL);
    expect(p.external_category).toBe("");
    expect(p.description).toBe("דבש טבעי\nמהכוורת שלנו בגליל");
  });

  it("without the meta tag a short line stays in the description too, never lost", () => {
    const body = `<main><header><h2>x</h2><div>דבש טבעי</div></header></main>`;
    expect(R.readInstagram(page(body), IG_URL).description).toBe("דבש טבעי");
  });

  it("Verified / Follows you are header chrome, not a category", () => {
    const body = `<main><header><h2>x</h2><div>Verified</div><div>Follows you</div></header></main>`;
    expect(R.readInstagram(page(body), IG_URL).external_category).toBe("");
  });

  it("a «Followed by user.name and 12 others» button is not read as the website", () => {
    const body = `<main><header><h2>x</h2><div role="button"><span>Followed by dvash.farm and 12 others</span></div></header></main>`;
    expect(R.readInstagram(page(body), IG_URL).website).toBe("");
  });
});

// MEH-4087 — admin-bridge.js hands the photos to the form, so it has to load on
// the URL the form really ends up on. Hebrew has no locale prefix on the site
// (localePrefix "as-needed"), so /he/… redirects to /admin/…, and a match
// pattern that required a locale segment never loaded the bridge on prod.
// The manifest is config, not code a test can run, so it is read as JSON here.
describe("admin-bridge.js loads on the form the extension opens (MEH-4087)", () => {
  const manifest = JSON.parse(
    readFileSync(resolve(__dirname, "../../extensions/add-to-mehamakor/manifest.json"), "utf8"),
  );
  const bridgeMatches = manifest.content_scripts
    .filter((/** @type {any} */ c) => c.js.includes("admin-bridge.js"))
    .flatMap((/** @type {any} */ c) => c.matches);
  // Chrome match pattern → RegExp ("*" in the path is any run of characters).
  const toRe = (/** @type {string} */ p) =>
    new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
  const covered = (/** @type {string} */ url) => bridgeMatches.some((/** @type {string} */ p) => toRe(p).test(url));

  it.each(["production", "staging"])("%s: the URL draftUrl opens loads the bridge", (target) => {
    const url = R.draftUrl(target, R.readInstagram(page(IG_BODY, IG_HEAD), IG_URL));
    const noHash = url.slice(0, url.indexOf("#"));
    expect(new URL(noHash).pathname).toBe("/admin/producers/new");
    expect(covered(noHash)).toBe(true);
  });

  it.each([
    "https://mehamakor.co.il/admin/producers/new",
    "https://mehamakor.co.il/en/admin/producers/new",
    "https://admin.mehamakor.co.il/admin/producers/new",
    "https://admin.mehamakor.co.il/en/admin/producers/new",
    "https://staging.mehamakor.co.il/admin/producers/new",
    "https://staging.mehamakor.co.il/en/admin/producers/new",
  ])("%s loads the bridge", (url) => {
    expect(covered(url)).toBe(true);
  });

  // MEH-4141: a draft's edit page announces itself to the extension and takes
  // its details and photos, so the bridge loads there too.
  it.each(["production", "staging"])("%s: the draft edit URL draftUrl opens loads the bridge", (target) => {
    const url = R.draftUrl(target, R.readInstagram(page(IG_BODY, IG_HEAD), IG_URL), DRAFT_ID);
    const noHash = url.slice(0, url.indexOf("#"));
    expect(new URL(noHash).pathname).toBe(`/admin/producers/${DRAFT_ID}/edit`);
    expect(covered(noHash)).toBe(true);
  });

  it("does not load on other admin pages", () => {
    expect(covered("https://mehamakor.co.il/admin")).toBe(false);
    expect(covered("https://mehamakor.co.il/admin/producers")).toBe(false);
    expect(covered("https://mehamakor.co.il/admin/events/new")).toBe(false);
  });
});

// MEH-4091 — Instagram shows a business profile's address in the header's
// <h1> (measured on bisholala, 01/12: «כפר אביב  התאנה 109, Kefar Aviv
// 7924100»). The reader used to skip every <h1>, so the address was lost.
describe("Instagram business address (MEH-4091)", () => {
  const withH1 = (h1) => IG_BODY.replace("<span dir=\"auto\">דבש הרמה</span>", `<span dir="auto">דבש הרמה</span><h1>${h1}</h1>`);

  it("reads the address from the header h1, and a Hebrew settlement into city", () => {
    const p = R.readInstagram(page(withH1("התאנה 109, כפר אביב, 7924100"), IG_HEAD), IG_URL);
    expect(p.address).toBe("התאנה 109, כפר אביב, 7924100");
    expect(p.city).toBe("כפר אביב");
  });

  it("keeps the address but leaves city empty when the settlement is not in Hebrew (bisholala's shape)", () => {
    const p = R.readInstagram(page(withH1("כפר אביב  התאנה 109, Kefar Aviv 7924100"), IG_HEAD), IG_URL);
    expect(p.address).toBe("כפר אביב התאנה 109, Kefar Aviv 7924100");
    expect(p.city).toBe("");
  });

  it("an h1 that is the name, or has no digit and no comma, is not an address", () => {
    expect(R.readInstagram(page(withH1("דבש הרמה"), IG_HEAD), IG_URL).address).toBe("");
    expect(R.readInstagram(page(withH1("דבש מהגולן"), IG_HEAD), IG_URL).address).toBe("");
  });

  it("an address with no comma fills address but not city (the last part would be the street)", () => {
    const p = R.readInstagram(page(withH1("התאנה 109"), IG_HEAD), IG_URL);
    expect(p.address).toBe("התאנה 109");
    expect(p.city).toBe("");
  });

  it("the name spaced differently in the h1 is still the name, not an address", () => {
    const head = '<meta property="og:title" content="קפה22 (@dvash_harama) • Instagram photos and videos">';
    expect(R.readInstagram(page(withH1("קפה 22"), head), IG_URL).address).toBe("");
  });

  it("no h1 → no address", () => {
    const p = R.readInstagram(page(IG_BODY, IG_HEAD), IG_URL);
    expect(p.address).toBe("");
    expect(p.city).toBe("");
  });
});
