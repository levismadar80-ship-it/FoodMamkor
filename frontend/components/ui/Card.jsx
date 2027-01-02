// @ts-check
/**
 * Card: the white box around one subject (MEH-602, rewritten MEH-4467).
 *
 * Module:   Card
 * Purpose:  One owner for the site's static white panel: white ground, hairline
 *           border, `rounded-lg` (DESIGN.md «One radius per surface kind»). Until
 *           24/12 about 130 screens wrote these classes by hand, and the same box
 *           came out with 12px corners on admin screens and 16px on the others.
 * Does NOT: navigate, or draw the cards a visitor browses. Those are borderless
 *           and belong to ui/cardSurface.js (ProducerCard, OfferCard). A small row
 *           inside a list (`rounded-md`), a chip, a field and a popover are not
 *           cards either.
 * Related:  ui/Heading.jsx (the title inside), ui/FoldCard.jsx, ui/FormSection.jsx,
 *           scripts/codemods/card.mjs. A hand-written copy fails the
 *           `design-system/no-html-card` ratchet.
 *
 * as      : the tag (section, li, form, details, article…), default div
 * padding : md 16px · lg 20px · xl 24px · wide 16px, 24px from the md breakpoint, narrower
 *           sides under 320px (a page zoomed to 400%)
 * tone    : default (hairline) | highlight (green border: the one card to act on)
 * className is for layout (margin, gap, width, text alignment), never a new
 * ground, border colour or radius.
 *
 * @example
 * <Card as="section" aria-labelledby="x" padding="lg" className="mb-6">
 *   <Heading level={2} size={3} id="x">שעות פתיחה</Heading>
 * </Card>
 */
import { forwardRef } from "react";
import { surfaceLook } from "./surface-look";

const PADDING = { md: "p-4", lg: "p-5", xl: "p-6", wide: "py-4 px-[min(1rem,5vw)] md:p-6" };
const TONE = { default: surfaceLook("white", "card"), highlight: surfaceLook("white", "card", "strong") };

/** @type {import("react").ForwardRefExoticComponent<{ as?: import("react").ElementType, padding?: "md" | "lg" | "xl" | "wide", tone?: "default" | "highlight", className?: string, children?: import("react").ReactNode, [key: string]: unknown }>} */
const Card = forwardRef(/** @param {any} props @param {any} ref */ function Card({ as: Tag = "div", padding = "md", tone = "default", className = "", children, ...rest }, ref) {
  return (
    <Tag
      ref={ref}
      className={`${TONE[tone] ?? TONE.default} ${PADDING[padding] ?? PADDING.md}${className ? ` ${className}` : ""}`}
      {...rest}
    >
      {children}
    </Tag>
  );
});

export default Card;

// The stories draw every key, so a new look shows up there by itself.
export { PADDING as CARD_PADDINGS, TONE as CARD_TONES };
