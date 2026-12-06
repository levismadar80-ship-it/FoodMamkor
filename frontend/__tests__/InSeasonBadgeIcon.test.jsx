/**
 * MEH-4356 — «בעונה» carries a glyph that says of what (Sapir 06/12: glyph,
 * not new words). Oil and honey reuse the «שמנים» / «דבש» category glyphs
 * (Sapir's pick over a plain drop, 06/12), so the badge and the category
 * read as the same thing.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { badgeIcon } from "@/lib/chip-icons";
import { CATEGORY_GLYPHS } from "@/components/CategoryIcons";

const svgOf = (key) => render(<span>{badgeIcon(key, 12)}</span>).container.querySelector("svg");
const categorySvg = (slug) => {
  const Glyph = CATEGORY_GLYPHS[slug];
  return render(<span><Glyph size={12} /></span>).container.querySelector("svg");
};

describe("in-season badge glyphs (MEH-4356)", () => {
  it("oil and honey each render a glyph", () => {
    expect(svgOf("in_season_oil")).not.toBeNull();
    expect(svgOf("in_season_honey")).not.toBeNull();
  });
  it("oil shows the «שמנים» category bottle, honey the «דבש» category hive", () => {
    expect(svgOf("in_season_oil").innerHTML).toBe(categorySvg("oil").innerHTML);
    expect(svgOf("in_season_honey").innerHTML).toBe(categorySvg("honey").innerHTML);
  });
  it("neither is the certificate glyph (the badge is from the calendar, not a check)", () => {
    const cert = svgOf("cert_olive_oil_board").innerHTML;
    expect(svgOf("in_season_oil").innerHTML).not.toBe(cert);
    expect(svgOf("in_season_honey").innerHTML).not.toBe(cert);
  });
});
