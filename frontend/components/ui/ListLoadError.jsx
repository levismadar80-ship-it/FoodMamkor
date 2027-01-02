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
 *           owner's billing track; ui/ListFirstLoad.jsx and a group buy's categories.
 * Related:  ui/EmptyState.jsx (really no results), admin/AdminLoadError.jsx.
 *
 *           `inline` is the same thing inside a card or a form: one tinted
 *           box that holds the message and a text-only «נסו שוב». Outside a box
 *           an outlined «נסו שוב» stood right above the form's send button and
 *           read as an uneven pair (Sapir 25/12/2026, MEH-4467).
 *
 * @example
 * <ListLoadError message={loadFailedText} onRetry={retry} testId="producers-load-error" />
 */

import { useTranslations } from "next-intl";
import { useBusyRetry } from "@/lib/use-busy-retry";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { uiNames } from "@/components/ui/UiNames";

/**
 * @param {{ message: import("react").ReactNode, onRetry?: (() => unknown) | null,
 *   testId: string, retryTestId?: string, inline?: boolean, className?: string, align?: "center" | "start" }} props
 *   align — "start" on a page whose text starts at the side (the billing page).
 */
export default function ListLoadError({ message, onRetry = null, testId, retryTestId = `${testId}-retry`, inline = false, className = inline ? "" : "py-12", align = "center" }) {
  const t = useTranslations("error");
  const { busy, retry } = useBusyRetry(onRetry);
  if (inline) {
    return (
      <InlineMessage as="div" variant="box" data-testid={testId} className={`rounded-md px-4 pt-3 ${onRetry ? "pb-1" : "pb-3"} text-start ${className}`.trim()}>
        <p>{uiNames(message)}</p>
        {onRetry && (
          <Button type="button" variant="text" size="sm" className="-ms-3 text-link print:hidden" onClick={retry} loading={busy} data-testid={retryTestId}>{t("retry")}</Button>
        )}
      </InlineMessage>
    );
  }
  return (
    <div data-testid={testId} className={`${align === "start" ? "text-start" : "text-center"} ${className}`.trim()}>
      <InlineMessage size="inherit" className="mb-3">{message}</InlineMessage>
      {onRetry && (
        <Button type="button" variant="outlined" className="print:hidden" onClick={retry} loading={busy} data-testid={retryTestId}>{t("retry")}</Button>
      )}
    </div>
  );
}
