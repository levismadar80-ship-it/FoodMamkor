/**
 * docs/DESIGN.md «A load error offers «נסו שוב»»: a file that shows a
 * «לא הצלחנו לטעון» message has a retry in it.
 *
 * A text search over the source, because the rule is about every screen there
 * is and the next one written. It starts from the messages themselves: a new
 * string of that kind is watched the day it is added. What it cannot see: a
 * file with two load errors where only one offers a retry, and a key held in
 * a constant. The behaviour itself is tested in LoadRetry.test.jsx.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

const ROOT = path.resolve(__dirname, "..");
const LOAD_ERROR = /לא הצלחנו לטעון|לא נטענ|טעינת .*נכשלה|החיפוש לא הצליח/;
const RETRY = /onRetry=|\bt\w*\("[\w.]*retry\w*"\)/;
const REFRESH = /רענ/;

/** Files that show such a message with no retry of their own: file → why. */
const NO_RETRY = {
  "components/HomepageMiniMap.jsx": "offers the list of businesses instead of the map",
  "components/Lightbox.jsx": "one photo that did not arrive, the next one is a tap away",
  "app/[locale]/order/handover/HandoverListClient.jsx": "its button says «refresh», as on the list itself",
  "components/dashboard/RescueScheduleStrip.jsx": "the message follows a save; the button that saves is still there",
  "app/[locale]/map/state/useProducersFeed.js": "a toast; the list beside the map has the retry",
};

/** The admin pages are a card of their own. */
const isAdmin = (s) => /(^|\/)admin(\/|\.)|^admin\./.test(s);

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

/** Does this source show the message `key`? Namespace + the rest of the key, or the whole key. */
function shows(src, key) {
  const parts = key.split(".");
  for (let n = 1; n <= parts.length; n += 1) {
    const ns = parts.slice(0, -n).join(".");
    const rest = parts.slice(-n).join(".");
    if ((!ns || src.includes(`useTranslations("${ns}")`)) && new RegExp(`\\bt\\w*\\([^()\\n]*"${rest}"`).test(src)) return true;
  }
  return false;
}

const errors = loadErrors(he).filter(([key]) => !isAdmin(key));
const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d)))
  .map((p) => ({ rel: path.relative(ROOT, p).split(path.sep).join("/"), src: fs.readFileSync(p, "utf8") }))
  .filter((f) => !isAdmin(f.rel));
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
    expect(loadErrors(he).length).toBeGreaterThan(errors.length);
    const read = (key) => key.split(".").reduce((o, k) => o[k], en);
    expect(errors.filter(([key]) => /refresh/i.test(read(key)))).toEqual([]);
  });
});
