/**
 * docs/DESIGN.md «A load error offers «נסו שוב»»: a file that shows a
 * «לא הצלחנו לטעון» message has a retry in it.
 *
 * A text search over the source, because the rule is about every screen there
 * is and the next one written. It starts from the messages themselves: a new
 * string of that kind is watched the day it is added. What it cannot see: a
 * file with two load errors where only one offers a retry, and a key held in
 * a constant. The behaviour itself is tested in LoadRetry.test.jsx.
 *
 * The second search starts from the reads: a card may say «אירעה שגיאה, נסו
 * שוב» with no button, which names no load (MEH-4467, 29/12/2026: five cards,
 * and an edit page that kept its grey placeholder for good). It does not see a
 * failure stored as «no data» (`.catch(() => setX(null))`), nor a read through
 * a helper: HomepageMiniMap, PrintKit and EditHubNav test their own.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

const ROOT = path.resolve(__dirname, "..");
const LOAD_ERROR = /לא הצלחנו לטעון|לא נטענ|טעינת .*נכשלה|החיפוש לא הצליח|הבדיקה לא הצליחה|שגיאה בטעינ/;
const RETRY = /onRetry=|\bt\w*\("[\w.]*retry\w*"\)/;
const REFRESH = /רענ/;

/** Files that show such a message with no retry of their own: file → why. */
const NO_RETRY = {
  "components/Lightbox.jsx": "one photo that did not arrive, the next one is a tap away",
  "app/[locale]/order/handover/HandoverListClient.jsx": "its button says \"refresh\", as on the list itself",
  "app/[locale]/admin/AdminLayoutClient.jsx": "a mark next to a count in the menu; the home screen under it has the retry",
  "app/[locale]/map/state/useProducersFeed.js": "a toast; the list beside the map has the retry",
};

/** Files whose failed read sets an error state with no retry of its own: file → why. */
const READS_WITHOUT_RETRY = {
  "components/ProducerUpdatesButton.jsx": "a heart-row button that stays disabled; no sentence is shown",
  "components/admin/AdminCatalogPlatform.jsx": "an extra line that is left out",
  "components/producer/MonthValueLine.jsx": "an extra line that is left out",
  "components/CitiesAutocomplete.jsx": "a search box: typing asks again",
  "components/dashboard/google-profile/GoogleProfileCheck.jsx": "read by a press; the same button asks again",
  "components/dashboard/google-profile/GoogleProfileLink.jsx": "read by a press; the same button asks again",
};

const SETS_ERROR = /\bset\w*(?:Error|Failed)\(/;
/** Every place `mark` ends in `src`. */
const ends = (src, mark) => [...src.matchAll(mark)].map((m) => m.index + m[0].length);
/** `size` letters from `at`, up to the first `stop`. */
const reach = (src, at, size, stop) => src.slice(at, at + size).split(stop, 1)[0];

/** A read whose own .catch sets an error state, up to the next request or function. */
const failedRead = (src) =>
  ends(src, /\bapi\s*\.get\(/g).some((at) => {
    const call = reach(src, at, 1200, /\bapi\s*\.(?:get|post|put|patch|delete)\(/);
    return ends(call, /\.catch\(/g).some((end) => SETS_ERROR.test(reach(src, at + end, 500, /\bapi\s*\.|\bconst /)));
  });
/** The same, written with try and catch. */
const failedTry = (src) =>
  ends(src, /\btry\s*\{/g).some((at) => {
    const body = src.slice(at).split(/\bcatch\b/, 1)[0];
    if (!/\bapi\s*\.get\(/.test(body) || /\bapi\s*\.(?:post|put|patch|delete)\(/.test(body)) return false;
    return SETS_ERROR.test(reach(src, src.indexOf("{", at + body.length) + 1, 400, /\bconst /));
  });
const noComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
const deadEnd = (raw) => {
  const src = noComments(raw);
  return (failedRead(src) || failedTry(src)) && !/retry/i.test(src);
};

/** @param {any} node @param {string[]} at @param {[string, string][]} out */
function loadErrors(node, at = [], out = []) {
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === "string") {
      if (LOAD_ERROR.test(value)) out.push([[...at, key].join("."), value]);
    } else if (value && typeof value === "object" && !Array.isArray(value)) loadErrors(value, [...at, key], out);
  }
  return out;
}

/** @param {string} dir @param {string[]} out */
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.[jt]sx?$/.test(e.name)) out.push(p);
  }
  return out;
}

const words = new Map();
/** The quoted keys in a source, read once. @param {string} src @returns {Set<string>} */
function quoted(src) {
  if (!words.has(src)) words.set(src, new Set(Array.from(src.matchAll(/"([\w.-]+)(?=")/g), (m) => m[1])));
  return words.get(src);
}

/** Does this source show the message `key`? Namespace + the rest of the key, or the whole key. */
function shows(src, key) {
  const parts = key.split(".");
  for (let n = 1; n <= parts.length; n += 1) {
    const ns = parts.slice(0, -n).join(".");
    const rest = parts.slice(-n).join(".");
    if (!quoted(src).has(rest)) continue; // the pattern below needs it too, and searches the whole file
    if ((!ns || src.includes(`useTranslations("${ns}")`)) && new RegExp(`\\bt\\w*\\([^()\\n]*"${rest}"`).test(src)) return true;
  }
  return false;
}

const errors = loadErrors(he);
const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d)))
  .map((p) => ({ rel: path.relative(ROOT, p).split(path.sep).join("/"), src: fs.readFileSync(p, "utf8") }));
