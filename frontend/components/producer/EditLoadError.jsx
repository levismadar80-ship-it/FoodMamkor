// @ts-check
"use client";

/**
 * Module:   EditLoadError
 * Purpose:  What an owner's edit page (event, workshop, recipe) shows when the
 *           thing to edit did not come: a plain sentence where the form would
 *           start, and «נסו שוב» when trying again can help. A failed
 *           connection used to say «האירוע לא נמצא», as if it was deleted.
 * Does NOT: fetch (the page re-sends in `onRetry`), or show the way back (the
 *           page's own back link does).
 * Used by:  dashboard/{events,experiences,recipes}/[id]/edit/page.js.
 * Related:  ui/ListLoadError.jsx (a list, centred in the list's place).
 */

import { useTranslations } from "next-intl";
import { errorMessage } from "@/lib/errors";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";

/** @param {{ error: any, missingText: string, onRetry: () => void }} props */
export default function EditLoadError({ error, missingText, onRetry }) {
  const t = useTranslations("error");
  // 422: the id in the address is cut off, so there is nothing to load again.
  if ([403, 404, 422].includes(error?.response?.status)) {
    return <InlineMessage tone="info" size="inherit">{missingText}</InlineMessage>;
  }
  return (
    <div data-testid="edit-load-error">
      <InlineMessage size="inherit">{errorMessage(error, t)}</InlineMessage>
      <Button onClick={onRetry} className="mt-4 w-full sm:w-auto">{t("retry")}</Button>
    </div>
  );
}
