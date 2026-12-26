// @ts-check
/**
 * Module: PolicyNotice
 * Purpose: «we updated the terms and the privacy policy», the first line of
 * every page until lib/policy-notice.js says it is over.
 *
 * Server markup with no handlers, so it is in the first paint and moves
 * nothing. /map sizes its shell to the screen, so app/globals.css leaves the
 * line out there. data-nosnippet keeps it out of search results. Prefetch is
 * off as in all site chrome (MEH-2850).
 * z-decor keeps the shade behind the home logo off the line; the links have no
 * tap-area, since the lines sit closer than 44px and one would cover the other.
 */
import { Link } from "@/i18n/navigation";
import { policyNoticeShows } from "@/lib/policy-notice";

/** @param {{ href: string, children: import("react").ReactNode }} props */
function PolicyLink({ href, children }) {
  return (
    <Link prefetch={false} href={href} className="underline text-primary hover:text-primary-dark focus-ring rounded-sm">
      {children}
    </Link>
  );
}

/** @typedef {import("react").ReactNode} Chunks */
const PAGES = {
  terms: (/** @type {Chunks} */ chunks) => <PolicyLink href="/terms">{chunks}</PolicyLink>,
  privacy: (/** @type {Chunks} */ chunks) => <PolicyLink href="/privacy">{chunks}</PolicyLink>,
  business: (/** @type {Chunks} */ chunks) => <PolicyLink href="/terms/business">{chunks}</PolicyLink>,
};

/**
 * @param {{ t: any, today: string }} props `t`: the layout's translator;
 *   `today`: Israel date of the render
 */
export default function PolicyNotice({ t, today }) {
  if (!policyNoticeShows(today)) return null;
  return (
    <div data-policy-notice="" data-nosnippet="" className="relative z-decor print:hidden bg-background-alt text-text border-b border-border px-4 py-2.5 text-center">
      <p className="mx-auto max-w-2xl text-sm leading-relaxed text-balance">{t.rich("policy_notice", PAGES)}</p>
    </div>
  );
}
