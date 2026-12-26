// @ts-check
/**
 * Module:   LandingChipNav
 * Purpose:  The «more pages like this» chip row at the bottom of a landing
 *           page (MEH-1204 §B internal linking), for the MEH-4406 category
 *           and region pages. Renders nothing for an empty list.
 * Does NOT: decide which chips exist — the page passes only targets that pass
 *           the threshold, so no chip points at a 404.
 * Related:  app/[locale]/producers/[category]/[region]/page.js (the same chip
 *           markup, inline there).
 * History:  MEH-4406 (creation, 2026-12-07).
 */
import { Link } from "@/i18n/navigation";
import Heading from "@/components/ui/Heading";

const CHIP_CLASS =
  "inline-flex items-center min-h-touch md:min-h-8 rounded-full border border-border bg-surface px-4 py-2 text-sm text-fg transition-colors hover:border-primary hover:text-primary";

/**
 * @param {{ heading: string, testId: string, links: { key: string, href: string, label: string }[] }} props
 */
export default function LandingChipNav({ heading, testId, links }) {
  if (!links.length) return null;
  return (
    <nav aria-label={heading} className="mt-8" data-testid={testId}>
      <Heading level={2} size={4} variant="sans">
        {heading}
      </Heading>
      <ul className="mt-3 flex flex-wrap gap-2">
        {links.map((link) => (
          <li key={link.key}>
            {/* Anchor text is the target's full H1 (MEH-1204 §B). */}
            <Link href={link.href} className={CHIP_CLASS}>
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
