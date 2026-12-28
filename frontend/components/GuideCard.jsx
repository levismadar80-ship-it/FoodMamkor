// @ts-check
/**
 * Module:   GuideCard
 * Purpose:  One business guide as a row: title, preview, read time. The whole row
 *           is the link, so it carries an arrow and no repeated «read» line.
 *           The guides index lists them. (A guide's «מדריכים נוספים» uses
 *           short rows instead since design pass 3, 10/12.)
 * Does NOT: fetch or pick guides — the caller passes one entry of
 *           BUSINESS_GUIDES (lib/owner-guides.js) and the strings.
 * Related:  app/[locale]/about/for-businesses/guides/page.js (index).
 * History:  1/12/2026 — moved out of the index page when a second screen
 *           needed the same card (rule of two, MEH-3612). Refs MEH-4121.
 */
import { ArrowLeft } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import { guidePath } from "@/lib/owner-guides";
import Heading from "@/components/ui/Heading";

/**
 * @param {{
 *   guide: { slug: string },
 *   minutes: string, title: string, preview: string,
 *   headingLevel?: "h2" | "h3",
 *   href?: string,
 * }} props
 *   `href`: a guide that is not an article (a /join explainer, 22/12/2026).
 */
export default function GuideCard({ guide, minutes, title, preview, headingLevel = "h2", href }) {
  return (
    <Link
      href={href ?? guidePath(guide.slug)}
      data-testid={`guide-card-${guide.slug}`}
      className="group flex items-start gap-4 rounded-sm py-5 focus-ring"
    >
      <span className="min-w-0 flex-1">
        <Heading level={headingLevel === "h3" ? 3 : 2} size={3} className="underline-offset-4 group-hover:underline">{title}</Heading>
        <span className="mt-1 block max-w-[31em] leading-relaxed text-text/85">{preview}</span>
        <span className="mt-1.5 block text-sm text-fg-muted">{minutes}</span>
      </span>
      <ArrowLeft size={20} aria-hidden="true" className="mt-1 shrink-0 text-primary ltr:rotate-180" />
    </Link>
  );
}
