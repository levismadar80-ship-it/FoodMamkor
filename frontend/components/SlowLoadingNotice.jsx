// @ts-check
"use client";

/**
 * Module:   SlowLoadingNotice
 * Purpose:  Says «עדיין טוען» in a toast while a loader has been in view for
 *           more than 6 seconds, and takes it off when the content or an error
 *           arrives (Sapir 27/12/2026). Mounted once, in app/[locale]/layout.js.
 * Does NOT: decide what is slow (lib/slow-loading.js).
 * History:  MEH-4316 (creation, 27/12/2026).
 */

import { useEffect, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { isSlowLoading, subscribeSlowLoading } from "@/lib/slow-loading";
import { dismissToast, showToast } from "@/lib/toast";

const TOAST_ID = "slow-loading";
// Longer than any request may run; what ends the notice is the loader leaving.
const STAYS_MS = 120_000;
const notOnTheServer = () => false;

export default function SlowLoadingNotice() {
  const t = useTranslations("a11y");
  const isSlow = useSyncExternalStore(subscribeSlowLoading, isSlowLoading, notOnTheServer);
  const message = t("slow_loading");
  useEffect(() => {
    if (!isSlow) return undefined;
    showToast.info(message, { id: TOAST_ID, duration: STAYS_MS });
    return () => dismissToast(TOAST_ID);
  }, [isSlow, message]);
  return null;
}
