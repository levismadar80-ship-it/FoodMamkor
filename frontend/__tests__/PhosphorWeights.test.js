/**
 * MEH-4277 — the build keeps only the Phosphor weights the site draws.
 * lib/phosphor-weights-loader.cjs rewrites each icon module as Turbopack reads
 * it; a component that asks for a weight the loader dropped would draw an empty
 * icon, so this file also reads every `weight` the components ask for.
 * DISCRIMINATION: remove "fill" from PHOSPHOR_WEIGHTS.keep in next.config.js
 * and the usage case fails; break the loader's bracket scan and the corpus
 * case fails; return the source unchanged and the House case fails.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import * as React from "react";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import path from "node:path";

const require = createRequire(import.meta.url);
const { stripWeights } = require("../lib/phosphor-weights-loader.cjs");
const ROOT = path.resolve(__dirname, "..");
const DEFS = path.join(ROOT, "node_modules/@phosphor-icons/react/dist/defs");
const ALL = ["thin", "light", "regular", "bold", "fill", "duotone"];

// next.config.js is the one home of the list. It is read in a plain node
// process, as Next reads it: its plugins need node globals, not jsdom's.
const config = JSON.parse(
  execFileSync(process.execPath, ["-e", "process.stdout.write(JSON.stringify(require('./next.config.js').turbopack ?? {}))"], {
    cwd: ROOT,
    env: process.env,
  }).toString(),
);
const rule = config.rules?.["**/node_modules/@phosphor-icons/react/dist/defs/*.es.js"];
const OPTIONS = rule?.loaders?.[0]?.options;

const weightsIn = (code) => [...code.matchAll(/^\s*\[\s*"([a-z]+)",/gm)].map((m) => m[1]);

describe("Phosphor weights loader (MEH-4277)", () => {
  it("next.config.js runs the loader on the icon modules, with the weight list", () => {
    expect(rule?.loaders?.[0]?.loader).toBe("./lib/phosphor-weights-loader.cjs");
    expect(OPTIONS.keep).toEqual(expect.arrayContaining(["regular", "bold", "fill"]));
  });

  it("a rewritten icon module still runs and holds exactly the kept weights", async () => {
    const out = stripWeights(readFileSync(path.join(DEFS, "House.es.js"), "utf8"), "House", OPTIONS);
    // Run it as the bundle would: the one import is React, the one export the Map.
    const m = /^import \* as (\w+) from "react";([\s\S]*)export \{\s*(\w+) as default\s*\};\s*$/.exec(out);
    expect(m, "module shape").not.toBeNull();
    const map = new Function(m[1], `${m[2]}; return ${m[3]};`)(React);
    expect([...map.keys()].sort()).toEqual([...OPTIONS.keep].sort());
    for (const el of map.values()) expect(el.$$typeof).toBeDefined();
  });

  it("the Leaf keeps its extra thin weight, and only the Leaf", () => {
    const leaf = stripWeights(readFileSync(path.join(DEFS, "Leaf.es.js"), "utf8"), "Leaf", OPTIONS);
    expect(weightsIn(leaf).sort()).toEqual([...OPTIONS.keep, "thin"].sort());
  });

  it("every icon module in the package is cut to the kept weights", () => {
    const files = readdirSync(DEFS).filter((f) => f.endsWith(".es.js"));
    expect(files.length).toBeGreaterThan(1000);
    const wrong = [];
    for (const f of files) {
      const src = readFileSync(path.join(DEFS, f), "utf8");
      expect(weightsIn(src).sort(), f).toEqual([...ALL].sort());
      const name = f.replace(/\.es\.js$/, "");
      const want = [...OPTIONS.keep, ...(OPTIONS.extra?.[name] ?? [])].sort();
      if (weightsIn(stripWeights(src, name, OPTIONS)).sort().join() !== want.join()) wrong.push(f);
    }
    expect(wrong).toEqual([]);
  });

  // Source text on purpose: nothing runs every component with every prop, and
  // a dropped weight fails silently (an empty <svg>). Reads literals only; the
  // ternaries in the tree are literal pairs, which this catches too.
  it("no component asks for a weight the build drops", () => {
    // IconScaleGuard.test.js holds the same three as the design rule (MEH-3089);
    // the build list must not be narrower, or a rule-abiding icon renders empty.
    expect([...OPTIONS.keep].sort()).toEqual(["bold", "fill", "regular"]);
    const allowed = new Set(OPTIONS.keep);
    const found = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(jsx?|mjs)$/.test(name)) {
          // Comments name weights in prose («the fallback at 46px weight="light"»).
          const src = readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
          // A JSX prop up to its closing brace (multi-line ternaries too), or an object key.
          for (const m of src.matchAll(/weight=(\{[^}]*\}|"[a-z]+"|'[a-z]+')|weight:\s*([^,}\n]+)/g)) {
            const line = src.slice(src.lastIndexOf("\n", m.index) + 1, src.indexOf("\n", m.index));
            for (const w of (m[1] ?? m[2]).matchAll(/["'](thin|light|regular|bold|fill|duotone)["']/g)) {
              found.push({ file: path.relative(ROOT, p).split(path.sep).join("/"), weight: w[1], line });
            }
          }
        }
      }
    };
    for (const d of ["app", "components", "lib", "hooks"]) walk(path.join(ROOT, d));
    expect(found.length).toBeGreaterThan(200);
    const bad = found.filter(
      ({ file, weight, line }) =>
        !allowed.has(weight) &&
        // The category fallback glyph (the Leaf, next case), drawn thin on the home grid.
        !(weight === "thin" && file === "app/[locale]/home/HomeCategoryGrid.jsx" && /<LineArt /.test(line)),
    );
    expect(bad).toEqual([]);
  });

  it("the build check counts what the loader leaves (scripts/icon-weights-build-check.mjs)", async () => {
    const { countWeights } = await import("../scripts/icon-weights-build-check.mjs");
    const raw = readFileSync(path.join(DEFS, "House.es.js"), "utf8");
    // The minifier writes `["regular",`; the package source has a line break there.
    const min = (code) => code.replace(/\[\s+"/g, '["');
    expect(countWeights([min(raw)])).toEqual({ regular: 1, dropped: 1 });
    expect(countWeights([min(stripWeights(raw, "House", OPTIONS))])).toEqual({ regular: 1, dropped: 0 });
    // The dashboard's photo-check array starts with "light"; it must not count.
    expect(countWeights(['["light", "real", "no_stock"]']).dropped).toBe(0);
  });

  it("a module shape the parser was not written for is left whole", () => {
    const six = ALL.map((w) => `  [\n    "${w}",\n    1\n  ]`).join(",\n");
    const mod = `import * as a from "react";\nconst e = new Map([\n${six}\n]);\nexport {\n  e as default\n};\n`;
    expect(stripWeights(mod, "X", OPTIONS)).not.toBe(mod);
    const spread = mod.replace("new Map([\n", "new Map([...x,\n");
    expect(stripWeights(spread, "X", OPTIONS)).toBe(spread);
    const five = mod.replace(`  [\n    "thin",\n    1\n  ],\n`, "");
    expect(stripWeights(five, "X", OPTIONS)).toBe(five);
  });

  it("the thin glyph on the home grid is the Leaf the loader keeps thin", async () => {
    const { CATEGORY_GLYPH_FALLBACK } = await import("../lib/category-registry.js");
    const { Leaf } = await import("@phosphor-icons/react");
    expect(CATEGORY_GLYPH_FALLBACK).toBe(Leaf);
    expect(OPTIONS.extra.Leaf).toContain("thin");
  });
});
