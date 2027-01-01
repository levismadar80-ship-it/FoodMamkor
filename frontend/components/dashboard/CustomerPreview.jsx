// @ts-check
"use client";
/**
 * Module:   CustomerPreview
 * Purpose:  The one frame around «כך זה ייראה ללקוחות» in an owner's form: the
 *           title, the box, and what the customer will see, from values that
 *           are not saved yet.
 * Does NOT: draw the content. The caller passes the customer's own component,
 *           so a preview cannot drift from the page. Nor frame a whole page
 *           (producer/dashboard/preview) or a table of new prices (BulkPricePanel).
 * Related:  ContactPreview · OptionGroupPreview · ProductPreview ·
 *           RescueBagPreview · producer/dashboard/punch-card/page.js.
 *           Guard: __tests__/CustomerPreviewFrame.test.js
 * History:  MEH-4821 (creation; three frames with three titles became one)
 */
import { useId } from "react";
import { Eye } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import { INERT_PRESENT } from "@/lib/inert-attr";
import { PreviewModeProvider } from "@/lib/preview-mode";

/**
 * @param {{
 *   children: import("react").ReactNode,
 *   testId: string,
 *   tryable?: boolean,
 *   note?: string,
 *   footer?: import("react").ReactNode,
 *   className?: string,
 * }} props `tryable`: the owner may press what is inside (it must lead nowhere
 *   and save nothing); otherwise it is a look only. `footer` stays pressable.
 */
export default function CustomerPreview({ children, testId, tryable = false, note, footer, className = "" }) {
  const t = useTranslations("customer_preview");
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={`rounded-lg border border-border bg-background p-3 ${className}`} data-testid={testId}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p id={titleId} className="flex items-center gap-2 text-sm font-medium text-text">
          <Eye size={18} className="shrink-0 text-primary" aria-hidden="true" />
          {t("title")}
        </p>
        {note && <span className="rounded-full bg-surface px-2 py-0.5 text-compact text-fg-muted">{note}</span>}
      </div>
      {/* inert (MEH-3999): no link, button or dialler inside can be reached. */}
      <div inert={tryable ? undefined : INERT_PRESENT}>
        <PreviewModeProvider>{children}</PreviewModeProvider>
      </div>
      {footer}
    </section>
  );
}
