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
import { readFileSync } from "node:fs";
import path from "node:path";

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
    ["app/[locale]/map/components/FilterChipsBar.jsx"],
  ])("%s uses it", (file) => {
    expect(read(file)).toMatch(/className=(?:\{FILTER_TRIGGER_CLASS\}|\{`[^`]*\$\{(?:DISCOVERY_CHIP|FILTER_TRIGGER_CLASS)\})/);
  });

  it("the «יום משלוח» chip in a row is 42px + a ::before over the wrapper's border", () => {
    const src = read("components/DeliveryDayRow.jsx");
    expect(src).toMatch(/inRow\s*\?\s*"py-2\.5 min-h-\[42px\] relative before:absolute before:-inset-y-px/);
  });

  it("the ✕ that clears the days is at least 44px wide", () => {
    const src = read("components/DeliveryDayRow.jsx");
    const at = src.indexOf('data-testid="delivery-day-clear"');
    const variants = src.slice(at, at + 640).match(/className=\{sheetRow \? "([^"]+)" : `([^`]+)`/);
    expect(variants?.[1]).toContain("min-w-11");
    expect(variants?.[2]).toContain("min-w-11");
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

  it("«טעות בפרטים» is a 44px-tall button that does not move the line", () => {
    const src = read("app/[locale]/producer/[id]/components/ProducerSections.jsx");
    const at = src.indexOf("onClick={() => setReportOpen(true)}");
    const cls = src.slice(at, at + 400).match(/className="([^"]+)"/)[1];
    expect(cls).toContain("min-h-11");
    expect(cls).toContain("-my-3.5");
  });
});
