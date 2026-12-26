/**
 * MEH-4467 (Fable, 24/12/2026): what a person reads is 14px on a phone.
 *
 * `text-xs` is the small reading step: 14/20 under 768px, 12/16 from there up.
 * `text-compact` is the label step (pills, counters, table headers) and stays
 * 12/16. Compiles globals.css and the Tailwind config and reads the sizes the
 * browser would get, so a renamed variable or a lost media query fails here.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import postcss from "postcss";
import tailwind from "tailwindcss";
import config from "../tailwind.config.js";

async function compile(classes) {
  const css = readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
  const cfg = { ...config, content: [{ raw: classes }] };
  return (await postcss([tailwind(cfg)]).process(css, { from: undefined })).root;
}

/** Size and line height of `.cls` at a viewport width, variables resolved. */
function sizeAt(root, cls, width) {
  const vars = {};
  const applies = (rule) => {
    for (let up = rule.parent; up?.type === "atrule"; up = up.parent) {
      if (up.name !== "media") return false;
      const max = up.params.match(/max-width:\s*([\d.]+)px/);
      const min = up.params.match(/min-width:\s*([\d.]+)px/);
      if (!max && !min) return false;
      if ((max && width > +max[1]) || (min && width < +min[1])) return false;
    }
    return true;
  };
  root.walkDecls(/^--text-xs/, (d) => {
    if (d.parent.selector === ":root" && applies(d.parent)) vars[d.prop] = d.value;
  });
  const out = {};
  root.walkRules(`.${cls}`, (rule) => {
    if (applies(rule)) rule.walkDecls((d) => (out[d.prop] = d.value.replace(/var\((--[\w-]+)\)/g, (_, v) => vars[v] ?? _)));
  });
  return [out["font-size"], out["line-height"]].map((v) => parseFloat(v) * 16);
}

describe("small text on phones", () => {
  it("text-xs is 14/20 on a phone and 12/16 from 768px", async () => {
    const root = await compile("text-xs");
    expect(sizeAt(root, "text-xs", 390)).toEqual([14, 20]);
    expect(sizeAt(root, "text-xs", 767)).toEqual([14, 20]);
    expect(sizeAt(root, "text-xs", 768)).toEqual([12, 16]);
  });

  it("text-compact stays 12/16 at every width", async () => {
    const root = await compile("text-compact");
    expect(sizeAt(root, "text-compact", 390)).toEqual([12, 16]);
    expect(sizeAt(root, "text-compact", 1280)).toEqual([12, 16]);
  });
});
