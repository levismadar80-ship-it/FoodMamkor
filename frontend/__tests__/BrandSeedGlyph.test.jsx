import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { BrandSeedGlyph, PRESSED_CREAM } from "@/components/icons/BrandSeedGlyph";
import { chipIcon, badgeIcon } from "@/lib/chip-icons";
import { SEEDS_DARK, SEEDS_LIGHT } from "@/lib/brand-seeds";

// «הזמנה במהמקור» shows the logo's seeds (Sapir 15/12), on the chip, the
// sheet row and the card badge alike.
describe("BrandSeedGlyph", () => {
  it("draws the five seeds in logo colours, the green one through --seed-green", () => {
    const { container } = render(<BrandSeedGlyph size={14} />);
    const paths = container.querySelectorAll("path");
    expect(paths).toHaveLength(5);
    expect(paths[0].getAttribute("style")).toContain(`var(--seed-green, ${SEEDS_LIGHT[0].fill})`);
    expect([...paths].slice(1).map((p) => p.getAttribute("fill"))).toEqual(SEEDS_LIGHT.slice(1).map((s) => s.fill));
    expect(container.querySelector("svg").getAttribute("width")).toBe("14");
  });

  it("turns the green seed cream on a pressed (dark green) chip", () => {
    expect(PRESSED_CREAM).toContain(SEEDS_DARK[0].fill);
    const { container } = render(<BrandSeedGlyph />);
    expect(container.querySelector("svg").getAttribute("class")).toContain(PRESSED_CREAM);
  });

  it("leaves hiding to the chip's wrapper span, as a Phosphor glyph does (home-01 counts one aria-hidden per chip)", () => {
    const hidden = (key) => render(<span>{chipIcon(key)}</span>).container.querySelectorAll('[aria-hidden="true"]').length;
    expect(hidden("site_orders")).toBe(hidden("has_delivery"));
    expect(hidden("site_orders")).toBe(0);
  });

  it("is the glyph of site_orders on the chip and the badge", () => {
    for (const el of [chipIcon("site_orders"), badgeIcon("site_orders")]) {
      const { container } = render(el);
      expect(container.querySelector('svg[data-glyph="brand-seeds"]')).not.toBeNull();
    }
  });
});
