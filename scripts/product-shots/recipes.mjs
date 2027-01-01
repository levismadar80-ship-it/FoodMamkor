/**
 * Module:   product-shots/recipes
 * Purpose:  One recipe per picture or clip of our own screens: which screen to
 *           open, what to tap, which part to keep. run.mjs runs them all.
 * Rules:    no price list, promise or calendar date inside a picture or a clip:
 *           those are words, and they go on the page. `must` names the words
 *           that prove the picture still shows what the page says it shows.
 * Does NOT: take the pictures of the guides and /join/orders: those belong to
 *           frontend/e2e/marketing/site-pictures.mjs (weekly, from staging).
 * Related:  frontend/lib/product-shots.json (the file each id has now) ·
 *           docs/features/product-shots.md
 */
import { fade, pan } from "./clip.mjs";
import { calm, cut, fresh, open, settle, sharp, shot, span, testId, tidy } from "./lib.mjs";

const OFFER_ID = "00000000-0000-4000-8000-000000000001";
const prepDay = (lines) => ({
  days: [{
    day: "2026-12-25", group_buys: [], bags: [],
    lines: lines.map(([name, confirmed, waiting], i) => ({
      product_id: `00000000-0000-4000-8000-00000000000${i + 1}`, variant_id: null, variant_name: null, name, confirmed, waiting,
      limit: null, price_unit: "unit", options: [], add_ons: [],
    })),
  }],
});
const COOKED = prepDay([["קוסקוס עם ירקות שורש", 14, 2], ["ממולאים, מגש ל-4", 9, 1], ["מרק עדשים, ליטר", 11, 0], ["סלט חצילים, חצי קילו", 8, 3]]);
COOKED.days.unshift({ day: "2026-12-24", group_buys: [], bags: [], lines: [] });
COOKED.days[1].lines.forEach((line) => (line.product_id = null)); // the counts only, no «נגמר במלאי» beside each
/** Four reservations of one evening, in every state a business sees. */
const reserved = (offer) =>
  [["6080", "reserved"], ["2417", "handed"], ["7352", "no_show"], ["5946", "cancelled"]].map(([pickup_code, status], i) => ({
    id: `00000000-0000-4000-8000-00000000001${i}`, offer_id: offer.id, producer_id: offer.producer?.id ?? "00000000-0000-4000-8000-000000000002",
    user_id: "00000000-0000-4000-8000-000000000003", qty: 1, pickup_code, status, handed_at: status === "handed" ? "2026-12-24T15:20:00Z" : null,
    cancelled_at: null, paid_at: null, created_at: "2026-12-24T07:00:00Z", price_agorot: offer.price_agorot, date: offer.date, reviewed: false,
    cancel_until: offer.cancel_until, pickup_start: offer.pickup_start, pickup_end: offer.pickup_end, cancelled_by_business: false,
  }));
/** The pickup codes of a group that reached its goal, before the pickup. */
const FUNDED_PICKUPS = {
  can_mark: false, mark_state: "wait",
  pickups: [["2339", 1], ["6104", 2], ["8457", 1]].map(([pickup_code, quantity], i) => ({
    id: `00000000-0000-4000-8000-00000000002${i}`, pickup_code, quantity, unit_price: null, handed_at: null, no_show_at: null,
  })),
};
const sample = (folder, id, shoot, more = {}) => ({ id: `${folder}-${id}`, name: id, dir: `join/${folder}`, quality: 86, shoot, ...more });

