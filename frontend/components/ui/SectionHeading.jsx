// @ts-check
/**
 * SectionHeading — the one heading for a section of a page (MEH-3020).
 *
 * Module:   SectionHeading
 * Purpose:  A section's h2 takes its size from a named ROLE, never from
 *           classes written at the call site. Three roles (DESIGN.md «Section
 *           headings»):
 *             size="page"    (default) a row on a front / landing page — home,
 *                            /about, /about/process, /join. headline-lg,
 *                            Frank Ruhl 900, 32px.
 *             size="content" a section inside a content page — business page,
 *                            event, recipe, legal pages. Frank Ruhl 700, 24px.
 *             size="tool"    a section under a 24px tool title (PageTitle
 *                            kind="tool"): /favorites, /my-orders, /settings. DM Sans
 *                            700, 18px, the same as a settings card title, so
 *                            a section never reads as big as its page.
 *           Card, sheet, dialog and form-step titles are not section headings
 *           and stay out of this component.
 * Does NOT: take a size, weight, family or leading class — `className` is for
 *           layout (margin, alignment, width). The ink is `tone`. A colour in
 *           `className` still replaces it until the last screen moves (MEH-4467).
 * Why:      until 13/11 each section chose its own size: on home 24 / 32 / 48
 *           and a 20px sans caption, «גלו לפי קטגוריה» at the h1 display size;
 *           across the site 18 / 20 / 24 and four different clamp() ranges.
 *           MEH-1073 (#1562) snapped each hand-written clamp() to its nearest
 *           token one file at a time, so nothing shared owned the size.
 *           Guards: HomeSectionHeadingGuard.test.js (home, no raw h2) and
 *           SectionHeadingRatchet.test.js (site, the count only shrinks).
 * Related:  Heading.jsx (generic scale), tailwind.tokens.json (headline-lg).
 *
 * @example
 * <SectionHeading id="x-heading">עכשיו בעונה</SectionHeading>
 * <SectionHeading size="content" className="mb-4">שעות פתיחה</SectionHeading>
 */
const SECTION_HEADING_ROLES = {
  page: "font-headline-lg text-headline-lg font-bold leading-tight",
  content: "font-headline-md text-2xl font-bold leading-snug",
  tool: "font-body-lg text-body-lg font-bold leading-snug",
};
export const SECTION_HEADING_CLASSES = `${SECTION_HEADING_ROLES.page} text-text`;

// A text-* class that is a colour, not a size step.
const COLOR = /(^|\s)text-(?!(?:2xs|xs|compact|sm|base|lg|xl|[2-9]xl|headline-|body-|label-|center|start|end|left|right|balance|pretty|wrap|nowrap|ellipsis|clip|\[))[a-z]/;

/** The ink. A heading names a tone; it never writes a colour (MEH-4467). */
export const HEADING_TONE = {
  default: "text-text",
  primary: "text-primary",
  muted: "text-fg-muted",
  danger: "text-danger-700",
  onDark: "text-background",
};
/** @typedef {keyof typeof HEADING_TONE} HeadingTone */

/** @param {{ as?: import("react").ElementType, size?: "page" | "content" | "tool", tone?: HeadingTone, className?: string, children?: import("react").ReactNode, [key: string]: unknown }} props */
export default function SectionHeading({ as: Tag = "h2", size = "page", tone = "default", className = "", children, ...rest }) {
  const role = SECTION_HEADING_ROLES[size] || SECTION_HEADING_ROLES.page;
  const ink = COLOR.test(className) ? "" : ` ${HEADING_TONE[tone] ?? HEADING_TONE.default}`;
  return (
    <Tag
      data-section-heading={size}
      className={`${role}${ink}${className ? ` ${className}` : ""}`}
      {...rest}
    >
      {children}
    </Tag>
  );
}

// ui/Heading asks the same question of its own className.
export { COLOR as TEXT_COLOR };
