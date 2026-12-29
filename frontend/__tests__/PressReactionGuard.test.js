/**
 * MEH-4467 (Sapir 28/12/2026) — every link and button answers a finger.
 * Tailwind's reset turns off the phone's own tap mark, so the site must give
 * one. It comes from the base layer of app/globals.css, for every control at
 * once; this file holds the rule itself and the ways a screen could switch it off.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";

const ROOT = path.resolve(__dirname, "..");
const css = postcss.parse(fs.readFileSync(path.join(ROOT, "app/globals.css"), "utf8"));

const media = (rule) => (rule.parent.type === "atrule" && rule.parent.name === "media" ? rule.parent.params : "");
const inBase = (rule) => {
  for (let p = rule.parent; p; p = p.parent) if (p.type === "atrule" && p.name === "layer") return p.params === "base";
  return false;
};
const pressRules = [];
css.walkRules(/:active/, (r) => {
  if (inBase(r) && r.selector.startsWith(":where(")) pressRules.push(r);
});
const value = (rule, prop) => rule?.nodes.find((n) => n.prop === prop)?.value;

/** Classes that turn a control's press into nothing. */
function mutedPress(source) {
  return [...source.matchAll(/(?<![\w-])!?active:!?(?:opacity-100|scale-100|scale-\[1\]|transform-none)(?![\w-])/g)].map((m) => m[0]);
}

function sources(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (/\.[jt]sx?$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("a press shows on every control (MEH-4467)", () => {
  it("the base layer dims every link, button, summary, custom button, list option and photo picker", () => {
    const dim = pressRules.find((r) => media(r) === "" && value(r, "opacity") === "0.6");
    expect(dim, "the base press rule is gone from app/globals.css").toBeTruthy();
    for (const kind of ["a[href]", "button", "summary", '[role="button"]', '[role="option"]', 'label:has(input[type="file"])']) {
      expect(dim.selector.split(":where(:active)")[0]).toContain(kind);
    }
  });

  it("a pill or a circle shrinks as ui/Button does, only where motion is welcome", () => {
    const pill = pressRules.find((r) => value(r, "scale"));
    expect(media(pill)).toContain("no-preference");
    expect(pill.selector).toContain('[class~="rounded-full"]');
    let button;
    css.walkRules(".press:active", (r) => {
      if (value(r, "scale")) button = value(r, "scale");
    });
    expect(value(pill, "scale")).toBe(button);
  });

  it("under reduced motion a shared button dims, so it still answers", () => {
    const still = [];
    css.walkRules(".press:active", (r) => {
      if (media(r).includes("reduce") && !media(r).includes("no-preference")) still.push(value(r, "opacity"));
    });
    expect(still).toEqual(["0.6"]);
  });

  it("the scan sees a press that was switched off", () => {
    expect(mutedPress('className="p-2 active:opacity-100"')).toEqual(["active:opacity-100"]);
    expect(mutedPress('"active:!scale-100"')).toEqual(["active:!scale-100"]);
    expect(mutedPress('"active:bg-action-primary-hover group-active:opacity-100 inactive:opacity-100"')).toEqual([]);
  });

  it("no screen switches the press off", () => {
    const off = ["app", "components", "lib"]
      .flatMap((d) => sources(path.join(ROOT, d)))
      .flatMap((f) => mutedPress(fs.readFileSync(f, "utf8")).map((c) => `${path.relative(ROOT, f)}: ${c}`));
    expect(off).toEqual([]);
  });
});