/** Two pieces of one screen, one under the other. */
async function stack(...pngs) {
  const sizes = await Promise.all(pngs.map((png) => sharp(png).metadata()));
  let top = 0;
  const parts = pngs.map((input, i) => ({ input, left: 0, top: (top += sizes[i].height) - sizes[i].height }));
  return sharp({ create: { width: sizes[0].width, height: top, channels: 3, background: "#ffffff" } }).composite(parts).png().toBuffer();
}
/** A part of the screen by itself: no rounded corners or frame of its own. `air`: pixels of the screen around it. */
async function piece(page, locator, { air = 0, ...options } = {}) {
  await locator.evaluate((e) => { e.style.borderRadius = "0"; e.style.border = "0"; });
  const { x, width } = await locator.boundingBox();
  const [top, bottom] = await span(locator);
  return shot(page, { x: x - air, y: top - air, width: width + 2 * air, height: bottom - top + 2 * air }, options);
}
async function calmed(url, options = {}, floating = true) {
  const page = await open(url, options);
  await tidy(page, { hideFloating: floating });
  await calm(page);
  return page;
}
/** The first screen of a shop: the photo, the name, what it is and where. */
async function front(page) {
  const name = await topOf(page.getByRole("heading", { level: 1 }));
  const top = await page.evaluate((name) => Math.max(...[...document.querySelectorAll("main img")]
    .map((i) => i.getBoundingClientRect()).filter((r) => r.width > 300 && r.top + scrollY < name).map((r) => r.top + scrollY)), name);
  const [, bottom] = await span(testId(page, "producer-header-category-link").first());
  return { y: top, width: 320, height: bottom - top + 8 };
}
/** One product, open: the lower part of its photo, the words and the sizes. */
async function product(slug, last, must) {
  const page = await open(fresh(slug));
  await page.setViewportSize({ width: 320, height: 1100 });
  // A shop with one product shows it large.
  await page.locator('[data-testid="product-row"], [data-testid="signature-product-trigger"]').first().click();
  await settle(page);
  await tidy(page, { hideFloating: false });
  await calm(page);
  const name = await topOf(page.locator("[role=dialog]").getByRole("heading"));
  const [, bottom] = await span(page.locator("[role=dialog]").getByText(last, { exact: true }));
  const scroll = await page.evaluate(() => scrollY);
  return shot(page, { y: name - scroll - 215, width: 320, height: bottom - name + 234 }, { fullPage: false, must });
}
/** The group buy, before (`joined: false`) or after the customer joined. */
async function groupBuy(joined) {
  const page = await open("/group-buys", { role: "customer", stub: joined ? {} : { "/group-buys/": (j) => ({ ...j, user_committed: false, user_commit: null }) } });
  const href = await page.locator('main a[href*="/group-buys/"]').first().getAttribute("href");
  await page.goto(new URL(href, page.url()).href);
  await page.waitForLoadState("networkidle").catch(() => {});
  await settle(page);
  await tidy(page);
  await calm(page);
  return { page, card: testId(page, "group-buy-join-card").first() };
}
async function rescueBag(role) {
  let bag;
  const page = await open("/rescue", { role, stub: { "/rescue/orders/mine": () => (bag ? reserved(bag).slice(0, 1) : []) } });
  if (role === "customer") [bag] = await (await page.request.get(new URL("/api/rescue/offers", page.url()).href)).json();
  const href = await page.locator('main a[href*="/rescue/"]').first().getAttribute("href");
  await page.goto(new URL(href, page.url()).href);
  await page.waitForLoadState("networkidle").catch(() => {});
  await settle(page);
  await tidy(page);
  await calm(page);
  return page;
}
/** Three sign-ups of one workshop evening: two hold a place, one waits. */
const GUESTS = [["נועה", 2, "registered"], ["איתי", 1, "registered"], ["דנה", 1, "waitlisted"]].map(([name, party_size, status], i) => ({
  id: `00000000-0000-4000-8000-00000000002${i}`, name, phone: `050-000000${i + 1}`, email: `guest${i + 1}@example.com`, status, party_size,
  created_at: "2026-12-24T07:00:00Z", cancelled_at: null, attendance: null, session_date: "2027-01-07", session_time: "18:30:00",
}));
// Phosphor's CalendarBlank, the icon beside a date elsewhere on the site.
const CALENDAR = "M208,32H184V24a8,8,0,0,0-16,0v8H88V24a8,8,0,0,0-16,0v8H48A16,16,0,0,0,32,48V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V48A16,16,0,0,0,208,32ZM72,48v8a8,8,0,0,0,16,0V48h80v8a8,8,0,0,0,16,0V48h24V80H48V48ZM208,208H48V96H208V208Z";

