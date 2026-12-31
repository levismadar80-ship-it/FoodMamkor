// @ts-check
/**
 * Module:   GuideDashboardLink
 * Purpose:  Inside a business guide: a screenshot of the dashboard place the
 *           text is talking about, and a link that opens that exact place.
 *           The screenshots are of the Hebrew dashboard, so another language
 *           gets the link alone. One set of pictures, on purpose: light and
 *           Hebrew (Sapir, 24/12/2026, MEH-4467).
 * Does NOT: decide where it goes (lib/guide-dashboard-links.js), or handle a
 *           signed-out reader — the dashboard sends her to /login?redirect=
 *           and back to the same path (DashboardLayoutClient.jsx).
 * Related:  components/GuideArticle.jsx (renders it as a `dashboard` block).
 * History:  1/12/2026 (creation). Refs MEH-4121.
 */
import Image from "next/image";
import { useLocale } from "next-intl";
import { Link } from "@/i18n/navigation";
// Server-rendered inside GuideArticle: the /ssr build has no React context.
import { CaretLeft } from "@phosphor-icons/react/ssr";
import { isDefaultLocale } from "@/i18n/languages";

/** Shown at phone width even on desktop: the screenshot is a 390px screen. */
const SHOT_WIDTH = 360;

/**
 * @param {{
 *   place: { href: string, image: string, width: number, height: number },
 *   label: string, testId: string,
 * }} props
 */
export default function GuideDashboardLink({ place, label, testId }) {
  const showShot = isDefaultLocale(useLocale());
  // One link for the screenshot and its label: one tab stop, one name. The
  // screenshot is decorative (alt=""): the label already names the place, and
  // an alt would make a screen reader say it twice.
  return (
    <div className={`my-6${showShot ? " max-w-[360px]" : ""}`} data-testid={testId}>
      <Link href={place.href} className="group block focus-visible:outline-none focus-visible:ring-2 rounded-lg">
        {showShot && (
          <Image
            src={place.image}
            alt=""
            width={SHOT_WIDTH}
            height={Math.round((SHOT_WIDTH * place.height) / place.width)}
            sizes="360px"
            className="w-full h-auto rounded-lg border border-border bg-surface-card"
          />
        )}
        <span className={`${showShot ? "mt-2" : "min-h-touch md:min-h-8"} inline-flex items-center gap-1.5 text-base font-semibold text-primary group-hover:text-primary-dark underline-offset-4 group-hover:underline group-focus-visible:underline`}>
          {label}
          {/* Points forward: left in Hebrew, flipped for English (OwnerRow.jsx:34). */}
          <CaretLeft size={16} weight="bold" aria-hidden="true" className="shrink-0 ltr:rotate-180" />
        </span>
      </Link>
    </div>
  );
}
