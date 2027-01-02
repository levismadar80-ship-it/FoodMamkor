import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { LIST, findTwins, readList, readScreen, readSite } from "../../scripts/qa/screen-twins.mjs";

/** @param {Record<string, string>} files @param {any} [messages] */
const twinsOf = (files, messages = {}) =>
  findTwins(Object.entries(files).map(([file, jsx]) => readScreen(file, `const t = useTranslations("x"); export default () => ${jsx};`, { x: messages })));

describe("screen-twins (MEH-4821)", () => {
  // The two copies of 01/01/2027 that passed every check.
  it("finds the same link in another size, whatever the part is called", () => {
    const messages = { order: "הערה להזמנה", signup: "הערה לבית העסק" };
    const order = '<Pressable className="text-sm text-link">{t("order")}</Pressable>';
    const [twin, ...rest] = twinsOf({ "OrderNote.jsx": order, "Renamed.jsx": '<Pressable className="text-base text-link">{t("signup")}</Pressable>' }, messages);
    expect(twin).toMatchObject({ kind: "look", key: "הערה (text)", count: 2 });
    expect(rest).toEqual([]);
    expect(twinsOf({ "OrderNote.jsx": order, "Signup.jsx": order.replace("order", "signup") }, messages)).toEqual([]);
  });

  it("finds two headings that say nearly the same in two files", () => {
    const messages = { a: "כך זה ייראה ללקוחות", b: "ככה זה ייראה בחנות שלכם", c: "שעות פתיחה" };
    const heading = (/** @type {string} */ key) => `<h3>{t("${key}")}</h3>`;
    expect(twinsOf({ "A.jsx": heading("a"), "B.jsx": heading("b"), "C.jsx": heading("c") }, messages)).toMatchObject([
      { kind: "heading", key: `${messages.a} = ${messages.b}` },
    ]);
    expect(twinsOf({ "A.jsx": heading("a"), "B.jsx": heading("a") }, messages)).toEqual([]);
  });

  it("finds the same block in two files when only its place on the screen differs", () => {
    const block = (/** @type {string} */ place) =>
      `<div className="${place} rounded-xl border bg-surface"><Icon className="text-primary" /><p className="text-sm text-fg-muted">a</p></div>`;
    expect(twinsOf({ "A.jsx": block("mt-4 p-3"), "B.jsx": block("mb-2 p-4") })).toMatchObject([{ kind: "block", key: "A.jsx = B.jsx", count: 1 }]);
    expect(twinsOf({ "A.jsx": block("mt-4"), "B.jsx": '<Shared className="mt-4" />' })).toEqual([]);
  });

  it("holds every twin on the site to scripts/checks/screen-twins.tsv", () => {
    const site = findTwins(readSite());
    expect(site.length).toBeGreaterThan(0);
    const rows = readList(readFileSync(LIST, "utf8"));
    const listed = new Map(rows.map((r) => [`${r.kind} ${r.key}`, r]));
    const grew = site
      .filter((t) => t.count > (listed.get(`${t.kind} ${t.key}`)?.count ?? 0))
      .map((t) => `${t.kind} ${t.key}: ${t.where.join(" | ")}`);
    expect(grew, "a part was built a second time: use the one that exists, or if the two are meant to differ run `node scripts/qa/screen-twins.mjs --write` and write the reason in the row").toEqual([]);
    expect(rows.filter((r) => !/\S.*\. Re-check: (0[1-9]|1[0-2])\/20\d\d$/.test(r.reason) || /stood before/.test(r.reason)).map((r) => r.key),
      "a row needs its reason, looked up and not guessed, and the month to look at it again: «… . Re-check: 07/2027»").toEqual([]);
    const now = new Map(site.map((t) => [`${t.kind} ${t.key}`, t.count]));
    expect(rows.filter((r) => (now.get(`${r.kind} ${r.key}`) ?? 0) < r.count).map((r) => r.key), "a stale row, fewer twins than it says: run `node scripts/qa/screen-twins.mjs --write`").toEqual([]);
  }, 60_000); // reads the whole site; 5 s was not enough on a busy CI machine
});
