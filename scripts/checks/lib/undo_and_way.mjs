#!/usr/bin/env node
/**
 * Module:   undo_and_way
 * Purpose:  Two rules for what a screen says after an action (docs/DESIGN.md):
 *           WAY   a toast that names a place on the site («במועדפים», «בהגדרות»)
 *                 carries an `action` that goes there.
 *           UNDO  a screen that removes something offers «ביטול» after it, or
 *                 asks before it when it can't be brought back.
 * Touches:  nothing. Reads frontend/{app,components,lib} and messages/he.json.
 * Does NOT: press anything, or judge that the action leads to the right place.
 * Blind spots: UNDO is per file: a second removal in a file that already offers
 *           undo or asks passes. A removal sent as PUT, PATCH or POST is not
 *           seen, and neither is a list kept only in a form before it is saved.
 *           WAY reads keys written out in the toast call; a text the server
 *           sent, a key built at run time and a line that is not a toast are
 *           not read.
 * Related:  scripts/checks/undo-and-way-guard.sh (the entry point) ·
 *           frontend/lib/offer-undo.js · frontend/components/ui/use-ask-first.jsx.
 * History:  MEH-3135 (26/12/2026: 5 messages and 8 removals).
 *
 * ESCAPES
 *   WAY: `guard-ok: <reason>` on the toast's line or the one above.
 *   UNDO: a row in JUDGED with the reason. A row that no longer matches a
 *   removal fails too, so the table can't outlive its reason.
 *
 * USAGE  node scripts/checks/lib/undo_and_way.mjs [--self-test] [root]
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SCAN_DIRS = ["frontend/app", "frontend/components", "frontend/lib"];
const SKIP_RE = /(__tests__|\.test\.|\.spec\.|\/generated\/|node_modules|\.next)/;
const EXT_RE = /\.(js|jsx|ts|tsx)$/;
const OK_RE = /guard-ok:\s*\S/;

/** «in the …»: where to look. «הוסר מהמועדפים» and «הוספנו לעגלה» say what happened,
 * and no link opens the browser's own settings. */
const PLACE_RE = /(?<![א-ת])ב(?:מועדפים|הגדרות(?! (?:הדפדפן|המכשיר|הטלפון))|תפריט|לוח הבקרה|אזור האישי|מסלול|סל(?![א-ת])|עגלה|הזמנות שלכם|עמוד [א-ת]+)/;

/** What offers an undo, or asks first. */
const HANDLED_RE = /\b(offerUndo|useHeartSave|useUndoDelete|useUndoRows|useAskFirst|ConfirmDialog)\b/;

/** Lists kept on the device: removing from them is no server call. */
const LOCAL_REMOVERS = ["removeRouteStop", "clearRoute", "forgetGuestFavorites"];

const ASKS = "asks first, in its own row or window";
const TOGGLE = "the same button turns it back on";
/** Removals looked at one by one on 26/12/2026 that need no undo. @type {Record<string, string>} */
const JUDGED = {
  "frontend/app/[locale]/admin/approvals/decisions.js": "sent only after its «ביטול» is gone (useUndoDelete in use-approval-queue.js)",
  "frontend/app/[locale]/admin/content/page.js": ASKS,
  "frontend/app/[locale]/admin/producers/use-admin-producers.js": ASKS,
  "frontend/app/[locale]/admin/reviews/page.jsx": ASKS,
  "frontend/app/[locale]/admin/users/page.js": ASKS,
  "frontend/app/[locale]/cart/CartBusinessCard.jsx": "has its own «ביטול» for a line (restoreCartLine), and asks before emptying",
  "frontend/app/[locale]/favorites/FavoritesShare.jsx": ASKS,
  "frontend/app/[locale]/favorites/GuestFavorites.jsx": "drops a business that left the site; nobody pressed a remove button here",
  "frontend/app/[locale]/group-buys/[id]/GroupBuyDetailClient.jsx": ASKS,
  "frontend/app/[locale]/map/components/VisitRoute.jsx": TOGGLE,
  "frontend/app/[locale]/map/state/useRouteRefresh.js": "drops a stop whose place closed, and says so",
  "frontend/app/[locale]/producer/dashboard/edit/cards/FaqCard.jsx": ASKS,
  "frontend/app/[locale]/producer/dashboard/edit/cards/VideoCard.jsx": ASKS,
  "frontend/app/[locale]/producer/dashboard/offer/PostsCard.jsx": ASKS,
  "frontend/components/CartReminderSetting.jsx": TOGGLE,
  "frontend/components/CatalogSync.jsx": ASKS,
  "frontend/components/ConnectedAiAppsCard.jsx": ASKS,
  "frontend/components/SearchProductCard.jsx": "a counter: «+» puts it back",
  "frontend/components/admin/AdminBusinessFaqsPanel.jsx": ASKS,
  "frontend/components/admin/AdminBusinessPostsPanel.jsx": ASKS,
  "frontend/components/admin/DraftProductsPanel.jsx": ASKS,
  "frontend/components/dashboard/RescueRoutineEditor.jsx": ASKS,
  "frontend/components/dashboard/RescueScheduleStrip.jsx": TOGGLE,
  "frontend/components/dashboard/RescueUpcomingDays.jsx": TOGGLE,
  "frontend/components/dashboard/options/OptionGroupEditor.jsx": ASKS,
  "frontend/components/dashboard/orders/OrdersPushRow.jsx": TOGGLE,
  "frontend/components/dashboard/orders/StaffLeave.jsx": ASKS,
  "frontend/components/public/OrderSheet.jsx": "empties the cart because the order was sent",
  "frontend/components/public/OrderSheetCartReminder.jsx": TOGGLE,
  "frontend/components/public/OrderSheetSlotAlert.jsx": TOGGLE,
};

