// @ts-check
/**
 * Module:   picked-frame
 * Purpose:  The selected look on /map (MEH-1243, Pin-Echo): a frame in the
 *           category's colour and a 6% wash of it. MapProducerCard uses the
 *           wash on its own; `pickedFrameStyle` puts both around the card and
 *           the picked panel together, so the picked business reads as one card
 *           (Sapir 2/1/2027).
 * Does NOT: choose the colour (lib/category-registry.js).
 * Related:  app/[locale]/map/components/MobileSheetSelectedCard.jsx (phone),
 *           MapCardList.jsx (computer), components/MapProducerCard.jsx.
 */
import { styleForProducer } from "@/lib/category-registry";

const SELECTED_TINT = 0.06;

/**
 * Hex to rgba; brand green for a malformed value.
 * @param {string} hex
 * @param {number} alpha
 */
function categoryTint(hex, alpha) {
  const h = String(hex || "").replace("#", "");
  if (h.length !== 6) return `rgba(46, 104, 83, ${alpha})`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * The selected card's own border and wash. Inside a frame its caller draws
 * (`framed` false) both are clear. Padding 8→7px: the 1px→2px border swap keeps
 * border+padding at 9px, so nothing jumps.
 * @param {string} color
 * @param {boolean} framed
 */
export function selectedCardStyle(color, framed) {
  return {
    borderWidth: "2px",
    borderColor: framed ? color : "transparent",
    backgroundColor: framed ? categoryTint(color, SELECTED_TINT) : "transparent",
    padding: "7px",
  };
}

/**
 * The chevron's classes: its divider goes when the caller draws the frame.
 * @param {boolean | undefined} active
 * @param {boolean} framed
 */
export function chevronClass(active, framed) {
  const ink = active ? " cat-ink" : "";
  return active && !framed ? ink : ` border-s border-border${ink}`;
}

/**
 * For the box that holds the card and its panel. An outline, not a border, so
 * nothing moves when a card is picked; the wash is a layer over the box's own
 * opaque background, so the map does not show through.
 * @param {any} producer
 */
export function pickedFrameStyle(producer) {
  const { color } = styleForProducer(producer);
  const tint = categoryTint(color, SELECTED_TINT);
  return { outline: `2px solid ${color}`, outlineOffset: "-2px", backgroundImage: `linear-gradient(${tint}, ${tint})` };
}
