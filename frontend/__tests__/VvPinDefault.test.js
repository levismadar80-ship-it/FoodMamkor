/**
 * MEH-3531 — the iOS drift pin (MEH-3889) is a default, not a class to remember.
 *
 * globals.css re-seats every `fixed` layer with a base `bottom-…` class, and
 * every child of a `fixed inset-0 items-end` backdrop, unless it carries
 * `.vv-pin-exempt` or is a `hidden md:…` desktop layer. This runs the real
 * selector (read from globals.css) against real elements with matches(); it
 * replaced scripts/checks/vv-pin-guard.sh, which grepped class strings and
 * could not see a class list built from variables.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";

const css = fs.readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
const rules = [];
postcss.parse(css).walkRules((r) => {
  if (r.selector.includes(".vv-pin-exempt")) rules.push(r);
});

function el(cls, parentCls) {
  document.body.innerHTML = "";
  const node = document.createElement("div");
  node.className = cls;
  if (parentCls) {
    const parent = document.createElement("div");
    parent.className = parentCls;
    parent.appendChild(node);
    document.body.appendChild(parent);
  } else document.body.appendChild(node);
  return node;
}

describe("vv-pin is the default for bottom-anchored fixed layers", () => {
  it("the rule exists, alone, and only sets translate from --vv-shift", () => {
    expect(rules).toHaveLength(1);
    const decls = rules[0].nodes.filter((n) => n.type === "decl").map((d) => `${d.prop}: ${d.value}`);
    expect(decls).toEqual(["translate: 0 var(--vv-shift)"]);
  });

  const sel = () => rules[0].selector;

  it.each([
    ["fixed bottom-0 inset-x-0 z-40", null],
    ["z-40 fixed inset-x-0 bottom-[calc(var(--bottom-inset)+1rem)]", null],
    ["bottom-4 fixed end-4", null],
    // the old guard matched a negative offset too (`^-?bottom-`)
    ["fixed -bottom-2 inset-x-0", null],
    ["rounded-t-xl bg-background", "fixed inset-0 z-50 flex items-end justify-center"],
  ])("pins %s", (cls, parent) => {
    expect(el(cls, parent).matches(sel())).toBe(true);
  });

  it.each([
    ["vv-pin-exempt fixed inset-x-0 bottom-0", null], // MapBottomSheet
    ["hidden md:flex fixed top-16 start-0 bottom-0", null], // admin sidebar, desktop only
    ["md:fixed md:bottom-0", null],
    ["fixed top-0 inset-x-0", null],
    ["fixed inset-0 bg-black/40", null],
    ["absolute bottom-0", null],
    ["rounded-xl", "fixed inset-0 flex items-center justify-center"],
  ])("leaves %s alone", (cls, parent) => {
    expect(el(cls, parent).matches(sel())).toBe(false);
  });

  it("the two layers that must stay put carry the opt-out (real files)", () => {
    const root = path.resolve(__dirname, "..");
    for (const f of ["components/MapBottomSheet.jsx", "app/[locale]/dev/viewport/ViewportProbe.jsx"]) {
      expect(fs.readFileSync(path.join(root, f), "utf8")).toMatch(/className=(?:"|\{`)vv-pin-exempt [^"`]*\bfixed\b/);
    }
  });
});
