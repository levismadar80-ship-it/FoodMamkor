import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LIST, findDrawn, readList, readScreens } from "../../scripts/qa/drawn-by-hand.mjs";

const drawn = (/** @type {string} */ jsx) =>
  findDrawn([{ file: "components/A.jsx", source: `export default () => ${jsx};` }]).found.map((f) => `${f.kind} ${f.count}`);

describe("drawn-by-hand (MEH-4821)", () => {
  it("sees a surface under any tag, whether or not it has a name", () => {
    expect(drawn('<div className="mt-4 rounded-lg border border-border p-4" />')).toEqual(["box 1"]);
    expect(drawn('<section className="md:rounded-md md:bg-green-50" />')).toEqual(["box 1"]);
    expect(drawn('<Pressable className="rounded-full bg-primary" />')).toEqual(["pressed 1"]);
    expect(drawn('<span className="rounded-full bg-green-50 px-2" />')).toEqual(["label 1"]);
    expect(drawn('<span className="size-2 rounded-full bg-primary" />')).toEqual(["circle 1"]);
    expect(drawn('<Shared panelClassName="rounded-xl border" />')).toEqual(["box 1"]);
  });

  it("sees a look kept in a constant", () => {
    const source = 'const ROW = "rounded-md border bg-surface";\nexport default () => <div className={ROW} />;';
    expect(findDrawn([{ file: "components/A.jsx", source }]).found).toMatchObject([{ kind: "box", count: 1 }]);
  });

  it("sees a shared part painted over by the screen that uses it", () => {
    const at = (/** @type {string} */ jsx) => findDrawn([{ file: "components/A.jsx", source: `import Notice from "@/components/ui/Notice";\nexport default () => ${jsx};` }]).found.map((f) => f.kind);
    expect(at('<Notice className="mt-4 bg-gold-50" />')).toEqual(["repaint"]);
    expect(at('<Notice className="mt-4 border-t" />')).toEqual([]);
  });

  it("leaves alone what draws no surface, and a look that is there only under a finger", () => {
    expect(drawn('<div className="flex gap-2 border-b border-border text-sm" />')).toEqual([]);
    expect(drawn('<Pressable className="rounded hover:bg-background" />')).toEqual([]);
    expect(drawn('<Card className="mt-4" />')).toEqual([]);
  });

  it("holds the whole site to scripts/checks/drawn-by-hand.tsv", () => {
    const { files, elements, found } = findDrawn(readScreens());
    // Every screen file was read, and not an empty half of them.
    expect(files).toBeGreaterThan(1200);
    expect(elements).toBeGreaterThan(15_000);
    const rows = readList(readFileSync(LIST, "utf8"));
    const listed = new Map(rows.map((r) => [`${r.kind} ${r.key}`, r]));
    const grew = found
      .filter((f) => f.count > (listed.get(`${f.kind} ${f.key}`)?.count ?? 0))
      .map((f) => `${f.kind}: ${f.where.join(" ")}`);
    expect(grew, "a new surface drawn by hand. Use a part of components/ui (`node scripts/qa/drawn-by-hand.mjs` names it for each kind). If this place is right to draw itself, run it with --write and write why in the row").toEqual([]);
    expect(rows.filter((r) => !/\S.*\. Re-check: (0[1-9]|1[0-2])\/20\d\d$/.test(r.reason) || /stood before/.test(r.reason)).map((r) => r.key),
      "a row needs its reason, looked up and not guessed, and the month to look at it again: «… . Re-check: 07/2027»").toEqual([]);
    const now = new Map(found.map((f) => [`${f.kind} ${f.key}`, f.count]));
    expect(rows.filter((r) => (now.get(`${r.kind} ${r.key}`) ?? 0) < r.count).map((r) => r.key), "a stale row, fewer than it says: run `node scripts/qa/drawn-by-hand.mjs --write`").toEqual([]);
  }, 60_000);
});
