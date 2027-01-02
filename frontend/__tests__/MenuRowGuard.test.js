import { describe, expect, it } from "vitest";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";
import fs from "node:fs";
import path from "node:path";

/**
 * MEH-4821 (Sapir 2/1/2027): a row that opens the next screen is ui/MenuRow. It
 * was drawn by hand in twelve places, in four heights and five arrows, and no
 * check looked: each screen was right by itself. Found by what a row is: a link
 * or a button as wide as its list, with a forward arrow inside.
 * Cannot see: a look built in another file, or a row with no arrow.
 */
const traverse = traverseMod.default || traverseMod;
const ROOT = path.resolve(__dirname, "..");
const PRESSED = new Set(["Link", "LocaleLink", "IntlLink", "NextLink", "a", "button", "Pressable"]);
const FORWARD = new Set(["CaretLeft", "CaretRight", "ArrowLeft", "ArrowRight"]);
// file → why its row is not the menu's. Exact: one that moved leaves the list.
const OTHER_ROWS = {
  "components/AssistantButton.jsx": "one offer in a frame of its own, at the foot of the search; not in a list",
};

const textOf = (attr) => {
  let out = "";
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (n.type === "StringLiteral") out += ` ${n.value}`;
    if (n.type === "TemplateElement") out += ` ${n.value.raw}`;
    for (const v of Object.values(n)) if (Array.isArray(v)) v.forEach(walk); else if (v && v.type) walk(v);
  };
  walk(attr?.value);
  return out;
};

/** Lines of hand-drawn rows. @param {string} src */
export function handRows(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  const looks = new Map();
  const hits = [];
  traverse(ast, {
    VariableDeclarator(p) {
      if (p.node.id.type === "Identifier") looks.set(p.node.id.name, textOf({ value: p.node.init }));
    },
  });
  traverse(ast, {
    JSXElement(p) {
      const open = p.node.openingElement;
      if (!PRESSED.has(open.name.name)) return;
      const attr = open.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === "className");
      let cls = textOf(attr);
      for (const [name, look] of looks) if (new RegExp(`\\b${name}\\b`).test(src.slice(attr?.start ?? 0, attr?.end ?? 0))) cls += ` ${look}`;
      const has = (re) => cls.split(/\s+/).some((c) => re.test(c));
      if (!has(/^flex$/) || !has(/^items-center$/) || !(has(/^justify-between$/) || has(/^w-full$/))) return;
      let arrow = false;
      p.traverse({ JSXOpeningElement(q) { if (FORWARD.has(q.node.name.name)) arrow = true; } });
      if (arrow) hits.push(open.loc.start.line);
    },
  });
  return hits;
}

const files = (dir) => fs.readdirSync(path.join(ROOT, dir), { recursive: true })
  .map((f) => `${dir}/${String(f).split(path.sep).join("/")}`)
  .filter((f) => /\.jsx?$/.test(f) && !/\/dev\//.test(f));

describe("MEH-4821 — a row that opens a screen is ui/MenuRow", () => {
  it("self-test", () => {
    const row = '<Link href="/a" className="flex items-center justify-between min-h-touch">x<CaretLeft /></Link>';
    expect(handRows(`const A = () => ${row};`)).toEqual([1]);
    expect(handRows('const ROW = "flex items-center w-full";\nconst A = () => <Pressable className={ROW}><CaretLeft /></Pressable>;')).toEqual([2]);
    // a text link with an arrow, and a row that opens nothing
    expect(handRows('const A = () => <Link className="inline-flex items-center">x<ArrowLeft /></Link>;')).toEqual([]);
    expect(handRows('const A = () => <Link className="flex items-center justify-between">x</Link>;')).toEqual([]);
  });

  it("no hand-drawn one, and a file that moved leaves the list", () => {
    const all = [...files("app"), ...files("components")];
    expect(all.length).toBeGreaterThan(900);
    const found = all.flatMap((f) => handRows(fs.readFileSync(path.join(ROOT, f), "utf8")).map((l) => `${f}:${l}`));
    expect([...new Set(found.map((h) => h.replace(/:\d+$/, "")))].sort(), found.join("\n")).toEqual(Object.keys(OTHER_ROWS).sort());
  }, 60_000);
});