async function deliveryAnswer() {
  const page = await open(fresh("delivery-days-demo"));
  await testId(page, "info-delivery-toggle").first().click();
  await testId(page, "delivery-checker-input").first().locator("input").fill("חיפה");
  await page.locator("[role=option]").first().click();
  await settle(page);
  await tidy(page);
  await calm(page);
  return page;
}

/** Until the map's background is in. */
async function mapTiles(page) {
  await page.waitForFunction(() => {
    const tiles = [...document.querySelectorAll(".basemap-own img")];
    return tiles.length > 0 && tiles.every((t) => t.complete && t.naturalWidth);
  }, null, { timeout: 20000 }).catch(() => { throw new Error("the map's background did not load"); });
  // Leaflet fades a tile in by the clock, and the clock of a picture stands still.
  await page.addStyleTag({ content: ".basemap-own img { opacity: 1 !important; }" });
}

const clip = (id, shoot) => ({ id: `clip-${id}`, name: id, dir: "images/join/clips", kind: "clip", shoot });
/** A clip of one long screen, resting on each of `stops`. */
async function panOver(page, stops, { must, from = 0, to, ...film }) {
  const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: document.documentElement.scrollHeight }));
  const png = await shot(page, { y: from, width, height: (to ?? height) - from }, { must });
  return pan({ png, scale: await page.evaluate(() => devicePixelRatio), stops: stops.map((s) => ({ ...s, y: s.y - from })), ...film });
}
const CLIP = { size: { width: 600, height: 480 } };
const phone = (page, height) => ({ view: { width: page.viewportSize().width, height } });
const topOf = async (locator) => (await span(locator.first()))[0];

async function bakeryPage() {
  const page = await open(fresh("ruach-hasadeh", { rated: true }), { width: 390, scale: 3 });
  await tidy(page, { hideFloating: false });
  await page.evaluate(() => {
    for (const e of document.querySelectorAll("body *")) {
      const { position, bottom } = getComputedStyle(e);
      if (position === "fixed" || (position === "sticky" && bottom !== "auto")) e.style.display = "none";
      else if (position === "sticky") e.style.position = "static";
    }
    // A notice of the day or an offer is not what the clip is about.
    for (const e of document.querySelectorAll("main *")) {
      const text = (e.innerText || "").trim();
      if (!e.isConnected || e.children.length > 3 || !/^(ההזמנות סגורות עכשיו|פתוח להזמנות|הטבה בהזמנה ראשונה|בד״ץ)/.test(text)) continue;
      let x = e;
      while (x.parentElement && (x.parentElement.innerText || "").trim() === text) x = x.parentElement;
      x.remove();
    }
  });
  return page;
}

async function customerCart() {
  const page = await open(fresh("order-journey-demo"));
  await tidy(page);
  for (let i = 0; i < 2; i++) {
    await testId(page, "order-add").first().click();
    await page.waitForTimeout(700);
  }
  return page;
}

