// הוסף למהמקור — page readers (MEH-4049).
//
// Pure functions over a Document: they read ONLY the page that is open, and a
// field the page does not show comes back empty — never guessed. Loaded as a
// classic content script (MV3 content scripts cannot be ES modules), so it
// hangs its API on globalThis; the vitest suite imports it the same way
// (frontend/__tests__/AddToMehamakorReader.test.js).
//
// The payload contract (v1) is decoded by frontend/lib/extension-import.js.
// Change one, change the other.
(function (root) {
  "use strict";

  const PAYLOAD_VERSION = 1;
  const MAX_PHOTOS = 9;

  // Category hints by the site's category slug (GET /categories). The admin
  // form turns a slug into its id; a slug that is not there is dropped.
  const CATEGORY_KEYWORDS = {
    dairy: ["גבינ", "חלב", "יוגורט", "לבנה", "מחלבה", "cheese", "dairy"],
    eggs: ["ביצים", "ביצי ", "לול", "eggs"],
    bread: ["לחם", "מאפ", "מחמצת", "בייגל", "חלות", "bakery", "bread", "sourdough"],
    veg: ["ירקות", "ירק ", "חקלא", "משק ", "vegetable", "farm"],
    fruit: ["פירות", "פרי ", "מטע", "fruit", "orchard"],
    ferments: ["כבוש", "חמוצ", "מותסס", "קומבוצ", "קימצ'י", "pickle", "ferment", "kombucha"],
    prepared: ["ממרח", "ריבה", "רטב", "jam", "sauce"],
    herbs: ["צמחי מרפא", "תה צמחים", "herbal"],
    care: ["סבון", "soap"],
    cosmetics: ["קוסמטיק", "קרם ", "cosmetic", "skincare"],
    candles: ["נרות", "נר ", "candle"],
    drinks: ["יין", "יקב", "בירה", "מבשלת", "סיידר", "winery", "wine", "brewery", "beer"],
    spices: ["תבלין", "spice"],
    chocolate: ["שוקולד", "פרלינ", "ממתק", "chocolate"],
    oil: ["שמן זית", "בית בד", "olive oil"],
    honey: ["דבש", "כוורת", "דבוראי", "honey", "apiary"],
    fish: ["דגים", "דג ", "fish"],
    meat: ["בשר", "קצבי", "אטליז", "butcher", "meat"],
    coffee: ["קפה", "בית קלייה", "coffee", "roastery"],
    "cakes-desserts": ["עוג", "קינוח", "cake", "dessert", "pastry"],
  };

  // Israeli numbers: +972 / 972 / 0, then a mobile (5x), landline (2,3,4,8,9)
  // or 07x prefix, with spaces or dashes anywhere between the digit groups.
  const PHONE_RE = /(?:\+?972[\s-]?|0)(?:5\d|7\d|[23489])(?:[\s-]?\d){7}/;

  // Bidi marks (U+200E/F, U+202A-E, U+2066-9) wrap Hebrew names in Instagram's
  // meta tags; they are invisible and would ride into the name field.
  const BIDI_RE = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
  const clean = (s) => (s == null ? "" : String(s).replace(BIDI_RE, "").replace(/\s+/g, " ").trim());

  function normalizePhone(raw) {
    const m = clean(raw).match(PHONE_RE);
    if (!m) return "";
    let digits = m[0].replace(/\D/g, "");
    if (digits.startsWith("972")) digits = "0" + digits.slice(3);
    return digits.length >= 9 && digits.length <= 10 ? digits : "";
  }

  function categoryHints(...texts) {
    const hay = " " + texts.filter(Boolean).join(" ").toLowerCase() + " ";
    return Object.keys(CATEGORY_KEYWORDS).filter((slug) =>
      CATEGORY_KEYWORDS[slug].some((k) => hay.includes(k.toLowerCase())),
    );
  }

  // Instagram wraps every outbound link as l.instagram.com/?u=<encoded url>.
  function unwrapLink(href) {
    try {
      const u = new URL(href, "https://www.instagram.com/");
      const target = u.hostname === "l.instagram.com" && u.searchParams.get("u") ? new URL(u.searchParams.get("u")) : u;
      // Instagram appends fbclid and the business's own utm_* to bio links.
      for (const k of [...target.searchParams.keys()]) {
        if (k === "fbclid" || k.startsWith("utm_")) target.searchParams.delete(k);
      }
      return target.href;
    } catch {
      return "";
    }
  }

  // Sort a page's outbound links into the form's channels. The first of each
  // kind wins; everything else that is http(s) is a candidate website.
  function sortLinks(hrefs) {
    const out = { website: "", facebook: "", whatsapp_group: "", whatsapp_phone: "", instagram: "" };
    for (const raw of hrefs) {
      const href = unwrapLink(raw);
      let u;
      try {
        u = new URL(href);
      } catch {
        continue;
      }
      if (!/^https?:$/.test(u.protocol)) continue;
      const host = u.hostname.replace(/^www\./, "");
      if (host === "chat.whatsapp.com") {
        out.whatsapp_group ||= u.href;
      } else if (host === "wa.me" || host === "api.whatsapp.com") {
        const num = u.pathname.replace(/\D/g, "") || (u.searchParams.get("phone") || "").replace(/\D/g, "");
        out.whatsapp_phone ||= normalizePhone("+" + num);
      } else if (host === "facebook.com" || host === "m.facebook.com" || host === "fb.com") {
        out.facebook ||= u.href;
      } else if (host === "instagram.com") {
        const handle = u.pathname.split("/").filter(Boolean)[0];
        if (handle) out.instagram ||= handle;
      } else if (!/(^|\.)(instagram|google|gstatic|googleusercontent|cdninstagram|fbcdn|threads|mehamakor)\.(com|net|co\.il|online)$/.test(host)) {
        // A link to Mehamakor itself is the business's page on us, not its site.
        out.website ||= u.href;
      }
    }
    return out;
  }

  // ---------- Instagram profile ----------

  // Lines of the profile header that are chrome, not the business: counts,
  // buttons, the handle itself.
  const IG_CHROME_RE =
    /^(\d[\d,.KMkמא\s]*\s*(posts|followers|following|פוסטים|עוקבים|במעקב|פוסט|עוקב))$|^(follow|following|message|contact|email|call|directions|עקוב|עוקב|הודעה|יצירת קשר|אימייל|התקשר|הוראות הגעה|more|עוד|\.\.\. more|… עוד|see translation|הצג תרגום|followed by .*|במעקב של .*|edit profile|עריכת פרופיל|options|אפשרויות|similar accounts|חשבונות דומים|verified|מאומת|follows you|עוקב אחריך|עוקבת אחריך|professional account|חשבון מקצועי|link icon|סמל קישור|\.\.\.|…|posts|followers|פוסטים|עוקבים|[\d,.]+[KMkמא]?)$/i;

  function instagramHandle(url) {
    try {
      const seg = new URL(url).pathname.split("/").filter(Boolean)[0] || "";
      const reserved = ["p", "reel", "reels", "explore", "stories", "direct", "accounts", "tv"];
      return reserved.includes(seg) ? "" : seg;
    } catch {
      return "";
    }
  }

  function readInstagram(doc, url) {
    const handle = instagramHandle(url);
    const header = doc.querySelector("header");
    const ogTitle = doc.querySelector('meta[property="og:title"]')?.getAttribute("content") || "";
    // "שם העסק (@handle) • Instagram photos and videos"
    let name = clean(ogTitle.split(/\s*\(@/)[0].split("•")[0]);
    if (!name || name === handle) {
      const h = header?.querySelector("h1, h2, span[dir='auto']");
      name = clean(h?.textContent || "");
    }
    if (name === handle) name = "";

    // One line per text node, skipping links and buttons (their targets are
    // read separately below). Text nodes, not innerText: innerText depends on
    // layout, and the bio's <br>-separated lines are separate nodes anyway.
    // The description meta tag holds the whole bio (the header cuts it at
    // «more»): `… (@handle) on Instagram: "BIO"`, in any UI language.
    const meta = doc.querySelector('meta[name="description"]')?.getAttribute("content") || "";
    const bioMatch = meta.match(/\(@[\w.]+\)[^"]*?:\s*"([\s\S]+)"\s*$/);
    const lines = bioMatch ? bioMatch[1].split(/\r?\n/).map(clean).filter(Boolean) : [];
    // The profile's category line («Farm», «Bakery»): a short header line that
    // is not the name, the handle, a count or a button.
    let external_category = "";
    if (header) {
      const walker = doc.createTreeWalker(header, 4 /* NodeFilter.SHOW_TEXT */);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.parentElement?.closest("a, button, [role='button'], h1, h2")) continue;
        const l = clean(n.nodeValue);
        if (!l || l === handle || l === name || IG_CHROME_RE.test(l) || /\d/.test(l)) continue;
        // A short bio line looks the same; when the full bio is known
        // (the meta tag), a line of it is not the category.
        if (lines.includes(l)) continue;
        if (l.split(" ").length <= 3 && l.length <= 30) {
          external_category = l;
          break;
        }
      }
    }

    if (header && !lines.length) {
      const walker = doc.createTreeWalker(header, 4 /* NodeFilter.SHOW_TEXT */);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.parentElement?.closest("a, button, h1, h2")) continue;
        const l = clean(n.nodeValue);
        if (l && l !== handle && l !== name && !IG_CHROME_RE.test(l) && !lines.includes(l)) lines.push(l);
      }
    }
    // Without the meta tag a short bio line and the category line can't be
    // told apart, so the line stays in the description too: a category shown
    // twice costs less than a bio line lost.
    const description = lines.join("\n");

    // MEH-4091: a business profile shows its address in the header's <h1>
    // (bisholala, 01/12). The <h1> is skipped above because it can hold the
    // name, so only a line with a digit or a comma counts as an address.
    const h1 = clean(header?.querySelector("h1")?.textContent || "");
    // The name is compared without spaces: og:title and the <h1> can space
    // it differently («קפה22» / «קפה 22»).
    const bare = (t) => t.replace(/\s+/g, "");
    const isName = bare(h1) === bare(name) || bare(h1) === handle;
    const address = h1 && !isName && !lines.includes(h1) && /[\d,]/.test(h1) ? h1 : "";
    // City only from an address with a comma (with none, the last part is the
    // street: «התאנה 109»), and only when the settlement is written in Hebrew;
    // Instagram often ends the address in English («…, Kefar Aviv 7924100»).
    const settlement = address.includes(",") ? cityFromAddress(address) : "";
    const city = /[\u0590-\u05FF]/.test(settlement) ? settlement : "";

    const hrefs = header ? [...header.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")) : [];
    // MEH-4049: with several bio links Instagram shows one button, «Link icon
    // <first link> and N more», and no <a> until it is clicked (measured on
    // peteleretz, meshek_havivian_, funngiz, 30/11). Its first link is read
    // from the text, after any real <a>, so a real href wins.
    if (header) {
      for (const el of header.querySelectorAll('[role="button"], button')) {
        // Text nodes joined with a space: textContent glues «Link icon» to the link.
        const text = [];
        const w = doc.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
        for (let n = w.nextNode(); n; n = w.nextNode()) text.push(n.nodeValue);
        const m = clean(text.join(" ")).match(/(?:^|\s)((?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?:\/\S*)?)\s+(?:and|ועוד)\s+\d+(?:\s+more)?$/i);
        if (m) hrefs.push(/^https?:/i.test(m[1]) ? m[1] : `https://${m[1]}`);
      }
    }
    // The «Links» dialog (open after a click on «… and N more», which
    // content.js does before reading) holds every bio link. Only that dialog:
    // a post or «Followers» dialog links elsewhere.
    for (const dlg of doc.querySelectorAll('div[role="dialog"]')) {
      const title = clean(dlg.querySelector("h1, h2, [role='heading']")?.textContent || "");
      if (!/^(links|קישורים)$/i.test(title)) continue;
      for (const a of dlg.querySelectorAll("a[href]")) hrefs.push(a.getAttribute("href"));
    }
    const links = sortLinks(hrefs);

    const phone = normalizePhone(description) || links.whatsapp_phone;

    // The latest posts: their links go to the internal note, and their grid
    // images (photo_srcs) are fetched by background.js for the admin to pick
    // from. photo_srcs never enters the #fragment (see draftUrl).
    const photos = [];
    const photo_srcs = [];
    for (const a of doc.querySelectorAll('main a[href*="/p/"], main a[href*="/reel/"]')) {
      const m = (a.getAttribute("href") || "").match(/\/(p|reel)\/([\w-]+)/);
      if (!m) continue;
      const post = `https://www.instagram.com/${m[1]}/${m[2]}/`;
      if (photos.includes(post)) continue;
      photos.push(post);
      const src = a.querySelector("img")?.getAttribute("src") || "";
      if (/^https:\/\//.test(src)) photo_srcs.push(src);
      if (photos.length >= MAX_PHOTOS) break;
    }

    // MEH-3611: the profile picture, offered as the logo. The header's own
    // image (larger) first, else og:image, which is the same picture.
    const avatar =
      (header?.querySelector('img[alt*="profile picture" i], img[alt*="תמונת הפרופיל"]') || header?.querySelector("img"))?.getAttribute("src") || "";
    const ogImage = doc.querySelector('meta[property="og:image"]')?.getAttribute("content") || "";
    const logo_src = [avatar, ogImage].find((s) => /^https:\/\//.test(s)) || "";

    return {
      v: PAYLOAD_VERSION,
      source: "instagram",
      source_url: handle ? `https://www.instagram.com/${handle}/` : "",
      name,
      phone,
      city,
      address,
      description,
      website: links.website,
      instagram: handle,
      facebook: links.facebook,
      whatsapp_group: links.whatsapp_group,
      opening_hours: "",
      external_category,
      google_place_id: "",
      category_slugs: categoryHints(name, external_category, description),
      photos,
      photo_srcs,
      logo_src,
    };
  }

  // ---------- Google Maps place ----------

  // "Address: הרצל 5, רחובות, ישראל" / "כתובת: …" → the part after the colon.
  // A street-less place's address starts with its Plus Code («9WXP+36, גבעת
  // חיים איחוד», 30/11), which is no use to a person; the settlement stays.
  const PLUS_CODE_RE = /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}\s*,?\s*/;
  const afterLabel = (s) => clean(String(s || "").replace(/^[^:]{1,20}:\s*/, ""));

  // The settlement is the last comma part that is not the country and not a
  // postal code: "הרצל 5, רחובות, ישראל" → רחובות; "מושב נטף" → מושב נטף.
  function cityFromAddress(address) {
    const parts = clean(address)
      .split(",")
      .map((p) => clean(p.replace(/\b\d{5,7}\b/g, "")))
      .filter((p) => p && !/^(ישראל|israel)$/i.test(p));
    return parts.length ? parts[parts.length - 1] : "";
  }

  function readOpeningHours(doc) {
    const day = /(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת|sunday|monday|tuesday|wednesday|thursday|friday|saturday)/i;
    for (const table of doc.querySelectorAll("table")) {
      const rows = [...table.querySelectorAll("tr")]
        .map((tr) => [...tr.querySelectorAll("td, th")].map((c) => clean(c.textContent)).filter(Boolean))
        .filter((cells) => cells.length >= 2 && day.test(cells[0]));
      if (rows.length >= 3) return rows.map((cells) => `${cells[0]}: ${cells.slice(1).join(" ")}`).join("\n");
    }
    return "";
  }

  function readGoogleMaps(doc, url) {
    const main = doc.querySelector('div[role="main"]') || doc;
    const name = clean(main.querySelector("h1")?.textContent || "");

    const addrEl = main.querySelector('[data-item-id="address"]');
    const address = afterLabel(addrEl?.getAttribute("aria-label") || addrEl?.textContent || "").replace(PLUS_CODE_RE, "");

    const phoneEl = main.querySelector('[data-item-id^="phone:tel:"]');
    const phone = normalizePhone(
      (phoneEl?.getAttribute("data-item-id") || "").replace("phone:tel:", "") ||
        afterLabel(phoneEl?.getAttribute("aria-label") || ""),
    );

    const siteEl = main.querySelector('a[data-item-id="authority"]');
    const links = sortLinks(siteEl ? [siteEl.getAttribute("href")] : []);

    const external_category = clean(main.querySelector('button[jsaction*="category"]')?.textContent || "");

    // The place's own "About" blurb, when Maps shows one.
    const description = clean(
      main.querySelector('[aria-label^="About"] [role="region"], div.PYvSYb')?.textContent || "",
    );

    let source_url = "";
    try {
      const u = new URL(url);
      source_url = u.origin + u.pathname;
    } catch {
      /* keep empty */
    }

    // The place's cover photo(s), when Maps shows them; best-effort.
    const photo_srcs = [...main.querySelectorAll('button[jsaction*="heroHeaderImage"] img, button[aria-label^="Photo of"] img, button[aria-label^="תמונה של"] img')]
      .map((img) => img.getAttribute("src") || "")
      .filter((src) => /^https:\/\/[^/]*googleusercontent\.com\//.test(src))
      .slice(0, MAX_PHOTOS);

    return {
      v: PAYLOAD_VERSION,
      source: "google_maps",
      source_url,
      name,
      phone,
      city: cityFromAddress(address),
      address,
      description,
      website: links.website,
      instagram: links.instagram,
      facebook: links.facebook,
      whatsapp_group: links.whatsapp_group,
      opening_hours: readOpeningHours(main),
      external_category,
      google_place_id: placeIdFromMapsUrl(url),
      category_slugs: categoryHints(name, external_category, description),
      photos: [],
      photo_srcs,
    };
  }

  // MEH-4049: a Maps place URL carries the place's two 64-bit ids as
  // `!1s0x<a>:0x<b>`. A «ChIJ…» place_id is those two ids as protobuf
  // (field 1 fixed64 a, field 2 fixed64 b, inside field 1), base64url —
  // checked against the place_id Places API returned for «פטל ארץ», 30/11.
  // The admin still sees the value in the form before anything is saved.
  function placeIdFromMapsUrl(url) {
    const m = String(url || "").match(/!1s0x([0-9a-f]{1,16}):0x([0-9a-f]{1,16})/i);
    if (!m) return "";
    const le = (hex) => {
      const out = [];
      let v = BigInt("0x" + hex);
      for (let i = 0; i < 8; i++) {
        out.push(Number(v & 0xffn));
        v >>= 8n;
      }
      return out;
    };
    const bytes = [0x0a, 0x12, 0x09, ...le(m[1]), 0x11, ...le(m[2])];
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function pageKind(url) {
    try {
      const u = new URL(url);
      if (u.hostname === "www.instagram.com") return instagramHandle(url) ? "instagram" : "";
      if (/^www\.google\.(com|co\.il)$/.test(u.hostname) && u.pathname.startsWith("/maps/place/")) return "google_maps";
    } catch {
      /* not a page we read */
    }
    return "";
  }

  function readPage(doc, url) {
    const kind = pageKind(url);
    if (kind === "instagram") return readInstagram(doc, url);
    if (kind === "google_maps") return readGoogleMaps(doc, url);
    return null;
  }

  // base64url(UTF-8 JSON). Rides in the URL #fragment, which the browser never
  // sends to a server.
  function encodePayload(payload) {
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  const TARGETS = {
    production: "https://mehamakor.co.il",
    staging: "https://staging.mehamakor.co.il",
  };

  // photo_srcs and logo_src stay in the extension: the CDN links carry access tokens, and
  // the photos themselves reach the admin page through admin-bridge.js under
  // photos_key.
  // MEH-4141: a draft id (from a draft's edit page, remembered by
  // background.js) sends the details to THAT draft's edit page instead of a
  // new form. Anything that is not a UUID falls back to the new form.
  // Same pattern in background.js (the worker cannot load this file).
  const DRAFT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function draftUrl(target, payload, draftId) {
    const base = TARGETS[target] || TARGETS.production;
    const { photo_srcs, logo_src, ...rest } = payload;
    // No /he: Hebrew has no locale prefix on the site, and /he/… redirects.
    // The redirect target is what admin-bridge.js must match (MEH-4087).
    const path = typeof draftId === "string" && DRAFT_ID_RE.test(draftId) ? `producers/${draftId}/edit` : "producers/new";
    return `${base}/admin/${path}#import=${encodePayload(rest)}`;
  }

  // MEH-4141: the drafts offered in the button's menu — the ones opened on
  // the chosen site, a draft whose Instagram is the open profile first, then
  // the most recently opened. At most `max`.
  function draftChoices(drafts, origin, handle, max = 3) {
    const h = String(handle || "").toLowerCase();
    // A stored value may be a handle («@x», «x») or a whole profile URL.
    const handleOf = (v) => {
      const s = String(v || "").trim();
      return (/^https?:\/\//i.test(s) ? instagramHandle(s) : s.replace(/^@/, "").replace(/\/+$/, "")).toLowerCase();
    };
    const same = (d) => h && handleOf(d.instagram) === h;
    return (Array.isArray(drafts) ? drafts : [])
      .filter((d) => d && d.origin === origin && DRAFT_ID_RE.test(String(d.id)))
      .sort((a, b) => Number(same(b)) - Number(same(a)) || (b.at || 0) - (a.at || 0))
      .slice(0, max);
  }

  root.MehamakorReader = {
    PAYLOAD_VERSION,
    TARGETS,
    normalizePhone,
    categoryHints,
    sortLinks,
    cityFromAddress,
    placeIdFromMapsUrl,
    pageKind,
    readInstagram,
    readGoogleMaps,
    readPage,
    encodePayload,
    draftUrl,
    draftChoices,
    instagramHandle,
  };
})(globalThis);
