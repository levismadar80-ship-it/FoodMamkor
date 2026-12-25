// @ts-check
/**
 * Module:   TermsMailLink
 * Purpose:  The mailto link of the two terms pages (/terms and
 *           /terms/business): the contact address, underlined, read LTR.
 * Does NOT: style the /privacy link, which has its own look (LegalPage note).
 * Related:  app/[locale]/terms/page.js, app/[locale]/terms/business/page.js.
 * History:  MEH-4815 (moved out of terms/page.js when the business terms got
 *           their own page).
 */
import ExternalLink from "@/components/ui/ExternalLink";
import EmailAddress from "@/components/ui/EmailAddress";

/** @param {{ email: string }} props */
export default function TermsMailLink({ email }) {
  return (
    <ExternalLink
      href={`mailto:${email}`}
      className="whitespace-nowrap text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
      dir="ltr"
    >
      <EmailAddress email={email} />
    </ExternalLink>
  );
}
