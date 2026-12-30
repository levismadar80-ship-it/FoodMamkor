// Module:   order_round
// Purpose:  One whole order on one real phone: a guest orders, the owner signs
//           in, confirms, saves a question and opens the main owner screens,
//           the buyer cancels. A picture after each step, and a check that no
//           screen is wider than the phone.
// Touches:  BrowserStack Automate over plain WebDriver calls (no package), or a
//           local chromedriver (HUB); the run's own throwaway site.
// Does NOT: open the live site or staging, send a real message, or keep a
//           password (they are made for the run).
import fs from "node:fs";

const { HUB, BASE, OUT, PHONE_NUMBER, DEMO_OWNER_PASSWORD, CAPS } = process.env;
if (!/^https?:\/\/(localhost|bs-local\.com)(:\d+)?$/.test(BASE ?? "")) throw new Error("BASE must be the run's own site");
fs.mkdirSync(OUT, { recursive: true });
const hub = new URL(HUB);
const auth = hub.username ? { Authorization: `Basic ${Buffer.from(`${decodeURIComponent(hub.username)}:${decodeURIComponent(hub.password)}`).toString("base64")}` } : {};
hub.username = hub.password = "";
const root = hub.href.replace(/\/$/, "");
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, body) {
  const res = await fetch(root + path, {
    method,
    headers: { "Content-Type": "application/json", ...auth },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(150_000),
  });
  const text = await res.text();
  let value;
  try { value = JSON.parse(text).value; } catch { throw new Error(`${method} ${path}: HTTP ${res.status}, not JSON`); }
  if (!res.ok) throw new Error(`${method} ${path}: ${value?.error ?? res.status} ${String(value?.message ?? "").slice(0, 300)}`);
  return value;
}

const session = await call("POST", "/session", { capabilities: { alwaysMatch: JSON.parse(CAPS) } });
const S = `/session/${session.sessionId}`;
const js = (script, ...args) => call("POST", `${S}/execute/sync`, { script, args });
const go = (path) => call("POST", `${S}/url`, { url: BASE + path });
const at = (id) => `[data-testid="${id}"]`;

