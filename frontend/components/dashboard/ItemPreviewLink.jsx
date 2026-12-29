// @ts-check
/**
 * Module:   dashboard/ItemPreviewLink
 * Purpose:  «איך זה נראה ללקוחות» on an event / workshop row: a quiet link
 *           beside the date, because the row's buttons already fill a phone's
 *           width.
 * Does NOT: show on an ended or cancelled row (the caller decides).
 * Related:  components/ItemPreviewBar.jsx (where it leads)
 * History:  MEH-4316 (creation, 26/12/2026).
 */
import { useTranslations } from "next-intl";
import { Eye } from "@phosphor-icons/react";
import Link from "@/components/ui/Link";

/** @param {{ kind: "events" | "experiences", id: string, title: string }} props */
export default function ItemPreviewLink({ kind, id, title }) {
  const t = useTranslations("dashboard.producer.orders");
  return (
    <Link
      href={`/${kind}/${id}?preview=1`}
      data-testid="item-preview-link"
      className="inline-flex items-center gap-1.5 min-h-touch text-sm font-medium"
    >
      <Eye size={16} aria-hidden="true" />
      {t("preview_link")}
      <span className="sr-only">: {title}</span>
    </Link>
  );
}
