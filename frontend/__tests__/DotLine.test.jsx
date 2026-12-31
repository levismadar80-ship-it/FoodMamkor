/**
 * MEH-4821 — a line of facts never leaves its « · » alone where it breaks.
 * jsdom has no layout, so this holds the structure the clip depends on; the
 * drawn line was read on the site at 360, 390 and 1440.
 * Cells — facts: 0 / 1 / many / some empty · icon before the first · preview.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import DotLine from "@/components/ui/DotLine";

afterEach(cleanup);
const draw = (props) => render(<DotLine data-testid="line" {...props} />).container.firstElementChild;

describe("DotLine", () => {
  it("0 facts: no line", () => {
    expect(draw({ facts: [null, "", false] })).toBeNull();
  });
  it("1 fact: no dot, and an empty one leaves none behind", () => {
    expect(draw({ facts: ["חיפה", null] }).textContent).toBe("חיפה");
  });
  it("many: one dot between each two, read in order", () => {
    expect(draw({ facts: ["שוק גלם", null, "חיפה", "כל יום שישי"] }).textContent).toBe("שוק גלם · חיפה · כל יום שישי");
  });
  it("each dot stands in the room before its fact, and the row starts that much early in a clipped box", () => {
    const line = draw({ facts: ["א", "ב"], className: "px-2.5" });
    const box = line.firstElementChild;
    expect(box.className).toContain("overflow-x-clip");
    // The clip is not on the padded element, whose padding would show the dot.
    expect(line.className).not.toContain("clip");
    expect(box.firstElementChild.className).toContain("-ms-3");
    const facts = [...box.firstElementChild.children];
    expect(facts.every((f) => f.className.includes("ps-3"))).toBe(true);
    expect(facts[1].firstElementChild.className).toContain("absolute start-0 w-3");
  });
  it("an icon stands before the first fact, with no dot after it", () => {
    const line = draw({ facts: ["כשר", "חלבי"], lead: <svg data-testid="icon" /> });
    expect(line.querySelector("svg")).toBeTruthy();
    expect(line.textContent).toBe("כשר · חלבי");
  });
});
