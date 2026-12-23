/**
 * MEH-4141 — the extension side of «add to an existing draft», run in jsdom
 * with a stubbed `chrome`: the button's menu in content.js (0 / 1 / many
 * remembered drafts × open / closed) and the per-site draft memory in
 * background.js.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// content.js is a classic content script that runs on load; each case runs a
// fresh copy of its source (an ES import would be cached after the first).
const CONTENT_SRC = readFileSync(resolve(__dirname, "../../extensions/add-to-mehamakor/content.js"), "utf8");

const ID_A = "0b6f2a4e-5d1c-4a8e-9f3b-2c7d1e0a9b84";
const ID_B = "1c7f3b5f-6e2d-4b9f-8a4c-3d8e2f1b0c95";
const PROD = "https://mehamakor.co.il";
const STAGING = "https://staging.mehamakor.co.il";
const flush = () => new Promise((r) => setTimeout(r, 0));

/** @type {any} */
let REAL;
beforeAll(async () => {
  await import("../../extensions/add-to-mehamakor/reader.js");
  REAL = globalThis.MehamakorReader;
});

describe("content.js — the button's menu", () => {
  /** @type {any[]} */
  let drafts;
  /** @type {any} */
  let opened;

  beforeEach(async () => {
    document.body.innerHTML = "";
    drafts = [];
    opened = [];
    globalThis.chrome = /** @type {any} */ ({
      storage: { sync: { get: (_d, cb) => cb({ target: "production" }) } },
      runtime: { sendMessage: vi.fn(async (m) => (m.type === "list-drafts" ? drafts : "")) },
    });
    vi.spyOn(window, "open").mockImplementation((url) => {
      opened.push(url);
      return null;
    });
    // The real reader, on a page that counts as an Instagram profile.
    globalThis.MehamakorReader = {
      ...REAL,
      pageKind: () => "instagram",
      instagramHandle: () => "dvash_harama",
      readPage: () => ({ v: 1, source: "instagram", name: "דבש" }),
    };
    new Function(CONTENT_SRC)();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.MehamakorReader = REAL;
  });

  const button = () => /** @type {HTMLButtonElement} */ (document.getElementById("mehamakor-add-button"));
  const menu = () => document.getElementById("mehamakor-add-menu");
  const items = () => [...(menu()?.querySelectorAll("button") || [])].map((b) => b.textContent);
  const click = async (el) => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();
    await flush();
  };

  it("0 drafts: no menu, the click opens a new form", async () => {
    await click(button());
    expect(menu()).toBeNull();
    expect(opened.at(-1)).toMatch(new RegExp(`^${PROD}/admin/producers/new#import=`));
  });

  it("1 draft: the click opens the menu; choosing the draft opens its edit page", async () => {
    drafts = [{ id: ID_A, name: "מיכליש", instagram: "", origin: PROD, at: 1 }];
    await click(button());
    expect(items()).toEqual(["טיוטה חדשה", "הוספה לטיוטה: מיכליש"]);
    expect(opened).toEqual([]);
    await click(menu().querySelectorAll("button")[1]);
    expect(menu()).toBeNull();
    expect(opened.at(-1)).toMatch(new RegExp(`^${PROD}/admin/producers/${ID_A}/edit#import=`));
  });

  it("many drafts: the matching Instagram first; a second click, Escape or a click outside closes it", async () => {
    drafts = [
      { id: ID_A, name: "אחר", instagram: "", origin: PROD, at: 9 },
      { id: ID_B, name: "דבש", instagram: "https://www.instagram.com/dvash_harama/", origin: PROD, at: 1 },
      { id: ID_A.replace("0b", "4f"), name: "בstaging", instagram: "", origin: STAGING, at: 10 },
    ];
    await click(button());
    expect(items()).toEqual(["טיוטה חדשה", "הוספה לטיוטה: דבש", "הוספה לטיוטה: אחר"]);
    await click(button());
    expect(menu()).toBeNull();
    await click(button());
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(menu()).toBeNull();
    await click(button());
    await click(document.body);
    expect(menu()).toBeNull();
    expect(opened).toEqual([]);
  });

  // MEH-3611: a live business without a logo is offered for its logo only.
  it("a live business without a logo is named «הוספת לוגו», and opens its edit page", async () => {
    drafts = [{ id: ID_A, name: "דבש הרמה", instagram: "", origin: PROD, at: 1, live: true }];
    await click(button());
    expect(items()).toEqual(["טיוטה חדשה", "הוספת לוגו: דבש הרמה"]);
    await click(menu().querySelectorAll("button")[1]);
    expect(opened.at(-1)).toMatch(new RegExp(`^${PROD}/admin/producers/${ID_A}/edit#import=`));
  });

  it("«טיוטה חדשה» in the menu opens a new form", async () => {
    drafts = [{ id: ID_A, name: "מיכליש", instagram: "", origin: PROD, at: 1 }];
    await click(button());
    await click(menu().querySelectorAll("button")[0]);
    expect(opened.at(-1)).toMatch(new RegExp(`^${PROD}/admin/producers/new#import=`));
  });
});

