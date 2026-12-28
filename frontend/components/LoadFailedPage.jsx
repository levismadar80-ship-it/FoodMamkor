// @ts-check
"use client";

/**
 * Module:   LoadFailedPage
 * Purpose:  A whole page whose one thing (an event, a business, a link) could
 *           not be read: «the page did not load», with «נסו שוב». Not the same
 *           as "not found": `.catch(() => setItem(null))` told a visitor on a
 *           weak connection that the event does not exist, or that a business's
 *           preview link is dead. Same words as the route error page
 *           (app/[locale]/error.js), which is what a crash shows.
 * Does NOT: decide which of the two it is. The caller asks
 *           `isRefusal(err)` (lib/errors.js): the server answered "no".
 * Does NOT: retry on its own: the caller re-sends the request in `onRetry`.
 * Related:  StatusPage.jsx (the layout), ui/ListLoadError.jsx (the same for a
 *           list inside a page), lib/errors.js.
 *
 * @example
 * if (failed) return <LoadFailedPage onRetry={load} testid="event-load-failed" />;
 */

import { WarningCircle } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import StatusPage from "@/components/StatusPage";

/** @param {{ onRetry: () => void, testid: string }} props */
export default function LoadFailedPage({ onRetry, testid }) {
  const t = useTranslations("errors.boundary");
  const tHome = useTranslations("errors.not_found");
  return (
    <StatusPage
      testid={testid}
      icon={WarningCircle}
      title={t("heading")}
      body={t("message")}
      bodyRole="alert"
      primary={{ label: t("retry"), onClick: onRetry, testid: `${testid}-retry` }}
      secondary={{ label: tHome("home"), href: "/" }}
    />
  );
}

/**
 * A detail page with nothing to draw: the read failed, or (children) there is
 * no such item. One place for the choice, so a page's `if (!item)` stays one line.
 * @param {{ failed: boolean, onRetry: () => void, testid: string, children: import("react").ReactNode }} props
 */
export function FailedOrGone({ failed, onRetry, testid, children }) {
  return failed ? <LoadFailedPage onRetry={onRetry} testid={testid} /> : children;
}