export const RECIPES = [
  // ---- /join and /join/tools: the film and the clips ----
  { ...clip("video-shop", async () => {
    const page = await bakeryPage();
    const at = (name) => topOf(page.locator("main").getByRole("heading", { name }));
    const products = await at("מוצרים");
    const stops = [
      { y: 80, hold: 2.4, move: 1.1 },
      { y: (await at("מאפייה לדוגמה")) + 53, hold: 2, move: 1.2 },
      { y: products - 60, hold: 2.2, move: 1 },
      { y: products + 175, hold: 1.2, move: 1.4 },
      { y: (await at("משלוח, שעות והגעה")) - 60, hold: 2, move: 1.4 },
      { y: (await at(/מה אומרים/)) - 20, hold: 2.8 },
    ];
    return panOver(page, stops, { to: stops.at(-1).y + 500, must: ["מוצרים", "4.7", "מה אומרים"], ...phone(page, 487.5), size: { width: 1080, height: 1350 }, crf: 24 });
  }) },
  clip("page", async () => {
    const page = await open(fresh("golan-cheese"), { width: 390, scale: 2 });
    await tidy(page);
    const name = await topOf(page.getByRole("heading", { name: "מחלבה לדוגמה" }));
    const products = await topOf(page.getByRole("heading", { name: "מוצרים" }));
    return panOver(page, [{ y: name - 235, hold: 1.6, move: 1.4 }, { y: products - 62, hold: 2.2 }], { ...phone(page, 312), ...CLIP, must: ["גבינת עיזים קשה"] });
  }),
  clip("contact", async () => {
    const page = await open(fresh("delivery-days-demo"), { width: 390, scale: 2 });
    const toggle = testId(page, "info-delivery-toggle").first();
    await toggle.click();
    await testId(page, "delivery-checker-input").first().locator("input").fill("חיפה");
    await page.locator("[role=option]").first().click();
    await settle(page);
    await tidy(page);
    const top = await topOf(toggle);
    return panOver(page, [{ y: top - 60, hold: 1.8, move: 1.2 }, { y: top + 230, hold: 1.8 }], { ...phone(page, 312), ...CLIP, must: ["כן, יש משלוח לחיפה"] });
  }),
  clip("return", async () => {
    const page = await open("/group-buys", { width: 390, scale: 2 });
    const href = await page.locator('main a[href*="/group-buys/"]').first().getAttribute("href");
    await page.goto(new URL(href, page.url()).href);
    await settle(page);
    await tidy(page);
    const card = testId(page, "group-buy-join-card").first();
    await cut(card, { after: "group-buy-progress" });
    const top = await topOf(page.locator("main img"));
    const price = await topOf(card);
    return panOver(page, [{ y: top, hold: 1.6, move: 1.3 }, { y: price - 14, hold: 2 }], { ...phone(page, 312), ...CLIP, must: ["קבוצת רכישה", "7 מתוך 10"] });
  }),
  clip("trust", async () => {
    const page = await bakeryPage();
    const top = await topOf(page.getByRole("heading", { name: /מה אומרים/ }));
    return panOver(page, [{ y: top - 20, hold: 1.6, move: 1.4 }, { y: top + 330, hold: 1.8 }], { ...phone(page, 312), ...CLIP, must: ["4.7"] });
  }),
  clip("insights", async () => {
    const page = await open("/producer/dashboard/insights", { role: "owner", width: 390, scale: 2 });
    await tidy(page);
    const top = await topOf(page.locator("main").getByRole("heading", { name: "תובנות" }));
    const chart = await topOf(page.getByText("צפיות ב-30 הימים האחרונים"));
    return panOver(page, [{ y: top - 20, hold: 1.8, move: 1.6 }, { y: chart - 40, hold: 2 }], { ...phone(page, 312), ...CLIP, must: ["צפיות בחנות"] });
  }),
  clip("found", async () => {
    const page = await open("/map", { width: 390, scale: 2 });
    const pngs = [];
    for (let i = 0; i < 3; i++) {
      if (i) {
        await page.mouse.dblclick(186, 392);
        await settle(page);
      }
      await mapTiles(page);
      pngs.push(await shot(page, { y: 280, width: 390, height: 312 }, { fullPage: false }));
    }
    return fade({ pngs, hold: 1.4, ...CLIP });
  }),

  // ---- /join/compare ----
  sample("compare", "map-area", async () => {
    // One bakery, at its own address only, on the map around its town. (A search is
    // read by the browser, where the answer can be trimmed; the plain map comes from the server.)
    const AT = { lat: 32.5585, lng: 34.9535 }; // south of the town, off its name
    const onlyBakery = (list) => (Array.isArray(list)
      ? list.filter((p) => p.slug === "ruach-hasadeh").map((p) => ({ ...p, ...AT, locations: p.locations.filter((l) => l.is_primary).map((l) => ({ ...l, ...AT })) }))
      : list);
    const page = await open("/map?q=מאפייה", { width: 460, scale: 2, stub: { "/producers?": onlyBakery }, map: { ...AT, zoom: 12 } });
    await mapTiles(page);
    const pin = await page.locator(".mehamakor-marker-wrap").filter({ visible: true }).first().boundingBox();
    const top = Math.round(pin.y + pin.height / 2 - 175);
    // The credit of the map's makers sits in the corner of the map; here, in the corner of the picture.
    await page.locator(".leaflet-control-attribution").filter({ visible: true }).first().evaluate((e, bottom) => {
      document.body.append(e);
      e.style.cssText = `position:fixed;z-index:9999;right:0;top:${bottom - 18}px;height:18px;padding:0 6px;font:11px/18px sans-serif;direction:ltr;background:rgba(255,255,255,.8);color:#333`;
      e.querySelectorAll("a").forEach((a) => (a.style.cssText = "color:inherit;text-decoration:none"));
      // Only the map and its pins: the buttons over it have nothing to press here.
      e.querySelector('a[href*="leafletjs"]')?.remove();
      e.querySelector('span[aria-hidden]')?.remove();
      document.querySelectorAll("main button").forEach((b) => (b.style.visibility = "hidden"));
    }, top + 320);
    return shot(page, { y: top, width: 460, height: 320 }, { fullPage: false, must: ["OpenStreetMap"] });
  }),

  // ---- /join, /join/for/<type>, /join/group-buys, /join/rescue ----
  sample("shop", "bakery-front", async () => {
    const page = await calmed(fresh("ruach-hasadeh"));
    return shot(page, await front(page), { photos: 1, must: ["מאפייה לדוגמה"] });
  }),
  sample("shop", "bakery-products", async () => {
    const page = await calmed(fresh("ruach-hasadeh"));
    const rows = testId(page, "product-row");
    const [top] = await span(rows.filter({ hasText: "חלה קלועה לשבת" }).first());
    const [, bottom] = await span(rows.filter({ hasText: "לחם כוסמין מלא" }).first());
    return shot(page, { y: top, width: 320, height: bottom - top + 14 }, { photos: 2, must: ["חלה קלועה לשבת", "לחם כוסמין מלא"] });
  }),
  sample("shop", "spices-front", async () => {
    const page = await calmed(fresh("farm-by-weight-demo"));
    return shot(page, await front(page), { photos: 1, must: ["תבלינים לדוגמה"] });
  }),
  sample("shop", "spices-products", async () => {
    const page = await calmed(fresh("farm-by-weight-demo"));
    const top = await topOf(page.getByRole("heading", { name: "מוצרים" }));
    const [, bottom] = await span(testId(page, "product-row").last());
    return shot(page, { y: top - 14, width: 320, height: bottom - top + 14 }, { photos: 4, must: ["כורכום טחון", "סומק"] });
  }),
  sample("shop", "visits", async () => {
    const page = await calmed("/producer/dashboard/insights", { role: "owner" });
    const grid = page.getByText("קליקים בוואטסאפ").first();
    const [top, bottom] = await grid.evaluate((e) => {
      let x = e;
      while (!(x.innerText.includes("הגיעו מחיפוש") && x.innerText.includes("קליקים על טלפון"))) x = x.parentElement;
      for (const b of x.querySelectorAll("button")) b.style.display = "none";
      const r = x.getBoundingClientRect();
      return [r.top + scrollY, r.bottom + scrollY];
    });
    return shot(page, { x: 14.4, y: top - 1, width: 291.2, height: bottom - top + 2 }, { must: ["צפיות בחנות"] });
  }),
  sample("for", "cakes-by-size", () => product("cake-order-demo", "14 מנות", ["טארט קרם ברולה", "6 מנות", "280"])),
  sample("for", "pantry-by-size", () => product("beit-habad-zeitun", "5 ליטר", ["שמן זית", "חצי ליטר", "290"])),
  sample("for", "dairy-front", async () => {
    const page = await calmed(fresh("golan-cheese"));
    const top = await topOf(page.getByRole("heading", { name: "מוצרים" }));
    const [, bottom] = await span(testId(page, "product-row").last());
    return stack(
      await shot(page, await front(page), { photos: 1, must: ["מחלבה לדוגמה"] }),
      await shot(page, { y: top - 14, width: 320, height: bottom - top + 14 }, { photos: 2, must: ["גבינת עיזים קשה", "יוגורט"] }),
    );
  }),
  sample("for", "bakery-order-hour", async () => {
    const page = await customerCart();
    await page.setViewportSize({ width: 320, height: 1300 });
    await page.getByText(/להזמנה ·/).last().evaluate((e) => e.closest("button,a").click());
    await settle(page);
    const choice = (id, name) => testId(page, id).getByRole("radio", { name });
    await choice("order-sheet-day", /יום ראשון/).click();
    await settle(page);
    await choice("order-sheet-slot", /09:00/).nth(1).click();
    await page.evaluate(() => {
      const all = (part) => [...document.querySelectorAll(`[data-testid="order-sheet-${part}"] button, [data-testid="order-sheet-${part}"] label`)];
      for (const part of ["day", "slot"]) all(part).slice(4).forEach((e) => (e.closest("li") || e).remove());
      for (const e of document.querySelectorAll('[data-testid="order-sheet"] button')) if (/ימים נוספים/.test(e.innerText)) e.remove();
      // The amount as words: the plus and minus of a picture answer nobody.
      for (const e of document.querySelectorAll('[data-testid="order-stepper"]')) {
        const words = document.createElement("span");
        words.textContent = `כמות: ${e.querySelector('[data-testid="order-qty"]').textContent}`;
        words.style.cssText = "font-size:14px;white-space:nowrap";
        e.replaceWith(words);
      }
      document.querySelectorAll('[data-testid="order-sheet-add-line-note"]').forEach((e) => e.remove());
      const sheet = document.querySelector('[data-testid="order-sheet"]');
      for (const e of [sheet, ...sheet.querySelectorAll("*")]) if (e.scrollTop) e.scrollTop = 0;
    });
    await tidy(page, { hideFloating: false });
    await calm(page);
    const sheet = testId(page, "order-sheet").first();
    await cut(sheet, { after: "order-sheet-slot" });
    const box = await sheet.boundingBox();
    const hours = await testId(page, "order-sheet-slot").boundingBox();
    return shot(page, { x: 16, y: box.y, width: 288, height: hours.y + hours.height + 20 - box.y }, { fullPage: false, photos: 2, must: ["חלה לשבת", "באיזו שעה?"] });
  }),
  sample("for", "delivery-yes", async () => {
    const page = await deliveryAnswer();
    const box = testId(page, "delivery-checker").first();
    return piece(page, box, { air: 12, must: ["כן, יש משלוח לחיפה"] });
  }),
  sample("for", "farm-delivery", async () => {
    const page = await deliveryAnswer();
    const top = await topOf(testId(page, "info-delivery-toggle"));
    const [, bottom] = await span(testId(page, "info-pickup-toggle").first());
    return shot(page, { x: 4, y: top + 1, width: 312, height: bottom - top - 2 }, { must: ["כן, יש משלוח לחיפה", "איסוף עצמי"] });
  }),
  sample("for", "cooked-prep-day", async () => {
    const page = await open("/producer/dashboard/orders", { role: "owner", stub: { "/orders/prep": () => COOKED } });
    const prep = testId(page, "orders-prep").first();
    await prep.getByText("מחר", { exact: true }).click();
    await settle(page);
    await tidy(page);
    await calm(page);
    await prep.evaluate((e) => {
      for (const x of e.querySelectorAll("button, a")) if (/מה זה/.test(x.innerText)) x.remove();
      for (const x of e.querySelectorAll("button")) {
        if (x.innerText.trim() === "מחר") x.style.cssText += ";background:#EAF3DE!important;border:1px solid #2e6853!important;color:#2e6853!important;font-weight:700!important";
        else if (x.innerText.trim() === "היום") x.style.setProperty("border-color", "#d9d2c3", "important");
      }
    });
    return piece(page, prep, { must: ["מה להכין", "קוסקוס"] });
  }),
  sample("for", "workshops-signup", async () => {
    const page = await open("/experiences");
    const href = await page.locator('main a[href*="/experiences/"]').filter({ hasText: "סדנת לחם מחמצת" }).first().getAttribute("href");
    await page.goto(new URL(href, page.url()).href);
    await settle(page);
    // The tile beside the weekday is a calendar date; the picture keeps the day and the hour.
    await page.evaluate((d) => {
      const icon = document.querySelector('[data-testid="experience-duration"]').previousElementSibling.cloneNode(true);
      icon.querySelector("svg").innerHTML = `<path d="${d}"/>`;
      document.querySelector('[data-testid="experience-date-tile"]').replaceWith(icon);
    }, CALENDAR);
    await tidy(page);
    await calm(page);
    const info = testId(page, "experience-info");
    // What stays of the sign-up is its button.
    await info.evaluate((root) => {
      const button = [...root.querySelectorAll("button, a")].find((e) => e.innerText.includes("הרשמה"));
      for (let e = button; e !== root; e = e.parentNode) while (e.nextSibling) e.nextSibling.remove();
    });
    const top = await topOf(page.getByRole("heading", { level: 1 }));
    const [, bottom] = await span(info);
    return shot(page, { y: top - 4, width: 320, height: bottom - top + 20 }, { must: ["סדנת לחם מחמצת", "יום חמישי", "18:30", "3 שעות", "180", "נשארו 3 מקומות", "הרשמה"] });
  }),
  sample("for", "workshops-guest-list", async () => {
    const page = await open("/producer/dashboard/experiences", { role: "owner", stub: { "/registrations": () => GUESTS } });
    const list = testId(page, "registrations-list").filter({ hasText: "3" }).first();
    await list.locator("summary").click();
    await settle(page);
    const group = testId(page, "registrations-group").first();
    await testId(group, "registration-attendance").evaluateAll((all) => all.forEach((e) => e.remove()));
    await tidy(page);
    // Rows of a picture answer nobody: no underlined links.
    await group.evaluate((e) => e.querySelectorAll("a").forEach((a) => a.style.setProperty("text-decoration", "none", "important")));
    const { x, width } = await group.boundingBox();
    const [top, bottom] = await span(group);
    return shot(page, { x: x - 14, y: top - 14, width: width + 28, height: bottom - top + 28 }, { must: ["יום חמישי", "3 רשומים", "נועה", "רשימת המתנה (1)"] });
  }),
  sample("group-buys", "hero-vegetables", async () => {
    const { page, card } = await groupBuy(false);
    await cut(card, { after: "group-buy-progress" });
    const top = await topOf(page.locator("main img"));
    const [, title] = await span(page.getByRole("heading", { level: 1 }));
    const [start, end] = await span(card);
    return stack(
      await shot(page, { y: top, width: 320, height: title - top + 40 }, { photos: 1, must: ["קבוצת רכישה"] }),
      await shot(page, { y: start - 8, width: 320, height: end - start + 24 }, { must: ["7 מתוך 10"] }),
    );
  }),
  sample("group-buys", "customer-1-listed", async () => {
    const page = await calmed("/group-buys");
    const card = page.locator('main [data-testid="group-buy-card"]').first();
    await card.evaluate((e) => ((e.querySelector('[data-testid="group-buy-card-image"]') || e.querySelector("img")).style.display = "none"));
    return piece(page, card, { must: ["ארגז ירקות מהשדה", "עוד 3 הצטרפויות"] });
  }),
  sample("group-buys", "customer-2-pick-amount", async () => {
    const { page, card } = await groupBuy(false);
    await cut(card, { after: "group-buy-pay-line" });
    return piece(page, card, { must: ["כמות", "אני רוצה להצטרף"] });
  }),
  sample("group-buys", "customer-3-confirmed", async () => {
    const { page, card } = await groupBuy(true);
    await cut(card, { after: "group-buy-member-pay", before: "group-buy-member" });
    return piece(page, card, { must: ["הצטרפתם לקבוצת הרכישה", "קוד האיסוף"] });
  }),
  sample("group-buys", "owner-progress", async () => {
    const page = await calmed("/producer/dashboard/group-buys", { role: "owner" });
    const card = testId(page, "manage-group-buy-card").filter({ hasText: "פתוחה" }).first();
    await card.evaluate((root) => {
      let e = [...root.querySelectorAll("*")].filter((x) => /מועד אחרון/.test(x.textContent)).pop();
      for (; e && e !== root; e = e.parentNode) {
        while (e.nextElementSibling) e.nextElementSibling.remove();
        e.style.borderBottom = "0";
      }
    });
    return piece(page, card, { must: ["הצטרפו 7 מתוך 10"] });
  }),
  // After the goal: the codes to hand over by, opened, and what to prepare.
  sample("group-buys", "owner-funded", async () => {
    const page = await calmed("/producer/dashboard/group-buys", { role: "owner", stub: {
      "/producers/me/group-buys": (j) => (Array.isArray(j) ? j.map((gb) => (gb.status === "open" ? { ...gb, status: "funded", commits_count: 11, units_total: 13 } : gb)) : FUNDED_PICKUPS),
    } });
    const card = testId(page, "manage-group-buy-card").filter({ hasText: "הצטרפו 11 מתוך 10" }).first();
    await card.getByTestId("group-buy-pickups-toggle").click();
    await settle(page);
    await card.evaluate((root) => {
      // The joining settings are not what this picture shows; the first row is the name and the state.
      const pickups = root.querySelector('[data-testid="group-buy-pickups"]');
      for (const e of [...root.children].slice(1)) if (e.compareDocumentPosition(pickups) & 4 && e.querySelector("button, input")) e.style.display = "none";
      while (pickups.nextElementSibling) pickups.nextElementSibling.remove();
    });
    return piece(page, card, { must: ["הצטרפו 11 מתוך 10", "2339"] });
  }),
  sample("group-buys", "price-group", async () => {
    const { page, card } = await groupBuy(false);
    await cut(card, { after: "group-buy-progress" });
    const [, bottom] = await span(testId(page, "group-buy-progress").first());
    const from = await topOf(card.getByText("מחיר קבוצתי", { exact: true }));
    const { x, width } = await testId(page, "group-buy-progress").first().boundingBox();
    return shot(page, { x: x - 7, y: from - 20, width: width + 14, height: bottom - from + 27 }, { must: ["90", "חיסכון של 25%"] });
  }),
  sample("rescue", "hero-bakery", async () => {
    const page = await rescueBag("guest");
    const [top] = await span(testId(page, "rescue-offer-cover"));
    const [, bottom] = await span(testId(page, "rescue-offer-business"));
    return shot(page, { y: top, width: 320, height: bottom - top + 16 }, { photos: 1, must: ["סל הפתעה", "מאפייה לדוגמה"] });
  }),
  sample("rescue", "customer-1-bag", async () => {
    const page = await calmed("/rescue", { width: 360 });
    const bags = page.locator('main a[href*="/rescue/"]');
    await bags.evaluateAll(([, ...others]) => others.forEach((e) => (e.style.visibility = "hidden")));
    return piece(page, bags.first(), { air: 12, must: ["איסוף", "17:00"] });
  }),
  sample("rescue", "customer-2-price-line", async () => {
    const page = await rescueBag("guest");
    return piece(page, testId(page, "rescue-offer-action"), { must: ["25", "משלמים לבית העסק"] });
  }),
  sample("rescue", "customer-3-pickup-number", async () => {
    const page = await rescueBag("customer");
    const box = testId(page, "rescue-confirmation");
    await cut(box, { after: "rescue-confirmation-steps" });
    return piece(page, box, { must: ["6080", "לשלם באיסוף"] });
  }),
  sample("rescue", "owner-evening", async () => {
    const page = await calmed("/producer/dashboard/rescue", { role: "owner", at: 9.25, stub: {
      "/me/rescue/offers": ([offer]) => [{ ...offer, id: OFFER_ID }],
      "/me/rescue/orders": () => reserved({ id: OFFER_ID, date: "2026-12-24" }),
    } });
    const card = testId(page, "rescue-today-card").first();
    // The ⋮ that holds «לא הגיע» (MEH-4821) is there only in the evening. It is
    // attached and not visible: `calmed` hides every icon button of a sample.
    await card.locator('button[aria-label^="אפשרויות עבור"]').first().waitFor({ state: "attached" });
    return piece(page, card, { must: ["6080", "אשר מסירה"] });
  }),

];
