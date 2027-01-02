// @ts-check
"use client";

/**
 * Module:   admin/approvals/words
 * Purpose:  The words of the approvals screen. Its own are under
 *           `admin.approvals`; a word another screen already has is read from
 *           there, so the two never say it differently.
 * Does NOT: hold any text.
 * Related:  scripts/checks/messages-hygiene-guard.sh (one text, one key).
 * History:  MEH-2359 (creation).
 */
import { useCallback } from "react";
import { useTranslations } from "next-intl";

/** @type {Record<string, string>} */
export const SHARED = {
  undo: "common.undo",
  back: "common.back",
  categories: "admin.producers.table.columns.categories",
  name_new: "dashboard.producer.name_change.requested_label",
  approve: "admin.name_change_requests.approve",
  reject: "admin.name_change_requests.reject",
  other_reason: "dashboard.producer.orders.actions.reason_other",
  send: "dashboard.producer.orders.actions.send",
  "kind.name": "dashboard.producer.name_change.heading",
  "kind.certificate": "admin.kashrut.columns.cert",
  "kind.recipe": "recipes.card.eyebrow",
  "kind.experience": "home.whats_on.type.experience",
  "kind.video": "gallery.video_chip",
  "kinds.report": "admin.layout.nav.reports",
  "kinds.name": "admin.layout.nav.name_change_requests",
  "kinds.certificate": "admin.layout.nav.kashrut",
  "kinds.sheet": "admin.approvals.kind.sheet",
  "kinds.recipe": "admin.layout.nav.recipes",
  "kinds.experience": "admin.layout.nav.experiences",
  "kinds.video": "admin.layout.nav.videos",
  "kinds.praise": "admin.layout.nav.testimonials",
  "kinds.category": "admin.layout.nav.category_requests",
  "done.name": "dashboard.producer.name_change.live_toast",
  "done.stamp": "admin.kashrut.stamps.approved_toast",
  "done.rejected": "admin.name_change_requests.status.rejected",
  "done.no_problem": "admin.reports.dismissed_toast",
  "done.handled": "admin.reports.dismissed_toast",
  "tally.rejected": "admin.producers.toolbar.rejected",
};

/** `t` of the approvals screen. */
export function useApprovalWords() {
  const own = useTranslations("admin.approvals");
  const all = useTranslations();
  return useCallback(
    (/** @type {string} */ key, /** @type {Record<string, any>} */ values = {}) =>
      SHARED[key] ? all(SHARED[key]) : own(key, values),
    [own, all],
  );
}
