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
    return { words: arguments[0].innerText.trim(), x: (r.x + r.width / 2 - v.offsetLeft) * devicePixelRatio * v.scale, y: (r.y + r.height / 2 - v.offsetTop) * devicePixelRatio * v.scale }`, { [ELEMENT]: id });
  await call("POST", `${S}/context`, { name: "NATIVE_APP" });
  try {
    if (JSON.parse(CAPS).platformName === "iOS") {
      const button = await call("POST", `${S}/element`, { using: "xpath", value: `//XCUIElementTypeButton[contains(@label,'${spot.words}')]` });
      await call("POST", `${S}/element/${button[ELEMENT]}/click`, {});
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
    await touchAt(spot.x, box.y + box.height + spot.y);
  } finally {
    await call("POST", `${S}/context`, { name: web });
  }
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

/** Safari may stop at the run's own certificate: go through, as a person would. */
async function trustOwnCertificate() {
  if (await js("return !!document.querySelector('[data-testid]')").catch(() => false)) return;
  await look("certificate").catch(() => {});
  const web = await call("GET", `${S}/context`);
  await call("POST", `${S}/context`, { name: "NATIVE_APP" });
  // Safari takes a real touch only: the page's own link, then a window that asks once more.
  const find = (name) => call("POST", `${S}/elements`, { using: "xpath", value: `//*[@label='${name}' or @name='${name}']` }).catch(() => []);
  const [details] = await find("Show Details");
  if (details) await call("POST", `${S}/element/${details[ELEMENT]}/click`, {}).catch((e) => console.log("details:", e.message));
  await pause(1_500);
  const [link] = await find("visit this website");
  if (link) {
    // The link runs over two lines, and the middle of its box is on neither word.
    const r = await call("GET", `${S}/element/${link[ELEMENT]}/rect`);
    console.log("link:", JSON.stringify(r));
    for (const [x, y] of [[r.x + r.width - 12, r.y + 9], [r.x + 12, r.y + r.height - 9]]) {
      await touchAt(x, y);
      await pause(2_000);
      const [visit] = await find("Visit Website");
      if (!visit) continue;
      await call("POST", `${S}/element/${visit[ELEMENT]}/click`, {}).catch((e) => console.log("visit:", e.message));
      break;
    }
  }
  await pause(3_000);
  const source = await call("GET", `${S}/source`).catch(() => "");
  console.log("on screen:", [...new Set([...source.matchAll(/ label="([^"]{2,80})"/g)].map((m) => m[1]))].join(" | ").slice(0, 900));
  await call("POST", `${S}/context`, { name: web });
  await pause(3_000);
  await call("GET", `${S}/screenshot`).then((p) => fs.writeFileSync(`${OUT}/00-after-the-link.png`, Buffer.from(p, "base64")));
  await go("/order-journey-demo").catch(() => {});
  await look("after-the-certificate");
  await seen("[data-testid]");
}

const buyer = `אורחת ${Date.now()}`;
let step = "open the site";
try {
  await go("/order-journey-demo");
  await pause(3_000);
  await trustOwnCertificate();
  await js("localStorage.setItem('cookieConsent', 'essential')");
  await go("/order-journey-demo");

  step = "fill the cart";
  await tap(at("order-add"));
  await seen(at("order-bar-open"));
  await look("business-page");
  await tap(at("order-bar-open"));
  await seen(at("order-sheet"));
  await pause(2_500); // the price arrives
  await look("order-sheet");

  if (process.env.LABEL_PROBE) {
    const css = {
      asis: "", asis2: "", still: "transition: none !important", clear: "opacity: 1 !important; transition: none !important",
      wide: "", flat: "transform: none !important; will-change: auto !important; transition: none !important",
    };
    for (const [name, rule] of Object.entries(css)) {
      await go("/order-journey-demo");
      await js("document.head.insertAdjacentHTML('beforeend', arguments[0])", `<style>${at("order-sheet-send")} { ${rule} } ${name === "wide" ? `${at("order-sheet-send")} > span { width: 100% }` : ""}</style>`);
      if (!(await js(`return !!document.querySelector('${at("order-bar-open")}')?.getClientRects().length`))) await tap(at("order-add"));
      await tap(at("order-bar-open"));
      await seen(at("order-sheet"));
      await pause(2_500);
      await look(`label-${name}`);
    }
  }

  step = "pick a day and a time";
  await js(`[...document.querySelectorAll('[data-testid="order-sheet-day"] [role=radio]:not([disabled])')][2].click()`);
  await tap(`${at("order-sheet-slot")} [role=radio]`);
  await look("time-picked");

  step = "name, phone and code";
  await type(at("order-sheet-name"), buyer);
  await type(at("order-sheet-phone"), PHONE_NUMBER);
  await look("typing");
  await finger(at("order-sheet-send-code"));
  await pause(2_500);
  await look("code-sent");
  await type(at("order-sheet-code"), "246810");
  await pause(1_500);
  await look("before-send");

  step = "send the order";
  await tap(at("order-sheet-send"));
  await until("the order page", "return /\\/order\\/[0-9a-f-]{36}/.test(location.pathname)");
  await seen(at("order-status"));
  await look("order-sent");
  const order = await js("return location.pathname + location.search + location.hash");

  step = "the owner signs in";
  await go("/login");
  await type(at("login-email"), "order-owner@example.com");
  await type(at("login-password"), DEMO_OWNER_PASSWORD);
  await look("login");
  await tap(at("login-submit"));
  await until("signed in", "return !location.pathname.endsWith('/login') && !!localStorage.getItem('token')");
  await look("signed-in");

  step = "the owner confirms";
  await go("/producer/dashboard/orders?tab=orders");
  await until("the order on the board", "return document.body.innerText.includes(arguments[0])", buyer);
  await look("board");
  const mine = `const c = [...document.querySelectorAll('[data-testid="order-card"]')].find((e) => e.innerText.includes(arguments[0]));`;
  // Another order may hold the open card, and past five the rest are folded.
  await js(`document.querySelector('[data-testid="orders-waiting-all"][aria-expanded="false"]')?.click()`);
  await js(`[...document.querySelectorAll('[data-testid="orders-waiting-row"]')].find((e) => e.innerText.includes(arguments[0]))?.click()`, buyer);
  await until("the confirm button", `${mine} return !!c?.querySelector('[data-testid="order-action-confirm"]')`, buyer);
  await look("order-open");
  await js(`${mine} c.querySelector('[data-testid="order-action-confirm"]').click()`, buyer);
  await look("confirmed-message");
  await until("it left the waiting list", `return !document.querySelector('[data-testid="orders-waiting"]')?.innerText.includes(arguments[0])`, buyer);
  await tap(at("orders-tab-confirmed"));
  await until("it is confirmed", `${mine} return c?.dataset.status === "confirmed"`, buyer);
  await look("confirmed-tab");

  step = "save something";
  await go("/producer/dashboard/edit#faq");
  await seen(at("faq-card"));
  await look("edit");
  await js("document.querySelector('[data-testid=\"faq-add\"]')?.click()"); // open already when she has none
  await type(at("faq-question"), `אפשר לבוא עם ילדים? ${Date.now() % 1000}`);
  await type(at("faq-answer"), "כן, בשמחה.");
  await look("question-typed");
  await tap(at("faq-save"));
  await seen(at("faq-saved"));
  await look("question-saved");

  step = "the owner's screens";
  for (const [name, path] of [
    ["dashboard", "/producer/dashboard"], ["products", "/producer/dashboard/edit?group=products"],
    ["insights", "/producer/dashboard/insights"], ["billing", "/producer/dashboard/billing"],
    ["share", "/producer/dashboard/share"], ["tools", "/producer/dashboard/tools"],
  ]) {
    await go(path);
    await seen("main h1, main h2");
    await look(name);
  }

  step = "the buyer cancels";
  await go(order);
  await tap(at("order-cancel"));
  await seen(at("order-cancel-confirm"));
  await look("cancel-question");
  await tap(at("order-cancel-confirm"));
  await until("cancelled", `return document.querySelector('[data-testid="order-status"]')?.dataset.status === "cancelled"`);
  await look("cancelled");
} catch (error) {
  problems.push(`stopped at «${step}»: ${error.message}`);
  await look("stopped").catch(() => {});
  console.log("messages:", await js("return [...document.querySelectorAll('[role=alert], [role=status]')].map((e) => e.innerText.trim()).filter(Boolean).join(' | ')").catch(() => ""));
} finally {
  await call("DELETE", S).catch(() => {});
}
fs.writeFileSync(`${OUT}/problems.txt`, problems.join("\n"));
for (const p of problems) console.log(`::error::${p}`);
console.log(`${shots} pictures, ${problems.length} problems`);
process.exitCode = problems.length ? 1 : 0;
