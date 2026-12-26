// @ts-check
/**
 * Module: PolicyNotice
 * Purpose: «we updated the terms and the privacy policy», the first line of
 * every page until lib/policy-notice.js says it is over. The line is one short
 * sentence; pressing it opens what changed, with the links (Sapir 26/12/2026:
 * the full list was three rows on a phone).
 *
 * Server markup with no handlers (<details> opens by itself), so it is in the first paint and moves
 * nothing. /map sizes its shell to the screen, so app/globals.css leaves the
 * line out there. data-nosnippet keeps it out of search results. Prefetch is
 * off as in all site chrome (MEH-2850).
 * z-decor keeps the shade behind the home logo off the line. The links sit
 * inside the opened part, not in <summary>, where a press would do two things.
 */
import { Link } from "@/i18n/navigation";
import DisclosureRow from "@/components/ui/DisclosureRow";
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
const LINE = {
  more: (/** @type {Chunks} */ chunks) => <span className="inline-block text-primary font-semibold">{chunks}</span>,
};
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
    <div data-policy-notice="" data-nosnippet="" className="relative z-decor print:hidden bg-background-alt text-text border-b border-border px-2">
      <DisclosureRow look="strip" label={<span className="font-normal">{t.rich("policy_notice", LINE)}</span>}>
        <p>{t.rich("policy_notice_changes", PAGES)}</p>
      </DisclosureRow>
    </div>
  );
}
