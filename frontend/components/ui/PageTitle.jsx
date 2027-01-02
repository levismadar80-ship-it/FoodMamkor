// @ts-check
/**
 * PageTitle — the one h1 of a page, sized by KIND (MEH-4469).
 *
 * Module:   PageTitle
 * Purpose:  A page's h1 takes its size from what kind of page it is (`kind`), never
 *           from classes written at the call site. Four kinds:
 *             kind="tool"  a working screen: business dashboard, admin,
 *                          account. headline-md size (24px), bold.
 *             kind="page"  a public content or landing page. headline-lg,
 *                          bold, 32px.
 *             kind="card"  the name of a business on its own page: 24px on a
 *                          phone, beside the logo in the card; 32px from md
 *                          and 48px from lg, where it lies on the photo.
 *                          A long name goes one step down by itself.
 *             kind="hero"  the one display title of a front page.
 *                          headline-lg on a phone, headline-display (48px)
 *                          from md.
 * Does NOT: take a size, weight or family class — `className` is for layout
 *           (margin, alignment, width); the colour is `tone`.
 * Why:      the 08/12/2026 sweep measured eight h1 sizes across 67 pages
 *           (20 to 48px at 390); the dashboard alone had five. Each page had
 *           picked its own classes. Same fix as SectionHeading (MEH-3020) for
 *           h2. Guard: __tests__/PageTitleRatchet.test.js.
 */
const ROLE_CLASS = {
  // A list whose filter row already names the place or the diet: its count is its title (MEH-4821).
  count: "text-base font-semibold leading-snug",
  // The name of one thing on its own page (EntityHead): in the card on a phone.
  entity: "font-headline-md text-headline-md lg:font-headline-lg lg:text-headline-lg font-bold leading-tight",
  tool: "font-headline-md text-headline-md font-bold leading-tight",
  page: "font-headline-lg text-headline-lg font-bold leading-tight",
  card: "font-headline-md text-headline-md md:font-headline-display md:text-headline-lg lg:text-headline-display font-bold leading-tight",
  // The same name when it is long (28/12, Sapir): one step down at every width,
  // so it stays whole.
  cardLong: "font-headline-md text-xl md:text-headline-md lg:font-headline-lg lg:text-headline-lg font-bold leading-tight",
  // A display title on a phone is 32px: 48px Hebrew wraps a short title onto
  // three lines at 390 (the about hero was clamp(28px…52px) for that reason).
  hero: "font-headline-display text-headline-lg md:text-headline-display font-bold leading-[1.05] tracking-tight",
};

// Past this a name takes three lines on a phone. The longest on the site is 24
// today; the field allows 200.
export const LONG_NAME = 32;

// The title's ink: dark on every page (Sapir 29/12/2026; the join, help and
// guide pages were green), cream on the dark hub band. Nothing else picks one.
const TONE_CLASS = {
  default: "text-text",
  onDark: "text-background",
  // Dark on the phone's white card, cream from md, where it lies on the photo.
  onPhoto: "text-text md:text-background",
};

/**
 * @param {{ kind?: "count" | "tool" | "page" | "card" | "hero" | "entity", tone?: "default" | "onDark" | "onPhoto", className?: string, children: import("react").ReactNode, "data-testid"?: string } & Omit<import("react").HTMLAttributes<HTMLHeadingElement>, "className" | "children">} props
 */
export default function PageTitle({ kind = "page", tone = "default", className = "", children, ...rest }) {
  // A title can carry what someone typed (a search, a business name): one long
  // word must wrap inside the page, never widen it (320px, flows/16).
  const size = kind === "card" && String(children).length > LONG_NAME ? "cardLong" : kind;
  return (
    <h1 className={`${ROLE_CLASS[size] ?? ROLE_CLASS.page} ${TONE_CLASS[tone] ?? TONE_CLASS.default} [overflow-wrap:anywhere] ${className}`} {...rest}>
      {children}
    </h1>
  );
}

// The stories draw every key, so a new look shows up there by itself.
export { ROLE_CLASS as TITLE_KINDS, TONE_CLASS as TITLE_TONES };
