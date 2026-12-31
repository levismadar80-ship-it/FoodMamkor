// @ts-check
/**
 * Module:   GuideHelpLine
 * Purpose:  One line at the end of every business guide: stuck? write to the
 *           team on WhatsApp (Sapir 7/12/2026, «שאם צריכים עזרה יכולים
 *           לפנות אליי»). The number is the site's support number, the same
 *           one /contact and SupportContactSheet use.
 * Does NOT: open the support sheet — a guide is a public server page; the
 *           sheet (components/SupportContactSheet.jsx) is a dashboard dialog.
 *           Also GuideExternalLink: a `link` block in a guide, a page outside
 *           the site (WhatsApp's own help), opened in a new tab.
 * History:  MEH-4405 (creation).
 */
import Link from "@/components/ui/Link";
import { env } from "@/lib/env";
import { getWhatsAppChatHref } from "@/lib/utils";
import { uiNames } from "@/components/ui/UiNames";

/** @param {{ text: string, linkText: string, newWindow: string }} props  guides.article.help_text / help_link, a11y.new_window */
export default function GuideHelpLine({ text, linkText, newWindow }) {
  // REUSES: components/SupportContactSheet.jsx — same number, same fallback.
  const href = getWhatsAppChatHref(env.NEXT_PUBLIC_SUPPORT_PHONE || "972500000000");
  return (
    <p className="mb-6 text-base leading-relaxed text-text/90" data-testid="guide-help">
      {text}{" "}
      <Link href={href} target="_blank" rel="noopener noreferrer" data-testid="guide-help-whatsapp">
        {linkText}
        <span className="sr-only"> ({newWindow})</span>
      </Link>
    </p>
  );
}

/** @param {{ href: string, text: string, newWindow: string }} props */
export function GuideExternalLink({ href, text, newWindow }) {
  return (
    <p className="mb-3 text-base sm:text-lg leading-[1.8]">
      <Link className="tap-area" href={href} target="_blank" rel="noopener noreferrer">
        {uiNames(text)}
        <span className="sr-only"> ({newWindow})</span>
      </Link>
    </p>
  );
}
