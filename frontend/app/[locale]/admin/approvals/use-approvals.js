// @ts-check
"use client";

/**
 * Module:   admin/approvals/use-approvals
 * Purpose:  The one read of GET /admin/approvals, for the home's «דברים מחכים
 *           לך» card and for the approvals screen, so the two numbers agree.
 * Does NOT: treat a broken answer as an empty list: it throws, and the screen
 *           shows the error with «נסו שוב», never «סיימת».
 * Related:  lib/use-admin-list.js; lib/use-undo-delete.js (a decision is sent
 *           when its «ביטול» is gone).
 * History:  MEH-2359 (creation).
 */
import { useEffect, useRef } from "react";
import { ApprovalQueueSchema } from "@/lib/api-responses-approvals";
import { useAdminList } from "@/lib/use-admin-list";
import { deleteOnItsWay } from "@/lib/use-undo-delete";

/** @param {unknown} body */
const readQueue = (body) => ApprovalQueueSchema.parse(body);

export function useApprovals() {
  const list = useAdminList("/admin/approvals", { view: "approvals", transform: readQueue });
  const reload = useRef(list.reload);
  useEffect(() => { reload.current = list.reload; });
  // Leaving the screen sends the last decision at that moment: the list read
  // on the next screen may be from before it, so it is read once more.
  useEffect(() => {
    deleteOnItsWay()?.then(() => reload.current());
  }, []);
  return {
    items: /** @type {import("@/lib/api-responses-approvals").ApprovalItem[] | null} */ (list.data?.items ?? null),
    loading: list.loading,
    error: list.error,
    reload: list.reload,
  };
}
