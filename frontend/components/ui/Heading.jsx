// @ts-check
/**
 * Heading — typographic scale primitive (MEH-602).
 *
 * Module:   Heading
 * Purpose:  Render h1-h4 with the project's font tokens so pages stop repeating
 *           inline `font-headline-* text-* font-bold` triplets. Net-new atom.
 * Does NOT: take a colour, size or weight in `className`: the ink is `tone`, the
 *           size is `size`. A text colour in `className` still replaces the ink
 *           until the last screen moves (MEH-4467).
 * Related:  ProducerCard.jsx:283 (font-headline-md title),
 *           tailwind.tokens.json (font families/sizes).
 * History:  MEH-602 (creation); MEH-1567 (dropped the ParallaxQuote.jsx
 *           font-headline-display ref — that component was deleted); MEH-4098
 *           (optional `size`).
 *
 * level   : 1 | 2 | 3 | 4  → semantic tag h1…h4 (and default size step)
 * size    : 1 | 2 | 3 | 4 | 5 → optional size step when it differs from the tag
 *           (MEH-4098: a card title that is an h2 in the outline but card-sized).
 *           A card, sheet or form-step title is 3 (18px), a small card's 4 (16px),
 *           a group label inside a card 5 (14px).
 * tone    : default | primary | muted | danger | onDark (HEADING_TONE)
 * variant : editorial (Frank Ruhl headline) | hero (display headline) | sans
 *           (DM Sans body face)
 *
 * `hero` always uses the display size regardless of level; the semantic tag
 * still follows `level` so document outline stays correct.
 *
 * @example
 * <Heading level={1} variant="hero">מהמקור</Heading>
 * <Heading level={3} variant="editorial">שם העסק</Heading>
 */
import { HEADING_TONE, TEXT_COLOR } from "./SectionHeading";

const LEVEL_TAG = { 1: "h1", 2: "h2", 3: "h3", 4: "h4" };

const VARIANT_FONT = {
  editorial: "font-headline-md",
  hero: "font-headline-display",
  sans: "font-body-lg",
};

const LEVEL_SIZE = {
  1: "text-headline-lg",
  2: "text-headline-md",
  3: "text-body-lg",
  4: "text-body-md",
  5: "text-sm",
};

export default function Heading({
  level = 2,
  size: sizeStep = undefined,
  variant = "editorial",
  tone = "default",
  className = "",
  children,
  ...rest
}) {
  const Tag = LEVEL_TAG[level] || "h2";
  const size = variant === "hero" ? "text-headline-display" : LEVEL_SIZE[sizeStep ?? level] || LEVEL_SIZE[2];

  return (
    <Tag
      className={[
        TEXT_COLOR.test(className) ? "font-bold leading-snug" : `${HEADING_TONE[tone] ?? HEADING_TONE.default} font-bold leading-snug`,
        VARIANT_FONT[variant] || VARIANT_FONT.editorial,
        size,
        className,
      ].join(" ")}
      {...rest}
    >
      {children}
    </Tag>
  );
}
