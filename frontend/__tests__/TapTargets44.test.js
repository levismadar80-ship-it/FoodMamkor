/**
 * MEH-3195 — touch targets of at least 44px (WCAG 2.5.5 / IS 5568 practice).
 *
 * jsdom has no layout, so this reads the class lists that set the size. Each
 * case names the file and the control; if the sizing class goes, it goes red.
 * DISCRIMINATION: on the staging code before MEH-3195 every case fails — the
 * chips had only `py-2.5` (42px), the heart only `w-[34px] h-[34px]`, and the
 * «טעות בפרטים» button only `underline`.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import traverseModule from "@babel/traverse";

const read = (rel) => readFileSync(path.join(__dirname, "..", rel), "utf8");

// MEH-3080: the chip classes live in one shared constant (ui/discovery-chip.js).
describe("filter chips are at least 44px tall", () => {
  it("the shared discovery chip is 38px to see and 44px to tap", () => {
    const shared = read("components/ui/discovery-chip.js");
    const cls = shared.match(/DISCOVERY_CHIP =\s*"([^"]+)"/)[1];
    // 38 - 2 of border + 4px above and below through ::after = 44.
    for (const c of ["relative", "min-h-[38px]", "after:absolute", "after:-inset-y-1", "rounded-full"])
      expect(cls.split(/\s+/)).toContain(c);
    // A row that scrolls clips what sticks out, so it pads by those 3px.
    expect(read("components/ChipScrollRow.jsx")).toContain("overflow-x-auto py-[3px]");
    expect(shared).toMatch(/FILTER_TRIGGER_CLASS = `\$\{DISCOVERY_CHIP\} /);
  });

  it.each([
    ["components/ChipScrollRow.jsx"],
    ["components/PromotedServiceChips.jsx"],
    ["components/ProducersClient.jsx"],
    ["app/[locale]/home/HomeProducersGrid.jsx"],
  ])("%s uses it", (file) => {
    expect(read(file)).toMatch(/className=(?:\{FILTER_TRIGGER_CLASS\}|\{`[^`]*\$\{(?:DISCOVERY_CHIP|FILTER_TRIGGER_CLASS)\})/);
  });
});

describe("small controls get a 44px hit area", () => {
  it("the card heart is a 44px action button (size-touch), the shared photo-action shape", () => {
    const src = read("components/CardHeart.jsx");
    const heart = src.slice(src.indexOf('data-testid="card-heart"'));
    expect(heart.slice(0, 400)).toContain("BUSINESS_ACTION_BUTTON");
    const shared = read("components/ui/overlay-icon-button.js");
    const cls = shared.match(/BUSINESS_ACTION_BUTTON = "([^"]+)"/)[1];
    expect(cls.split(/\s+/)).toContain("size-touch");
  });

  it("«טעות בפרטים» has a 44px hit area that does not move the line", () => {
    const src = read("app/[locale]/producer/[id]/components/ProducerSections.jsx");
    const at = src.indexOf("onClick={() => setReportOpen(true)}");
    const cls = src.slice(at, at + 400).match(/className="([^"]+)"/)[1];
    // `.tap-area` (globals.css): the box keeps the line's height, an unseen
    // ::before is at least 44×44, and it never covers the row above it.
    expect(cls.split(/\s+/)).toContain("tap-area");
    expect(read("app/globals.css")).toMatch(/\.tap-area::before \{[^}]*inset-block: min\(0px, calc\(\(100% - 44px\) \/ 2\)\)/);
  });
});

// MEH-4467 (31/12): a link alone on its line, 17-20 px tall. The source does not
// say whether a link stands alone or inside a sentence, so these are named; the
// size on a phone is measured by e2e/_screen-checks.mjs.
describe("a text link alone on its line has a 44px hit area", () => {
  it.each([
    ["app/[locale]/home/HomeOrderAgain.jsx", /const LINK = "([^"]+)"/],
    ["app/[locale]/events/[id]/EventDetailClient.jsx", /<Link href="\/events" className="([^"]+)"/],
    ["app/[locale]/experiences/[id]/ExperienceDetailClient.jsx", /<Link href="\/experiences" className="([^"]+)"/],
    ["app/[locale]/rescue/[offerId]/RescueOfferAction.jsx", /<Link href="\/rescue" className="([^"]+)">\{t/],
    ["app/[locale]/rescue/[offerId]/RescueOfferPage.jsx", /<Link href="\/rescue" className="([^"]+)"/],
  ])("%s", (file, link) => {
    expect(read(file).match(link)[1]).toMatch(/(^|\s)(tap-area|min-h-touch)(\s|$)/);
  });
});

// MEH-4467 (31/12): «מה הסימונים אומרים?» in the product editor was 140×20 px on
// a phone, and nine more text buttons were as small, each in a state no page
// sweep opened. Reads only a className written as plain text.
describe("a text button has a 44px hit area on every screen", () => {
  const traverse = traverseModule.default ?? traverseModule;
  const SIZED = /(^|\s)(tap-area|w-full|after:-inset|(min-h|h|size|p|py)-\S+)/;
  const TEXT_LOOK = /(^|\s)(underline|text-muted|text-fg-muted)(\s|$)/;
  // Words inside a sentence or a dense table row: a bigger area would cover the
  // text, or the button, beside them (WCAG 2.5.8 exempts a target in a sentence).
  const BESIDE_OTHERS = {
    "app/[locale]/admin/producers/AdminProducersTable.jsx": 2,
    "app/[locale]/admin/producers/AdminReviewChecklist.jsx": 1,
    "app/[locale]/admin/producers/GooglePlaceLink.jsx": 1,
    "app/[locale]/home/HomeProducersGrid.jsx": 1,
    "app/[locale]/producer/dashboard/edit/LocationsEditor.jsx": 1,
    "components/CategorySelector.jsx": 1,
    "components/EmailTypoHint.jsx": 1,
    "components/SearchCorrectionNote.jsx": 1,
  };

  /** @param {string} code */
  const smallIn = (code) => {
    const lines = [];
    const ast = parse(code, { sourceType: "module", plugins: ["jsx"] });
    traverse(ast, {
      JSXOpeningElement({ node }) {
        if (node.name.name !== "Pressable") return;
        const attr = (name) => node.attributes.find((a) => a.name?.name === name);
        const cls = attr("className")?.value;
        if (attr("tapArea") || cls?.type !== "StringLiteral") return;
        if (TEXT_LOOK.test(cls.value) && !SIZED.test(cls.value)) lines.push(node.loc.start.line);
      },
    });
    return lines;
  };

  it("the scan sees a small one, and passes one that is sized", () => {
    expect(smallIn('<Pressable onClick={f} className="text-xs underline">x</Pressable>')).toEqual([1]);
    expect(smallIn('<Pressable tapArea className="text-xs underline">x</Pressable>')).toEqual([]);
    expect(smallIn('<Pressable className="min-h-touch underline">x</Pressable>')).toEqual([]);
  });

  it("none is left small, apart from those beside other words", () => {
    const root = path.join(__dirname, "..");
    /** @type {Record<string, number>} */
    const found = {};
    for (const dir of ["app", "components"]) {
      for (const rel of readdirSync(path.join(root, dir), { recursive: true })) {
        const file = `${dir}/${String(rel).split(path.sep).join("/")}`;
        if (!/\.jsx?$/.test(file)) continue;
        const code = read(file);
        const small = code.includes("<Pressable") ? smallIn(code) : [];
        if (small.length) found[file] = small.length;
      }
    }
    expect(found).toEqual(BESIDE_OTHERS);
  });
});
