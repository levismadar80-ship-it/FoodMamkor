// @ts-check
/**
 * Module:   TermsMailLink
 * Purpose:  The mailto link of the two terms pages (/terms and
 *           /terms/business): the contact address, underlined, read LTR.
 *           The address stays on one line, whole: inside a sentence the
 *           <wbr> of ui/EmailAddress split it on a computer (it breaks even
 *           under whitespace-nowrap), and at 192px it fits any phone.
 * Does NOT: style the /privacy link, which has its own look (LegalPage note).
 * Related:  app/[locale]/terms/page.js, app/[locale]/terms/business/page.js.
 * History:  MEH-4815 (moved out of terms/page.js when the business terms got
 *           their own page).
 */
import ExternalLink from "@/components/ui/ExternalLink";

/** @param {{ email: string }} props */
export default function TermsMailLink({ email }) {
  return (
    <ExternalLink
      href={`mailto:${email}`}
      className="tap-area inline-block max-w-full [overflow-wrap:anywhere] text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
      dir="ltr"
    >
      {email}
    </ExternalLink>
  );
}
