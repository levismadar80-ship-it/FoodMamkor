// @ts-check

/**
 * The one surface of a discovery card: a business, a group buy, an offer.
 *
 * Sapir 15/12/2026: a white box on the cream page, with no border line and no
 * rule inside. The tonal step between the surface and the page is the whole
 * edge (DESIGN.md «flat, tonal»: no shadow on a card), so a card with no
 * photo keeps its shape. Every card a visitor browses takes its box from
 * here, so the radius and the fill cannot drift apart again (three radii
 * were live on 15/12: 20, 16 and 12px).
 *
 * Not for the /map card: its selected state is a border in the category
 * colour (MEH-1243, «Pin-Echo»), and it sits on the map, not on the page.
 */
export const CARD_SURFACE = "bg-surface-card rounded-xl overflow-hidden";

/** Hover for a card whose whole box is a link or has a click handler. */
export const CARD_SURFACE_HOVER = "transition-shadow duration-base ease-quart hover:ring-1 hover:ring-primary";
