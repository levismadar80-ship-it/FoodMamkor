// @ts-check
/**
 * Module:   GuideCard
 * Purpose:  One business guide as a card: read time, title, preview, «לקריאה».
 *           The guides index lists them. (A guide's «מדריכים נוספים» uses
 *           short rows instead since design pass 3, 10/12.)
 * Does NOT: fetch or pick guides — the caller passes one entry of
 *           BUSINESS_GUIDES (lib/owner-guides.js) and the strings.
 * Related:  app/[locale]/about/for-businesses/guides/page.js (index).
 * History:  1/12/2026 — moved out of the index page when a second screen
 *           needed the same card (rule of two, MEH-3612). Refs MEH-4121.
 */
import { Link } from "@/i18n/navigation";
import { guidePath } from "@/lib/owner-guides";

/**
 * @param {{
 *   guide: { slug: string },
 *   minutes: string, title: string, preview: string, cta: string,
 *   headingLevel?: "h2" | "h3",
 *   href?: string,
 * }} props
 *   `href`: a guide that is not an article (a /join explainer, 22/12/2026).
 */
export default function GuideCard({ guide, minutes, title, preview, cta, headingLevel = "h2", href }) {
  const Heading = headingLevel;
  return (
    <Link
      href={href ?? guidePath(guide.slug)}
      data-testid={`guide-card-${guide.slug}`}
      className="block rounded-lg border border-border bg-surface-card p-5 sm:p-6 transition focus-visible:outline-none focus-visible:ring-2"
    >
      <p className="text-2xs sm:text-xs mb-2 text-accent">{minutes}</p>
      <Heading className="font-headline-md mb-2 text-primary-dark text-xl font-bold">{title}</Heading>
      <p className="text-base sm:text-base leading-relaxed mb-3 text-text/90">{preview}</p>
      <span className="inline-flex items-center gap-2 text-sm text-primary font-semibold">{cta}</span>
    </Link>
  );
}
