// @ts-check
"use client";

/**
 * Module:   OfflineNotice
 * Purpose:  Says «אין חיבור לאינטרנט» when a tap on a link is waiting for the
 *           connection to come back.
 * Why:      `experimental.useOffline` (next.config.js) makes Next hold such a
 *           navigation and continue it once the connection returns, instead of
 *           handing it to the browser, which shows its own error page. Without
 *           a word on screen the tap would look lost.
 * Does NOT: speak when nothing waits (a cached page still opens with no
 *           connection), retry anything (Next does), or cover the API calls a
 *           page makes itself (lib/errors.js says the same sentence for those).
 * Related:  lib/nav-progress.js (what is pending) · NavigationProgress.jsx
 * History:  MEH-4467.
 */
import { useEffect, useSyncExternalStore } from "react";
import { useOffline } from "next/offline";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { pendingTarget, serverPendingTarget, subscribeNavProgress } from "@/lib/nav-progress";
import { showToast } from "@/lib/toast";

// A cached page opens within this time also with no connection: no message.
const WAIT_MS = 400;
const SHOW_MS = 6000;

export default function OfflineNotice() {
  const t = useTranslations("error");
  const offline = useOffline();
  const pathname = usePathname();
  const target = useSyncExternalStore(subscribeNavProgress, pendingTarget, serverPendingTarget);
  const waiting = offline && target !== null && target !== pathname;

  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => showToast.error(t("mapper.offline"), { duration: SHOW_MS }), WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting, target, t]);

  return null;
}
