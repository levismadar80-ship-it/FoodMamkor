// @ts-check
"use client";

/**
 * Module:   SlowLoadingNotice
 * Purpose:  Says «עדיין טוען» in a toast while a loader has been in view for
 *           more than 6 seconds, or that a pressed button is still at work,
 *           and takes it off when the content or an error
 *           arrives (Sapir 27/12/2026). Mounted once, in app/[locale]/layout.js.
 * Does NOT: decide what is slow (lib/slow-loading.js).
 * History:  MEH-4316 (creation, 27/12/2026).
 */

import { useEffect, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { slowLoadingKind, subscribeSlowLoading } from "@/lib/slow-loading";
import { dismissToast, showToast } from "@/lib/toast";

const TOAST_ID = "slow-loading";
// The loader leaving ends the notice. It has no close button, so in a long
// upload (up to 120 s) it still leaves by itself.
const STAYS_MS = 20_000;
const notOnTheServer = () => null;

export default function SlowLoadingNotice() {
  const t = useTranslations("a11y");
  const kind = useSyncExternalStore(subscribeSlowLoading, slowLoadingKind, notOnTheServer);
  const message = kind && t(kind === "action" ? "slow_action" : "slow_loading");
  useEffect(() => {
    if (!message) return undefined;
    showToast.info(message, { id: TOAST_ID, duration: STAYS_MS });
    return () => dismissToast(TOAST_ID);
  }, [message]);
  return null;
}
