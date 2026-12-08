// @ts-check
/**
 * PageTitle — the one h1 of a page, sized by KIND (MEH-4469).
 *
 * Module:   PageTitle
 * Purpose:  A page's h1 takes its size from what kind of page it is (`kind`), never
 *           from classes written at the call site. Three kinds:
 *             kind="tool"  a working screen: business dashboard, admin,
 *                          account. headline-md size (24px), Frank Ruhl 900.
 *             kind="page"  a public content or landing page. headline-lg,
 *                          Frank Ruhl 900, 32px.
 *             kind="hero"  the one display title of a front page.
 *                          headline-display, 48px.
 * Does NOT: take a size, weight or family class — `className` is for layout
 *           (margin, alignment, width) and an optional text colour.
 * Why:      the 08/12/2026 sweep measured eight h1 sizes across 67 pages
 *           (20 to 48px at 390); the dashboard alone had five. Each page had
 *           picked its own classes. Same fix as SectionHeading (MEH-3020) for
 *           h2. Guard: __tests__/PageTitleRatchet.test.js.
 */
const ROLE_CLASS = {
  tool: "font-headline-md text-headline-md font-black",
  page: "font-headline-lg text-headline-lg font-black",
  hero: "font-headline-display text-headline-display font-black",
};

/**
 * @param {{ kind?: "tool" | "page" | "hero", className?: string, children: import("react").ReactNode, id?: string, "data-testid"?: string }} props
 */
export default function PageTitle({ kind = "page", className = "", children, ...rest }) {
  return (
    <h1 className={`${ROLE_CLASS[kind] ?? ROLE_CLASS.page} text-text leading-tight ${className}`} {...rest}>
      {children}
    </h1>
  );
}
