// MEH-4821: a closed list is typed once. See scripts/qa/similar-lists.mjs.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { LIST, findSimilar, readLists, readRepo } from "../../scripts/qa/similar-lists.mjs";
import { readList } from "../../scripts/qa/screen-twins.mjs";

/** @param {Record<string, string>} files @returns {[string, string][]} what was found, as [kind, key] */
const similarIn = (files) => findSimilar(Object.entries(files).flatMap(([file, source]) => readLists(file, source))).map((s) => [s.kind, s.key]);
const OPEN = 'const OPEN = ["pending", "confirmed", "ready", "on_the_way"];';

describe("similar-lists (MEH-4821)", () => {
  it("finds the same list under another name, in another order and another form", () => {
    for (const copy of [
      'const SHOWN = new Set(["ready", "pending", "on_the_way", "confirmed"]);',
      'const TABS = [{ key: "pending" }, { key: "confirmed" }, { key: "ready" }, { key: "on_the_way" }];',
      'const TABS = [["pending", 1], ["confirmed", 2], ["ready", 3], ["on_the_way", 4]];',
      'const ok = ["pending", "confirmed", "ready", "on_the_way"].includes(status);',
    ]) expect(similarIn({ "a.js": OPEN, "b.js": copy }).map(([kind]) => kind), copy).toEqual(["same", "same"]);
  });

  it("finds a copy that lost or gained a value, a map's keys included", () => {
    expect(similarIn({ "a.js": OPEN, "b.js": 'const SEEN = ["pending", "confirmed", "ready", "on_the_way", "handed"];' })).toEqual([["near", "a.js OPEN"], ["near", "b.js SEEN"]]);
    expect(similarIn({ "a.js": OPEN, "b.js": "const TONE = { pending: 1, confirmed: 2, ready: 3, on_the_way: 4, lost: 5 };" })).toEqual([["near", "a.js OPEN"], ["near", "b.js TONE"]]);
  });

  it("passes what is not a second copy", () => {
    for (const other of [
      'import { OPEN } from "./a"; const SEEN = [...OPEN, "handed"];',
      "const TONE = { pending: 1, confirmed: 2, ready: 3, on_the_way: 4 };",
      'const OTHER = ["pending", "confirmed", "declined", "cancelled"];',
    ]) expect(similarIn({ "a.js": OPEN, "b.js": other }), other).toEqual([]);
    const week = 'const DAYS = ["sunday", "monday", "tuesday", "wednesday"];';
    const short = 'const SIZES = ["low", "medium", "high"];';
    const numbered = 'const PARTS = ["s1", "s2", "s3", "s4"];';
    for (const list of [week, short, numbered]) expect(similarIn({ "a.js": list, "b.js": list }), list).toEqual([]);
  });

  it("reads the server's tuples, sets, Literals, Enums and constant maps", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lists-"));
    try {
      const file = path.join(dir, "models.py");
      writeFileSync(file, `
A = ("a1x", "b")
B = frozenset({"c", "d"})
C = Literal["e", "f"]
D: dict[str, str] = {"g": "x", "h": "y"}
class E(str, Enum):
    ONE = "i"
ROWS = [("j", "k"), ("l", "m")]
def f():
    shape = {"n": 1, "o": 2}
    return x in ("p", "q")
`);
      const out = JSON.parse(execFileSync("python3", [path.resolve("../scripts/qa/python_lists.py")], { input: file, encoding: "utf8" }));
      expect(Object.fromEntries(out.map((/** @type {any} */ r) => [r.name, r.values.sort()]))).toEqual({ A: ["a1x", "b"], B: ["c", "d"], C: ["e", "f"], D: ["g", "h"], E: ["i"], "": ["p", "q"] });
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("holds every similar list to scripts/checks/similar-lists.tsv", () => {
    const lists = readRepo();
    expect(lists.filter((l) => l.file.startsWith("frontend/")).length).toBeGreaterThan(300);
    expect(lists.filter((l) => l.file.startsWith("backend/")).length).toBeGreaterThan(300);
    const similar = findSimilar(lists);
    const rows = readList(readFileSync(LIST, "utf8"));
    const listed = new Map(rows.map((r) => [`${r.kind} ${r.key}`, r.count]));
    const grew = similar
      .filter((s) => s.count > (listed.get(`${s.kind} ${s.key}`) ?? 0))
      .map((s) => `${s.kind} ${s.key}: ${s.where.join(" | ")}`);
    expect(grew, "a list that already exists: import it, or build from it ([...OPEN, \"x\"]). If the two are meant to differ run `node scripts/qa/similar-lists.mjs --write` and write the reason in the row").toEqual([]);
    expect(rows.filter((r) => !r.reason).map((r) => r.key), "a row needs its reason").toEqual([]);
    const now = new Map(similar.map((s) => [`${s.kind} ${s.key}`, s.count]));
    expect(rows.filter((r) => (now.get(`${r.kind} ${r.key}`) ?? 0) < r.count).map((r) => r.key), "a stale row: run `node scripts/qa/similar-lists.mjs --write`").toEqual([]);
  }, 60_000); // reads every file of the site and the server
});
