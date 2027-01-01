import { describe, it, expect } from "vitest";
import { lookOf, repeatedLooks, writtenAgain } from "../../scripts/qa/repeated-looks.mjs";

describe("repeated-looks", () => {
  it("counts one look across files whatever the class order and layout", () => {
    const looks = repeatedLooks([
      ["a.jsx", 'export default () => <div className="mb-4 rounded-lg border bg-surface">א</div>;'],
      ["b.jsx", "export default ({ x }) => <p className={`bg-surface border flex rounded-lg ${x}`}>ב</p>;"],
    ]);
    const row = looks.get("bg-surface border rounded-lg");
    expect(row.count).toBe(2);
    expect([...row.files]).toEqual(["a.jsx", "b.jsx"]);
  });
  it("ignores layout alone and a look of one or two classes", () => {
    expect(lookOf("flex gap-2 mt-4 text-center w-full")).toBe("");
    expect(lookOf("text-sm font-bold mt-2")).toBe("");
  });
  it("reports a box that a changed file adds to the many that already have it", () => {
    const box = '<div className="rounded-lg border bg-surface" />';
    const rest = ["b", "c"].map((f) => [`${f}.jsx`, box]);
    const report = (/** @type {string} */ now, /** @type {string} */ was, min = 3) => writtenAgain([["a.jsx", now], ...rest], [["a.jsx", was]], min);
    expect(report(box, "")).toEqual([{ look: "bg-surface border rounded-lg", added: ["a.jsx"], files: ["a.jsx", "b.jsx", "c.jsx"] }]);
    expect(report(box, box)).toEqual([]); // it was there before
    expect(report(box, "", 4)).toEqual([]); // not in enough files yet
    expect(report(`// look-ok: a ticket, not a card\n${box}`, "")).toEqual([]); // with its reason
    expect(report(`// look-ok:\n${box}`, "")).toHaveLength(1); // a reason is not optional
    expect(writtenAgain([["a.jsx", box], ...rest], [["b.jsx", box]], 3)).toEqual([]); // another file changed
  });
  it("does not report a text style", () => {
    const text = '<p className="text-sm font-medium text-text" />';
    expect(writtenAgain([["a.jsx", text], ["b.jsx", text]], [["a.jsx", ""]], 2)).toEqual([]);
  });
});
