/**
 * MEH-4469 — a page's h1 is <PageTitle kind="tool|page|hero">
 * (components/ui/PageTitle.jsx), never a hand-sized <h1> or a
 * <Heading level={1}>.
 *
 * Why: the 08/12/2026 sweep of 67 pages measured eight h1 sizes (20 to 48px
 * at 390); the business dashboard alone had five, because every page wrote
 * its own classes. Same fix and same ratchet as SectionHeading for h2
 * (MEH-3020, SectionHeadingRatchet.test.js).
 *
 * The ratchet: a file may not hold more hand-written h1s than its count in
 * ALLOWED, and a file not in ALLOWED may hold none. A count that drops must
 * be lowered here in the same PR (the "stale" test), so the list only
 * shrinks. Business-dashboard pages that are not in ALLOWED are already on
 * PageHeader / PageTitle.
 *
 * Blind spot, on purpose: <Heading level={someVar}> is not counted (no call
 * site does it today, 08/12), and neither is an h1 built with
 * React.createElement.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";

const traverse = traverseMod.default || traverseMod;
const ROOT = path.resolve(__dirname, "..");

// file → hand-written h1s still allowed (08/12/2026). Only shrinks.
const ALLOWED = {
  "app/[locale]/dev/components/page.jsx": 1, // dev-only component catalog
  "app/[locale]/map/MapClient.jsx": 1, // central component: its own PR with the rule-20 review
  "app/[locale]/producer/dashboard/group-buys/page.js": 1, // orders thread (MEH-4461) edits it now; migrates after
  "app/[locale]/producer/dashboard/orders/day/DaySheetClient.jsx": 1, // orders thread (MEH-4462); migrates after
  "app/[locale]/producer/dashboard/orders/page.js": 1, // orders thread (MEH-4464); migrates after
  "app/[locale]/producer/dashboard/page.js": 1, // dashboard home, step B of MEH-4467
  "app/[locale]/producer/dashboard/rescue/counter-card/page.js": 1, // the printed till card: its title is part of the print design
  "app/[locale]/producer/dashboard/tools/page.js": 1, // orders thread PR C touches it; migrates after
  "app/[locale]/rescue/[offerId]/RescueOfferPage.jsx": 1, // sr-only h1 of the sold-out state
  "app/global-error.js": 1, // renders without the root layout (no fonts, no tokens loaded)
  "components/producer/print-kit/PrintKitLayouts.jsx": 3, // printed sheets: sized for paper
};

function handWrittenH1s(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx", "typescript"] });
  let n = 0;
  traverse(ast, {
    JSXOpeningElement(p) {
      const nm = p.node.name;
      if (nm.type !== "JSXIdentifier") return;
      if (nm.name === "h1") n += 1;
      if (nm.name === "Heading") {
        const lv = p.node.attributes.find((a) => a.name?.name === "level");
        // level={1} and level="1" both count.
        if (lv?.value?.expression?.value === 1 || lv?.value?.value === "1") n += 1;
      }
    },
  });
  return n;
}

function scan() {
  const out = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && e.name !== "__tests__") walk(p);
        continue;
      }
      if (!/\.(jsx?|tsx?)$/.test(e.name) || /\.(test|spec)\./.test(e.name)) continue;
      const src = fs.readFileSync(p, "utf8");
      if (!/<h1|Heading/.test(src)) continue;
      const rel = path.relative(ROOT, p).split(path.sep).join("/");
      if (rel === "components/ui/PageTitle.jsx") continue;
      const n = handWrittenH1s(src);
      if (n) out[rel] = n;
    }
  };
  walk(path.join(ROOT, "app"));
  walk(path.join(ROOT, "components"));
  return out;
}

describe("MEH-4469 page titles go through PageTitle", () => {
  const found = scan();

  it("the scan sees the files it should (control: a known hand-written h1)", () => {
    // The printed till card keeps its own h1 on purpose; if the scan stops
    // seeing it, every green below is void.
    expect(found["app/[locale]/producer/dashboard/rescue/counter-card/page.js"]).toBe(1);
  });

  it("no file gains a hand-written h1", () => {
    const over = Object.entries(found)
      .filter(([f, n]) => n > (ALLOWED[f] ?? 0))
      .map(([f, n]) => `${f}: ${n} (allowed ${ALLOWED[f] ?? 0}) — use <PageTitle kind=…> or <PageHeader>`);
    expect(over).toEqual([]);
  });

  it("ALLOWED is not stale (a count that dropped is lowered here)", () => {
    const stale = Object.entries(ALLOWED)
      .filter(([f, n]) => (found[f] ?? 0) < n)
      .map(([f, n]) => `${f}: allowed ${n}, found ${found[f] ?? 0}`);
    expect(stale).toEqual([]);
  });
});
