// A line of facts whose wrapped row began with a lone dot («• אשראי», 30/12/2026).
// jsdom has no layout: this pins the two halves of the mechanism, the dot inside
// its own fact's space and the row pulled back by the same space in a clipped box.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import DotFacts from "@/components/ui/DotFacts";

describe("DotFacts", () => {
  it.each([
    [[], null],
    [[null, false, ""], null],
    [["ביט"], "ביט"],
    [["ביט", null, "מזומן", "אשראי"], "ביט · מזומן · אשראי"],
  ])("%j reads as %j", (facts, text) => {
    const { container } = render(<DotFacts facts={facts} data-testid="line" />);
    if (text === null) expect(container).toBeEmptyDOMElement();
    else expect(screen.getByTestId("line")).toHaveTextContent(text, { normalizeWhitespace: true });
  });

  it("each later fact holds its own dot, in the space the clipped row is pulled back by", () => {
    render(<DotFacts facts={["א", "ב"]} data-testid="line" />);
    const box = screen.getByTestId("line");
    expect(box).toHaveClass("overflow-x-clip");
    const row = box.firstElementChild;
    expect(row).toHaveClass("-ms-3", "flex-wrap");
    const [first, second] = row.children;
    expect(first.querySelector("[aria-hidden]")).toBeNull();
    expect(second).toHaveClass("ps-3");
    expect(second.querySelector("[aria-hidden]")).toHaveClass("absolute", "start-0", "w-3");
  });

  // The lines a visitor reads whole; each joined its facts by hand until 30/12/2026.
  it.each([
    "components/WhatsAppQuestionChips.jsx",
    "components/public/PlaceFeaturesLine.jsx",
    "components/public/ProductWeekdaysLine.jsx",
    "components/public/OrderSheetSummary.jsx",
    "app/[locale]/producer/[id]/components/DeliveryFeeLine.jsx",
    "app/[locale]/producer/[id]/components/ProductPhotoGrid.jsx",
  ])("%s does not join facts with a dot by hand", (file) => {
    expect(readFileSync(join(process.cwd(), file), "utf8")).not.toMatch(/join\(" · "\)/);
  });
});
