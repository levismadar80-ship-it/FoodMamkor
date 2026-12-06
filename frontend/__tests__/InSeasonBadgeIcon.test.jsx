/**
 * MEH-4356 — «בעונה» carries a glyph that says of what: a drop for olive oil,
 * a honeycomb cell for honey (Sapir 06/12: glyph, not new words).
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { badgeIcon } from "@/lib/chip-icons";

const svgOf = (key) => render(<span>{badgeIcon(key, 12)}</span>).container.querySelector("svg");

describe("in-season badge glyphs (MEH-4356)", () => {
  it("oil and honey each render a glyph", () => {
    expect(svgOf("in_season_oil")).not.toBeNull();
    expect(svgOf("in_season_honey")).not.toBeNull();
  });
  it("the two glyphs differ, so the card tells oil from honey", () => {
    expect(svgOf("in_season_oil").innerHTML).not.toBe(svgOf("in_season_honey").innerHTML);
  });
  it("neither is the certificate glyph (the badge is from the calendar, not a check)", () => {
    const cert = svgOf("cert_olive_oil_board").innerHTML;
    expect(svgOf("in_season_oil").innerHTML).not.toBe(cert);
    expect(svgOf("in_season_honey").innerHTML).not.toBe(cert);
  });
});
