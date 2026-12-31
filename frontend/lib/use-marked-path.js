// @ts-check
"use client";
/**
 * Module:   use-marked-path
 * Purpose:  The path a row of tabs marks: from the tap on, the page on its way,
 *           and not the old one until the new one opens. So a tab answers the
 *           finger and not the network, as the phone's bottom bar does.
 * Does NOT: say which page is open (`aria-current` reads the address), or mark
 *           a page the row has no place for, so on the way out the old tab
 *           stays marked.
 * Related:  lib/nav-progress.js (the one record of a page on its way; it forgets
 *           one that was cancelled or never came) · DashboardLayoutClient.jsx ·
 *           AdminLayoutClient.jsx · ListingHubTabs.jsx.
 * History:  MEH-4467 (Sapir 30/12/2026, after the bottom bar's fix).
 */
import { useSyncExternalStore } from "react";
import { splitLocale } from "@/i18n/languages";
import { pendingTarget, serverPendingTarget, subscribeNavProgress } from "@/lib/nav-progress";

/**
 * @param {string} pathname the open page, without its language
 * @param {(path: string) => boolean} inRow is this path one of the row's own
 */
export function useMarkedPath(pathname, inRow) {
  const target = useSyncExternalStore(subscribeNavProgress, pendingTarget, serverPendingTarget);
  if (target === null) return pathname;
  const { bare } = splitLocale(target);
  return inRow(bare) ? bare : pathname;
}