/** The first element that matches and is on screen, waited for. */
async function seen(css, ms = 30_000) {
  const until = Date.now() + ms;
  for (;;) {
    const found = await js(`return [...document.querySelectorAll(arguments[0])].find((e) => e.getClientRects().length && !e.disabled) ?? null`, css);
    if (found) return found[ELEMENT];
    if (Date.now() > until) throw new Error(`not on screen: ${css}`);
    await pause(500);
  }
}
async function tap(css, ms) {
  const id = await seen(css, ms);
  await js("arguments[0].scrollIntoView({ block: 'center', behavior: 'instant' })", { [ELEMENT]: id });
  await pause(300);
  await call("POST", `${S}/element/${id}/click`, {});
}
/** A real touch by the phone's own system: the browser driver's click also takes the focus on its way. */
async function finger(css) {
  const id = await seen(css);
  await js("arguments[0].scrollIntoView({ block: 'center', behavior: 'instant' })", { [ELEMENT]: id });
  await pause(500);
  const web = await call("GET", `${S}/context`).catch(() => null);
  if (!web) return tap(css); // chromedriver on a computer
  const spot = await js(`const r = arguments[0].getBoundingClientRect(), v = visualViewport;
    return { words: arguments[0].innerText.trim().split(/\\n/)[0].trim() || arguments[0].getAttribute('aria-label') || '-', x: (r.x + r.width / 2 - v.offsetLeft) * devicePixelRatio * v.scale, y: (r.y + r.height / 2 - v.offsetTop) * devicePixelRatio * v.scale }`, { [ELEMENT]: id });
  await call("POST", `${S}/context`, { name: "NATIVE_APP" });
  try {
    if (JSON.parse(CAPS).platformName === "iOS") {
      const button = await call("POST", `${S}/element`, { using: "xpath", value: `//XCUIElementTypeButton[contains(@label,'${spot.words}')]` });
      await call("POST", `${S}/element/${button[ELEMENT]}/click`, {});
      return console.log(`touched «${spot.words}»`);
    }
    // By its name, as it stands now: the keyboard's own bar may have moved it since.
    let own = null; // the page's parts reach the phone's own tree a moment later
    for (let i = 0; i < 10 && !own; i++) {
      own = await call("POST", `${S}/element`, { using: "xpath", value: `//android.widget.Button[contains(@text,'${spot.words}') or contains(@content-desc,'${spot.words}')]` }).catch(() => null);
      if (!own) await pause(700);
    }
    if (own) {
      await call("POST", `${S}/element/${own[ELEMENT]}/click`, {});
      return console.log(`touched «${spot.words}»`);
    }
    // The page starts where the address bar ends.
    const bar = await call("POST", `${S}/element`, { using: "xpath", value: "//*[@resource-id='com.android.chrome:id/toolbar_container' or @resource-id='com.android.chrome:id/toolbar']" })
      .catch(async (e) => {
        const source = await call("GET", `${S}/source`);
        console.log("parts:", [...new Set([...source.matchAll(/(?:resource-id|class)="([^"]+)"/g)].map((m) => m[1]))].join(" ").slice(0, 1500));
        throw e;
      });
    const box = await call("GET", `${S}/element/${bar[ELEMENT]}/rect`);
    const source = await call("GET", `${S}/source`);
    console.log("the phone's own buttons:", [...source.matchAll(/<android\.widget\.(?:Button|EditText)[^>]*?text="([^"]*)"[^>]*?bounds="([^"]*)"/g)].map((m) => `${m[1].slice(0, 25)} ${m[2]}`).join(" · ").slice(0, 1500), "| bar", JSON.stringify(box));
    await screen("before-touch");
    await touchAt(spot.x, box.y + box.height + spot.y);
    await screen("after-touch");
  } finally {
    await call("POST", `${S}/context`, { name: web });
  }
}
/** The iPhone brings its keyboard only for its own touch, not for the driver's click. */
async function touchField(label) {
  if (!label || JSON.parse(CAPS).platformName !== "iOS") return false;
  const web = await call("GET", `${S}/context`);
  await call("POST", `${S}/context`, { name: "NATIVE_APP" });
  try {
    const field = await call("POST", `${S}/element`, { using: "xpath", value: `//*[self::XCUIElementTypeTextField or self::XCUIElementTypeTextView][contains(@label,'${label}') or contains(@name,'${label}') or contains(@value,'${label}') or contains(@placeholderValue,'${label}')]` });
    await call("POST", `${S}/element/${field[ELEMENT]}/click`, {});
    return true;
  } catch (e) {
    console.log(`field «${label}» by touch: ${e.message.slice(0, 120)}`);
    return false;
  } finally {
    await call("POST", `${S}/context`, { name: web });
  }
}
/** The whole screen, the keyboard included. Called while the phone's own context is on. */
async function screen(name) {
  fs.writeFileSync(`${OUT}/${String(++shots).padStart(2, "0")}-${name}.png`, Buffer.from(await call("GET", `${S}/screenshot`), "base64"));
}
/** The whole screen, from the page's side. */
async function whole(name) {
  const web = await call("GET", `${S}/context`).catch(() => null);
  if (!web) return look(name);
  await call("POST", `${S}/context`, { name: "NATIVE_APP" });
  try { await screen(name); } finally { await call("POST", `${S}/context`, { name: web }); }
}
/** Away with the keyboard, as the phone's own back key does. */
async function closeKeyboard() {
  await js("document.activeElement?.blur()");
  await pause(1_200);
}
/** One finger, down and up, in the phone's own coordinates. */
async function touchAt(x, y) {
  console.log(`touch at ${Math.round(x)},${Math.round(y)}`);
  await call("POST", `${S}/actions`, { actions: [{ type: "pointer", id: "finger", parameters: { pointerType: "touch" }, actions: [
    { type: "pointerMove", duration: 0, x: Math.round(x), y: Math.round(y) }, { type: "pointerDown", button: 0 }, { type: "pause", duration: 70 }, { type: "pointerUp", button: 0 }] }] });
}
async function type(css, text) {
  const id = await seen(css);
  await js("arguments[0].scrollIntoView({ block: 'center', behavior: 'instant' })", { [ELEMENT]: id });
  await call("POST", `${S}/element/${id}/value`, { text });
}
async function until(what, script, ...args) {
  const end = Date.now() + 30_000;
  while (!(await js(script, ...args))) {
    if (Date.now() > end) throw new Error(`never happened: ${what}`);
    await pause(500);
  }
}

/** Notes what the page itself saw, for a press that led nowhere. */
const watch = () => js(`if (window.__seen) return; const seen = (window.__seen = []);
  const note = (x) => seen.length < 60 && seen.push(x);
  for (const type of ["pointerdown", "touchend", "pointercancel", "click", "submit", "invalid"]) addEventListener(type, (e) => {
    const at = e.target?.closest?.("[data-testid]")?.dataset.testid ?? e.target?.tagName;
    note(type + "@" + at); setTimeout(() => e.defaultPrevented && note(type + " held"));
  }, true);
  addEventListener("error", (e) => note("error " + e.message), true);
  addEventListener("unhandledrejection", (e) => note("rejected " + (e.reason?.message ?? e.reason)));`);
async function tell() {
  console.log("page saw:", await js(`return [navigator.userAgent.match(/(Chrome|Version)\\/[0-9.]+/)?.[0], ...(window.__seen ?? [])].join(" · ")`).catch((e) => e.message));
  console.log("requests:", await js(`return performance.getEntriesByType("resource").filter((e) => e.name.includes("/api/")).slice(-8).map((e) => new URL(e.name).pathname.replace("/api", "") + " " + e.responseStatus + " " + Math.round(e.duration) + "ms").join(" · ")`).catch((e) => e.message));
}

const problems = [];
let shots = 0;
async function look(name) {
  await pause(1_200);
  const file = `${String(++shots).padStart(2, "0")}-${name}.png`;
  fs.writeFileSync(`${OUT}/${file}`, Buffer.from(await call("GET", `${S}/screenshot`), "base64"));
  const page = await js(`const w = document.documentElement.clientWidth;
    return { path: location.pathname, wide: document.documentElement.scrollWidth - w, device: screen.width - w, broken: document.body.innerText.includes("משהו השתבש") }`);
  if (page.wide > 1) problems.push(`${name}: ${page.wide}px wider than the phone (${page.path})`);
  if (page.device < -1) problems.push(`${name}: the page is laid out wider than the screen (${page.path})`);
  if (page.broken) problems.push(`${name}: the error page (${page.path})`);
  console.log(file, page.path);
}

/** The send button on the live site in a few looks. Opens the form only, nothing is sent. */
async function labelProbe(url) {
  const btn = at("order-sheet-send");
  const bare = `${btn} span{will-change:auto!important}`;
  const looks = { fixed: "", bare, solid: `${bare}${btn}{opacity:1!important}`, fixed2: "" };
  for (const [name, rule] of Object.entries(looks)) {
    await call("POST", `${S}/url`, { url });
    await js("localStorage.setItem('cookieConsent', 'essential'); const s = new CSSStyleSheet(); s.replaceSync(arguments[0]); document.adoptedStyleSheets = [s]; 1", rule);
    await pause(2_000);
    if (!(await js("return !!document.querySelector(arguments[0])?.getClientRects().length", at("order-bar-open")))) await tap(at("order-add"));
    await tap(at("order-bar-open"));
    await seen(at("order-sheet"));
    await pause(3_000);
    await look(`label-${name}`);
    if (name !== "fixed2") continue; // the sum changes while the button is still grey
    await tap(`${at("order-sheet-lines")} ${at("order-plus")}`).catch((e) => console.log("more:", e.message));
    await pause(3_000);
    await look("label-more");
  }
  await js("localStorage.clear(); sessionStorage.clear()"); // the round fills its own cart
}

const buyer = `אורחת ${Date.now()}`;
let order = null;
/** One part of the round. A part that stops is a problem, and the next ones still run. */
async function part(name, work) {
  if (process.env.PARTS && !new RegExp(process.env.PARTS).test(name)) return;
  try {
    await work();
  } catch (error) {
    problems.push(`stopped at «${name}»: ${error.message}`);
    await tell();
    await look("stopped").catch(() => {});
    console.log("messages:", await js("return [...document.querySelectorAll('[role=alert], [role=status]')].map((e) => e.innerText.trim()).filter(Boolean).join(' | ')").catch(() => ""));
  }
}
/** A number field under the finger: is it in sight above the keyboard, and did the page stay at its size? */
async function numberField(name) {
  const css = ":is(main, [role=dialog]) input:is([type=number], [inputmode=numeric], [inputmode=decimal]"
    + (name === "products" ? ", [type=text]" : "") + ")"; // a price there is a text field
  // A field inside a closed part has a place and cannot be touched.
  const there = await js(`return [...document.querySelectorAll(arguments[0])].find((e) => {
    if (e.disabled || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    e.scrollIntoView({ block: "center", behavior: "instant" });
    const r = e.getBoundingClientRect();
    return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) || !!e.closest("label, div")?.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }) ?? null`, css);
  if (!there) return console.log(`${name}: no open number field on this screen`);
  const label = await js("return arguments[0].labels?.[0]?.innerText.trim().split(/\\n/)[0] ?? ''", there);
  if (!(await touchField(label))) await call("POST", `${S}/element/${there[ELEMENT]}/click`, {});
  await pause(2_000);
  if (JSON.parse(CAPS).platformName === "iOS") {
    // Safari 26 leaves visualViewport.offsetTop behind, so the phone itself says where the two stand.
    const web = await call("GET", `${S}/context`);
    await call("POST", `${S}/context`, { name: "NATIVE_APP" });
    const place = (xpath) => call("POST", `${S}/element`, { using: "xpath", value: xpath }).then((e) => call("GET", `${S}/element/${e[ELEMENT]}/rect`)).catch(() => null);
    const [field, keys] = [await place(`//XCUIElementTypeTextField[contains(@label,'${label}') or contains(@name,'${label}')]`), await place("//XCUIElementTypeKeyboard")];
    await call("POST", `${S}/context`, { name: web });
    console.log(`${name}: field ${JSON.stringify(field)} keyboard ${JSON.stringify(keys)}`);
    if (!field || !keys || field.y < 0 || field.y + field.height > keys.y) problems.push(`${name}: the number field is not above the keyboard`);
    return look(`${name}-number`);
  }
  const at = await js("const r = document.activeElement.getBoundingClientRect(), v = visualViewport; return { field: document.activeElement.tagName, top: Math.round(r.top - v.offsetTop), bottom: Math.round(r.bottom - v.offsetTop), sight: Math.round(v.height), scale: v.scale }");
  console.log(`${name}: ${JSON.stringify(at)}`);
  if (at.field !== "INPUT" || at.top < 0 || at.bottom > at.sight) problems.push(`${name}: the number field is out of sight`);
  if (Math.abs(at.scale - 1) > 0.02) problems.push(`${name}: the page zoomed to ${at.scale}`);
  await look(`${name}-number`);
}

try {
  const byWords = (words) => js("const b = [...document.querySelectorAll('main button, main a')].find((e) => e.innerText.includes(arguments[0]) && e.checkVisibility()); b?.scrollIntoView({ block: 'center', behavior: 'instant' }); b?.click(); return !!b", words);
  const box = (css) => js("const e = [...document.querySelectorAll(arguments[0])].find((x) => x.checkVisibility()); if (!e) return null; const r = e.getBoundingClientRect(), v = visualViewport; const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { top: Math.round(r.top - v.offsetTop), bottom: Math.round(r.bottom - v.offsetTop), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), sight: Math.round(v.height), onTop: e.contains(hit) }", css).then(JSON.stringify);
  // Safari's driver does not wait for a promise, so the page keeps the answer and is asked for it.
  const first = async (path) => {
    await js("const [path] = arguments; window.__first = null; fetch(path).then((r) => r.json()).then((d) => { window.__first = (Array.isArray(d) ? d : d.items ?? []).sort((a, b) => !!(b.image_url || b.images?.length) - !!(a.image_url || a.images?.length))[0]?.id ?? 'none'; }); return 1", path);
    await until(`the list ${path}`, "return !!window.__first");
    const id = await js("return window.__first");
    return id === "none" ? null : id;
  };
  await go("/producers");
  await js("localStorage.setItem('cookieConsent', 'essential')");

  await part("any page: one way to the assistant", async () => {
    await go("/producers");
    await js("scrollTo({ top: 900, behavior: 'instant' })");
    await look("page-scrolled");
    console.log("header assistant:", await box("header [aria-haspopup=dialog], [data-header] [aria-haspopup=dialog]"));
    await tap("[aria-haspopup=dialog][aria-label='עוזרת'], header [aria-haspopup=dialog][title]");
    await pause(2_000);
    await look("assistant-open");
    const close = "[role=dialog] button[aria-label*='סג']", field = "[role=dialog] :is(input, textarea)";
    console.log("assistant: close", await box(close), "field", await box(field));
    const label = await js("const e = document.querySelector(arguments[0]); return e?.getAttribute('aria-label') || e?.placeholder || ''", field);
    await touchField(label);
    await pause(2_500);
    await whole("assistant-keyboard");
    console.log(`assistant with the keyboard («${label}»): close`, await box(close), "field", await box(field), "sizes", await js("const v = visualViewport; return JSON.stringify([innerHeight, v.height, v.offsetTop, scrollY, document.documentElement.clientHeight])"));
  });
  for (const [name, list, page] of [["workshop", "/api/experiences", "/experiences/"], ["event", "/api/events", "/events/"]]) await part(`${name} page`, async () => {
    const id = await first(list);
    if (!id) throw new Error("no example in the list");
    await go(page + id);
    await seen("main h1");
    await look(name);
    console.log(`${name} share:`, await box(at("share-overlay")), "heart:", await box("main [aria-pressed]"));
  });
  await part("the owner signs in", async () => {
    await go("/login");
    await type(at("login-email"), "order-owner@example.com");
    await type(at("login-password"), DEMO_OWNER_PASSWORD);
    await watch();
    await finger(at("login-submit"));
    const inside = "return !location.pathname.endsWith('/login') && !!localStorage.getItem('token')";
    await until("signed in after one press", inside).catch(async (e) => {
      problems.push(e.message);
      await tell();
      await js("document.querySelector(arguments[0]).click()", at("login-submit"));
      await until("signed in", inside);
    });
  });
  await part("a new workshop", async () => {
    await go("/producer/dashboard/experiences/new");
    await seen("main form input");
    await look("new-workshop");
    const field = "main form input:is([type=text], :not([type]))";
    const label = await js("const e = [...document.querySelectorAll(arguments[0])].find((x) => x.checkVisibility()); return e.labels?.[0]?.innerText.trim().split(/\\n/)[0].replace(/[ *]+$/, '') ?? ''", field);
    await touchField(label);
    await type(field, "ס");
    await pause(1_500);
    await look("new-workshop-typed");
    console.log(`workshop «${label}»:`, await box(field), "save:", await box("main form button[type=submit]"));
    await js("document.activeElement.blur()");
    await pause(1_500);
    await look("new-workshop-closed");
    console.log("save, keyboard closed:", await box("main form button[type=submit]"));
  });
  await part("a location's menu", async () => {
    await go("/producer/dashboard/edit");
    await seen("main h1");
    await pause(1_500);
    if (!(await byWords("מיקום, משלוחים"))) throw new Error("no locations section");
    await pause(2_000);
    await js("[...document.querySelectorAll('main button[aria-expanded=false]')].find((b) => b.innerText.trim().startsWith('מיקומים'))?.click()");
    await pause(1_500);
    await look("locations");
    await tap("main button[aria-label^='אפשרויות עבור']");
    await pause(1_000);
    await look("location-menu");
    console.log("menu:", await box("[role=menu]"));
  });
  await part("the phone's own share sheet", async () => {
    await go("/events/" + (await first("/api/events")));
    await seen("main h1");
    await pause(1_500);
    await watch();
    await finger(at("share-overlay"));
    await pause(2_500);
    await whole("share-sheet");
    await tell();
  });
} finally {
  await call("DELETE", S).catch(() => {});
}
fs.writeFileSync(`${OUT}/problems.txt`, problems.join("\n"));
for (const p of problems) console.log(`::error::${p}`);
console.log(`${shots} pictures, ${problems.length} problems`);
process.exitCode = problems.length ? 1 : 0;
