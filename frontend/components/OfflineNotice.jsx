// @ts-check
"use client";

/**
 * Module:   OfflineNotice
 * Purpose:  A link tapped with no internet leaves the reader on her page and
 *           says «אין חיבור לאינטרנט».
 * Does NOT: speak while she only reads offline, or when a page we already hold
 *           opens; API calls a page makes itself say the same sentence through
 *           lib/errors.js.
 * Related:  lib/hold-offline-moves.js (keeps the page) · lib/nav-progress.js
 *           (what is pending).
 * History:  MEH-4467 (creation).
 */
import { useEffect, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { holdOfflineMoves } from "@/lib/hold-offline-moves";
import { navigationSettled, pendingTarget, serverPendingTarget, subscribeNavProgress } from "@/lib/nav-progress";
import { showToast } from "@/lib/toast";

// A page we hold opens within this time also with no connection: no message.
const WAIT_MS = 400;
const SHOW_MS = 5000;

export default function OfflineNotice() {
  const t = useTranslations("error");
  const target = useSyncExternalStore(subscribeNavProgress, pendingTarget, serverPendingTarget);

  useEffect(() => {
    const say = () => {
      navigationSettled(); // the progress bar stops: nothing is on its way
      showToast.error(t("mapper.offline"), { duration: SHOW_MS });
    };
    const stop = holdOfflineMoves(say);
    // The router asks the browser only once for the same address, so a second
    // tap on that link is heard here and not there.
    const canHold = "navigation" in window;
    const timer =
      canHold && target !== null && navigator.onLine === false ? setTimeout(say, WAIT_MS) : undefined;
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [target, t]);

  return null;
}
