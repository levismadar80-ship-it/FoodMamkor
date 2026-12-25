// @ts-check
"use client";

/**
 * Module:   ListLoadError
 * Purpose:  «This list did not load», with «נסו שוב», in the place the list
 *           would be. A failed request is not an empty list: `.catch(() =>
 *           setItems([]))` told a visitor «לא מצאנו בתי עסק» on a 429.
 * Does NOT: fetch or retry on its own: the caller owns the request and re-sends
 *           it in `onRetry` (a self-retrying list would feed a 429).
 * Used by:  /producers (ProducersClient.jsx), the /map sidebar (MapCardList.jsx), and the
 *           owner lists: events, experiences, a recipe's products, product
 *           groups (ProductOrganizer.jsx), rescue bags (RescueTab.jsx);
 *           a customer's alert choices (AlertPrefsPanel.jsx) and cart
 *           reminder (CartReminderSetting.jsx); a business's reviews; the
 *           owner's billing track.
 * Related:  ui/EmptyState.jsx (really no results), admin/AdminLoadError.jsx.
 *
 *           `inline` is the same thing inside a card or a form: at the start of
 *           the line, a small button, no empty space around it.
 *
 * @example
 * <ListLoadError message={loadFailedText} onRetry={retry} testId="producers-load-error" />
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";

/**
 * @param {{ message: import("react").ReactNode, onRetry?: (() => unknown) | null,
 *   testId: string, retryTestId?: string, inline?: boolean, className?: string, align?: "center" | "start" }} props
 *   align — "start" on a page whose text starts at the side (the billing page).
 */
export default function ListLoadError({ message, onRetry = null, testId, retryTestId = `${testId}-retry`, inline = false, className = inline ? "" : "py-12", align = inline ? "start" : "center" }) {
  const t = useTranslations("error");
  const [busy, setBusy] = useState(false);
  // A request that is handed back keeps the button busy until it answers, so a
  // second failure does not look like a tap that did nothing.
  const retry = async () => {
    setBusy(true);
    try {
      await onRetry?.();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-testid={testId} className={`${align === "start" ? "text-start" : "text-center"} ${className}`.trim()}>
      <InlineMessage size={inline ? "sm" : "inherit"} className={inline ? "mb-2" : "mb-3"}>{message}</InlineMessage>
      {onRetry && (
        <Button type="button" variant="outlined" size={inline ? "sm" : undefined} className="print:hidden" onClick={retry} loading={busy} data-testid={retryTestId}>{t("retry")}</Button>
      )}
    </div>
  );
}
