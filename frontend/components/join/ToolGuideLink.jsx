// @ts-check
/**
 * Module:   join/ToolGuideLink
 * Purpose:  the one look of a help link on a dashboard screen. With no
 *           `label` it is «איך זה עובד?» with the question mark: the one
 *           help link of a tool's screen, to that tool's guide (Sapir
 *           01/01/2027: one wording everywhere). With a `label` it names a
 *           specific article («איך לצלם בטלפון: המדריך המלא») or «איך זה נראה ללקוחות» (MEH-4821). A plain text
 *           link, not a second button (MEH-4467). On a tool's screen it sits
 *           in the row under the heading; in a card, under the text it explains.
 * Does NOT: explain a word in place: «מה זה?» (components/WhatsThis.jsx)
 *           opens a short text beside a card or a field.
 * Related:  components/HubFaqLink.jsx (the same words on the public lists).
 * History:  MEH-4316 (creation, 2026-12-04).
 */
import { Question } from "@phosphor-icons/react/ssr";
import { useTranslations } from "next-intl";
import Link from "@/components/ui/Link";

/** @param {{ href: string, label?: import("react").ReactNode, testId: string, className?: string }} props */
export default function ToolGuideLink({ href, label, testId, className = "" }) {
  const t = useTranslations("hub_faq");
  return (
    <Link
      href={href}
      data-testid={testId}
      className={`inline-flex items-center gap-1.5 min-h-touch text-sm font-medium ${className}`}
    >
      {label ?? <><Question size={16} aria-hidden="true" />{t("list_link")}</>}
    </Link>
  );
}