const missing = files.filter((f) => !RETRY.test(f.src) && errors.some(([key]) => shows(f.src, key))).map((f) => f.rel);

describe("LoadRetryGuard", () => {
  it("self-test: finds the messages, and who shows them", () => {
    expect(errors.length).toBeGreaterThan(25);
    const src = 'const t = useTranslations("dashboard.producer.video"); <p>{t("load_error")}</p>';
    expect(shows(src, "dashboard.producer.video.load_error")).toBe(true);
    expect(shows(src, "dashboard.producer.staff.load_error")).toBe(false);
    expect(RETRY.test(src)).toBe(false);
    expect(files.filter((f) => errors.some(([key]) => shows(f.src, key))).length).toBeGreaterThan(25);
  });

  it("every screen that shows a load error offers «נסו שוב»", () => {
    expect(missing.filter((rel) => !(rel in NO_RETRY)), "use ui/ListLoadError with onRetry, see docs/DESIGN.md").toEqual([]);
  });

  it("no stale line in NO_RETRY", () => {
    expect(Object.keys(NO_RETRY).filter((rel) => !missing.includes(rel))).toEqual([]);
  });

  it("no load error sends the reader to refresh the page: the button does it", () => {
    expect(errors.filter(([, text]) => REFRESH.test(text))).toEqual([]);
    const read = (key) => key.split(".").reduce((o, k) => o[k], en);
    expect(errors.filter(([key]) => /refresh/i.test(read(key)))).toEqual([]);
  });

  const deadReads = files.filter((f) => deadEnd(f.src)).map((f) => f.rel);

  it("a read that failed into an error state offers «נסו שוב»", () => {
    expect(deadReads.filter((rel) => !(rel in READS_WITHOUT_RETRY)), "use ui/ListLoadError with onRetry, see docs/DESIGN.md").toEqual([]);
    expect(Object.keys(READS_WITHOUT_RETRY).filter((rel) => !deadReads.includes(rel)), "stale lines").toEqual([]);
  });

  it("knows the fault when it sees it", () => {
    const read1 = 'api.get("/producers/me/catalog-connections").then((r) => setX(r.data)).catch(() => alive && setFailed(true));';
    expect(deadEnd(read1)).toBe(true);
    expect(deadEnd(`${read1} <ListLoadError onRetry={again} />`)).toBe(false);
    expect(deadEnd(`${read1} // retry some day`)).toBe(true);
    expect(deadEnd('try { const r = await api.get("/producers/me/catalog-connections"); setX(r.data); } catch { setLoadError(true); }')).toBe(true);
    expect(deadEnd('api.get("/producers/me/catalog-connections").then(setX); api.post("/reports/review").catch(() => setError("no"));')).toBe(false);
  });
});
