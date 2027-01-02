// @ts-check
/**
 * Module:   LandingFilterRow
 * Purpose:  One scrolling row of filters above a landing page's list: the one
 *           this page stands for, lit and with an x that leads to the page
 *           without it, then its siblings. The look is the chip of
 *           /producers (ui/discovery-chip.js); each one is a plain link, so a
 *           crawler follows it and it works before the scripts load.
 * Touches:  none.
 * Does NOT: decide which pages exist (lib/region-pages.js, lib/diet-pages.js).
 * Related:  components/landing/LandingListingPage.jsx, app/[locale]/producers/diet.
 * History:  MEH-4821 (Sapir 31/12/2026: the place belongs in the filters «with
 *           an x», and the diet page should filter like the categories).
 */
import { X } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import { DISCOVERY_CHIP, DISCOVERY_CHIP_IDLE, DISCOVERY_CHIP_SELECTED } from "@/components/ui/discovery-chip";

/**
 * @param {{
 *   label: string, testId: string,
 *   current?: { label: string, href: string, removeLabel: string } | null,
 *   links: { key: string, href: string, label: string, srRest?: string }[],
 * }} props `srRest` completes the name for whoever hears or crawls the link by itself.
 */
export default function LandingFilterRow({ label, testId, current = null, links }) {
  if (!current && links.length === 0) return null;
  return (
    <nav aria-label={label} data-testid={testId} className="-mx-4 mt-3 overflow-x-auto overscroll-x-none px-4 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <ul className="flex w-max gap-2 md:w-auto md:flex-wrap">
        {current && (
          <li>
            <Link href={current.href} aria-label={current.removeLabel} data-testid={`${testId}-current`} className={`${DISCOVERY_CHIP} ${DISCOVERY_CHIP_SELECTED}`}>
              {current.label}
              <X size={14} weight="bold" aria-hidden="true" />
            </Link>
          </li>
        )}
        {links.map((link) => (
          <li key={link.key}>
            <Link href={link.href} className={`${DISCOVERY_CHIP} ${DISCOVERY_CHIP_IDLE}`}>
              {link.label}
              {link.srRest && <span className="sr-only"> {link.srRest}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
