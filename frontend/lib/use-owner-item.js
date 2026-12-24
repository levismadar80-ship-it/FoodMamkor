// @ts-check
"use client";

/**
 * Module:   use-owner-item
 * Purpose:  one event, workshop or recipe of the owner's, for its edit screen:
 *           reads it as a list is read (lib/use-owner-list.js: login, retry),
 *           and keeps «it is not yours or not there» apart from «the
 *           read failed». The three screens each said «not found» for both.
 * Does NOT: save anything, or retry on its own (`retry` is the owner's tap).
 * Used by:  producer/dashboard/{events,experiences,recipes}/[id]/edit/page.js,
 *           which draw the states with OwnerItemState (components/dashboard).
 * Related:  lib/use-owner-list.js · lib/errors.js.
 * History:  MEH-4467 (creation).
 */

import { useOwnerList } from "@/lib/use-owner-list";
import { isRefusal } from "@/lib/errors";

/** @param {string} path e.g. "/events/<id>" */
export function useOwnerItem(path) {
  const { allowed, items: item, loadError, retry } = useOwnerList(path);
  /** @type {null | "missing" | "failed"} */
  let problem = null;
  if (loadError) problem = isRefusal(loadError) ? "missing" : "failed";
  return { allowed, item: /** @type {any} */ (item), problem, retry };
}
