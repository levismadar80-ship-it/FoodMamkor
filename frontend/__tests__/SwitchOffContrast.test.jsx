/**
 * The off switch must be visible (MEH-3816, design sweep #28).
 *
 * WCAG 1.4.11 asks 3:1 for the parts that show a control's state. The off
 * track was `bg-border` (#e5dfd3): 1.17:1 on the cream page, so an off
 * switch read as disabled. This renders the real track, reads the colour
 * token it uses, and measures it against the page, the card and the knob.
 */
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { SwitchTrack } from "@/components/ui/Switch";
import tokens from "../tailwind.tokens.json";

const COLORS = tokens.theme.extend.colors;

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

function trackColor(on) {
  const { container } = render(<SwitchTrack on={on} />);
  // The track is a decorative span with no role or text to query it by.
  // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
  const track = container.querySelector("[data-switch-track]");
  const bg = [...track.classList].find((c) => c.startsWith("bg-"));
  const hex = COLORS[bg.slice(3)];
  expect(hex, `${bg} is a colour token`).toMatch(/^#[0-9a-f]{6}$/i);
  return hex;
}

describe("MEH-3816 — the switch track shows its state at 3:1", () => {
  for (const on of [false, true]) {
    it(`${on ? "on" : "off"}: against the page, a card and the white knob`, () => {
      const track = trackColor(on);
      for (const behind of [COLORS.background, COLORS.surface]) {
        expect(ratio(track, behind)).toBeGreaterThanOrEqual(3);
      }
      expect(ratio(track, COLORS.surface)).toBeGreaterThanOrEqual(3); // the knob is bg-surface
    });
  }
});