/** Comments become spaces, so offsets and line numbers stay the same. */
function blankComments(text) {
  return text.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|(?<!:)\/\/[^\n]*/g, (m, str) =>
    str ? m : m.replace(/[^\n]/g, " "));
}

/** The offset just after the `)` that closes the `(` at `open`. */
function closeOf(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
    } else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i + 1;
  }
  return text.length;
}

/** @param {any} messages @param {string} key @returns {string | null} */
function textOf(messages, key) {
  const found = key.split(".").reduce((o, part) => (o && typeof o === "object" ? o[part] : undefined), messages);
  return typeof found === "string" ? found : null;
}

/** @returns {{line:number, says:string}[]} toasts that name a place and go nowhere */
export function namesPlaceOnly(source, messages) {
  const text = blankComments(source);
  const lines = source.split("\n");
  const spaces = [...text.matchAll(/\b(\w+)\s*=\s*useTranslations\(\s*(?:"([^"]*)")?\s*\)/g)].map((m) => ({ name: m[1], ns: m[2] ?? "" }));
  const out = [];
  for (const m of text.matchAll(/\bshowToast\s*\.\s*(?:success|info|error)\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const call = text.slice(open, closeOf(text, open));
    if (/\baction\b/.test(call)) continue;
    const line = text.slice(0, m.index).split("\n").length;
    if ([lines[line - 1], lines[line - 2]].some((l) => OK_RE.test(l || ""))) continue;
    const says = spaces.flatMap(({ name, ns }) =>
      [...call.matchAll(new RegExp(`\\b${name}\\s*\\(`, "g"))].flatMap((c) => {
        const at = c.index + c[0].length - 1;
        // Every quoted key inside, so `t(on ? "a" : "b")` is read both ways.
        return [...call.slice(at, closeOf(call, at)).matchAll(/"([\w.]+)"/g)].map(([, key]) => textOf(messages, ns ? `${ns}.${key}` : key));
      })).find((s) => s && PLACE_RE.test(s));
    if (says) out.push({ line, says });
  }
  return out;
}

/**
 * Names of exported lib functions that send a DELETE, themselves or through
 * another one (`setFavorite` calls `deleteFavorite`). Hooks are left out: a
 * hook that removes is the place that offers the undo.
 * @param {string[]} sources
 */
export function removersIn(sources) {
  const bodies = sources.flatMap((source) => {
    const text = blankComments(source);
    const heads = [...text.matchAll(/^(export\s+)?(?:async\s+)?(?:function|const)\s+(\w+)/gm)];
    return heads.map((h, i) => ({ name: h[2], open: Boolean(h[1]) && !/^use[A-Z]/.test(h[2]), body: text.slice(h.index + h[0].length, heads[i + 1]?.index) }));
  });
  /** @type {Set<string>} */
  const found = new Set();
  for (let size = -1; size !== found.size; ) {
    size = found.size;
    const sends = new RegExp(["\\bapi\\s*\\.delete\\s*\\(", ...[...found].map((n) => `\\b${n}\\s*\\(`)].join("|"));
    for (const { name, open, body } of bodies) if (open && sends.test(body)) found.add(name);
  }
  return [...found];
}

/** The line of the first removal nothing brings back, or 0. */
export function bareRemoval(source, removers) {
  const text = blankComments(source);
  if (HANDLED_RE.test(text)) return 0;
  const call = new RegExp(`\\bapi\\s*\\.delete\\s*\\(|(?<!function\\s)\\b(?:${[...LOCAL_REMOVERS, ...removers].join("|")})\\s*\\(`).exec(text);
  return call ? text.slice(0, call.index).split("\n").length : 0;
}

function walk(root, dir, out) {
  for (const name of readdirSync(join(root, dir))) {
    const rel = `${dir}/${name}`;
    if (SKIP_RE.test(rel)) continue;
    if (statSync(join(root, rel)).isDirectory()) walk(root, rel, out);
    else if (EXT_RE.test(name)) out.push(rel);
  }
  return out;
}

function selfTest() {
  const messages = { f: { saved: "נשמר. מחכה לכם במועדפים.", gone: "הוסר מהמועדפים", ok: "נשמר", denied: "אפשר לאשר בהגדרות הדפדפן." }, g: { saved: "נוצר" } };
  const t = 'const t = useTranslations("f");\n';
  const way = [
    ["names the favorites, no way there", `${t}showToast.success(t("saved"));`, 1],
    ["either of two texts names it", `${t}showToast.success(t(on ? "saved" : "ok"));`, 1],
    ["a whole key, no namespace", 'const t = useTranslations();\nshowToast.info(t("f.saved"), { id: "x" });', 1],
    ["a button goes there", `${t}showToast.success(t("saved"), { action: { label: t("ok"), href: "/favorites" } });`, 0],
    ["names no place", `${t}showToast.success(t("ok"));`, 0],
    ["says where it was removed from", `${t}showToast.info(t("gone"));`, 0],
    ["the browser's settings can't be linked", `${t}showToast.error(t("denied"));`, 0],
    ["the key belongs to another namespace", `${t}const tb = useTranslations("g");\nshowToast.success(tb("saved"));`, 0],
    ["only in a comment", `${t}// showToast.success(t("saved"));`, 0],
    ["an explained exception", `${t}// guard-ok: the page is already open\nshowToast.success(t("saved"));`, 0],
  ];
  for (const [name, source, want] of way) {
    const got = namesPlaceOnly(source, messages).length;
    if (got !== want) throw new Error(`self-test way «${name}»: ${got} finding(s), expected ${want}`);
  }
  const lib = 'export const dropIt = (id) => api.delete(`/a/${id}`);\nexport async function read() { return api.get("/a"); }\nexport function useRows() { api.delete("/a"); }';
  const removers = removersIn(["export function setIt(on) { return on ? read() : dropIt(1); }", lib]);
  if (removers.join() !== "dropIt,setIt") throw new Error(`self-test: removers «${removers}», expected «dropIt,setIt»`);
  const undo = [
    ["a bare DELETE", "\nawait api.delete(`/a/${id}`);", 2],
    ["a bare call of a lib remover", "await dropIt(id);", 1],
    ["through a lib function that calls the remover", "setIt(false);", 1],
    ["a list on the device", "clearRoute();", 1],
    ["offers undo", 'await api.delete("/a");\nofferUndo({ undo });', 0],
    ["asks first", 'const ask = useAskFirst();\nawait api.delete("/a");', 0],
    ["undo only in a comment", 'await api.delete("/a"); // no offerUndo here', 1],
    ["removes nothing", 'params.delete("q"); await api.get("/a");', 0],
  ];
  for (const [name, source, want] of undo) {
    const got = bareRemoval(source, removers);
    if (got !== want) throw new Error(`self-test undo «${name}»: line ${got}, expected ${want}`);
  }
  console.log(`undo-and-way: self-test ok (${way.length + undo.length + 1} cases)`);
}

if (process.argv.includes("--self-test")) selfTest();
else {
  const root = process.argv[2] ?? ".";
  const messages = JSON.parse(readFileSync(join(root, "frontend/messages/he.json"), "utf8"));
  const files = SCAN_DIRS.flatMap((d) => walk(root, d, [])).map((f) => ({ f, source: readFileSync(join(root, f), "utf8") }));
  if (files.length < 100) { console.error(`undo-and-way: only ${files.length} files scanned, the result is void`); process.exit(1); }
  const removers = removersIn(files.filter(({ f }) => f.startsWith("frontend/lib/")).map(({ source }) => source));
  const problems = [];
  const bare = new Set();
  for (const { f, source } of files) {
    for (const { line, says } of namesPlaceOnly(source, messages)) {
      problems.push(`${f}:${line}: the message «${says}» names a place with no way there. Give the toast an action with an href (see lib/use-heart-save.jsx).`);
    }
    // A lib file that only sends the request: the screen that calls it is read instead.
    const line = f.startsWith("frontend/lib/") ? 0 : bareRemoval(source, removers);
    if (!line) continue;
    bare.add(f);
    if (!JUDGED[f]) problems.push(`${f}:${line}: removes something with no «ביטול» after it and no question before it. Use offerUndo (lib/offer-undo.js); if it can't be brought back, useAskFirst.`);
  }
  for (const f of Object.keys(JUDGED)) {
    if (!bare.has(f)) problems.push(`${f}: has a row in JUDGED but ${existsSync(join(root, f)) ? "no removal that needs one" : "no such file"}. Delete the row.`);
  }
  for (const p of problems) console.error(p);
  console.log(`undo-and-way: ${files.length} files, ${problems.length} finding(s)`);
  process.exit(problems.length ? 1 : 0);
}
