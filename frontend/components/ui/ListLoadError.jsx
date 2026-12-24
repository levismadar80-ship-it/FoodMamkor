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
 *           reminder (CartReminderSetting.jsx); a business's reviews.
 * Related:  ui/EmptyState.jsx (really no results), admin/AdminLoadError.jsx.
 *
 * @example
 * <ListLoadError message={loadFailedText} onRetry={retry} testId="producers-load-error" />
 */

import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";

/**
 * @param {{ message: import("react").ReactNode, onRetry?: (() => void) | null,
 *   testId: string, retryTestId?: string, className?: string, align?: "center" | "start" }} props
 *   align — "start" on a page whose text starts at the side (the billing page).
 */
export default function ListLoadError({ message, onRetry = null, testId, retryTestId = `${testId}-retry`, className = "py-12", align = "center" }) {
  const t = useTranslations("error");
  return (
    <div data-testid={testId} className={`${align === "start" ? "text-start" : "text-center"} ${className}`}>
      <InlineMessage size="inherit" className="mb-3">{message}</InlineMessage>
      {onRetry && (
        <Button variant="outlined" onClick={onRetry} data-testid={retryTestId}>{t("retry")}</Button>
      )}
    </div>
  );
}