describe("background.js — remembered drafts", () => {
  /** @type {Record<string, any>} */
  let store;
  /** @type {Array<(msg: any, sender: any, reply: (v: any) => void) => boolean>} */
  let listeners;
  const send = (msg, sender) =>
    new Promise((resolve) => {
      const handled = listeners.map((l) => l(msg, sender, resolve));
      if (!handled.some(Boolean)) resolve("unhandled");
    });

  beforeAll(async () => {
    store = {};
    listeners = [];
    globalThis.chrome = /** @type {any} */ ({
      runtime: { onMessage: { addListener: (l) => listeners.push(l) } },
      storage: {
        local: {
          get: async (keys) => (typeof keys === "object" && keys ? { ...keys, ...store } : { ...store }),
          set: async (obj) => Object.assign(store, obj),
          remove: async () => {},
        },
      },
    });
    await import("../../extensions/add-to-mehamakor/background.js");
  });

  // MEH-4431: chrome.storage.local is this one object for the whole describe,
  // so the drafts one case remembered were still there for the next. Each case
  // starts with nothing stored (the stub reads `store` at call time).
  beforeEach(() => {
    store = {};
  });

  const id = (i) => `${String(i).padStart(8, "0")}-0000-4000-8000-000000000000`;
  // Seven production drafts, p1 … p7: one more than the background keeps.
  const rememberP1toP7 = async () => {
    for (let i = 1; i <= 7; i++) await send({ type: "remember-draft", id: id(i), name: `p${i}` }, { origin: PROD });
  };

  it("keeps the last 6 per site; staging never pushes out production", async () => {
    await rememberP1toP7();
    for (let i = 11; i <= 17; i++) await send({ type: "remember-draft", id: id(i), name: `s${i}` }, { origin: STAGING });
    const list = /** @type {any[]} */ (await send({ type: "list-drafts" }, {}));
    expect(list.filter((d) => d.origin === PROD).map((d) => d.name)).toEqual(["p7", "p6", "p5", "p4", "p3", "p2"]);
    expect(list.filter((d) => d.origin === STAGING)).toHaveLength(6);
  });

  it("re-opening a draft moves it to the front, once", async () => {
    await rememberP1toP7();
    await send({ type: "remember-draft", id: id(3), name: "p3" }, { origin: PROD });
    const list = /** @type {any[]} */ (await send({ type: "list-drafts" }, {}));
    expect(list.filter((d) => d.origin === PROD).map((d) => d.name)).toEqual(["p3", "p7", "p6", "p5", "p4", "p2"]);
  });

  it("remembers whether the page was a live business (logo only); anything but true is a draft", async () => {
    await send({ type: "remember-draft", id: id(40), name: "live", live: true }, { origin: PROD });
    await send({ type: "remember-draft", id: id(41), name: "draft", live: "yes" }, { origin: PROD });
    const list = /** @type {any[]} */ (await send({ type: "list-drafts" }, {}));
    expect(list.find((d) => d.name === "live")?.live).toBe(true);
    expect(list.find((d) => d.name === "draft")?.live).toBe(false);
  });

  it("a draft opened on the admin address is offered with the main site's drafts (MEH-4467)", async () => {
    await send({ type: "remember-draft", id: id(50), name: "a" }, { origin: "https://admin.mehamakor.co.il" });
    const list = /** @type {any[]} */ (await send({ type: "list-drafts" }, {}));
    expect(list.map((d) => [d.name, d.origin])).toEqual([["a", PROD]]);
  });

  it("another site, or an id that is not a UUID, is not remembered", async () => {
    expect(await send({ type: "remember-draft", id: id(99), name: "x" }, { origin: "https://evil.example" })).toBe("unhandled");
    expect(await send({ type: "remember-draft", id: "12", name: "x" }, { origin: PROD })).toBe("unhandled");
    const list = /** @type {any[]} */ (await send({ type: "list-drafts" }, {}));
    expect(list.some((d) => d.name === "x")).toBe(false);
  });
});
