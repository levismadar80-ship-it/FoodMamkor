// @ts-check
"use client";

/**
 * Module:   admin/approvals/use-approval-queue
 * Purpose:  Her walk through the list: which item is on screen, which were
 *           decided or skipped, «ביטול», and the count for the end. The item on
 *           screen stays put when the list is read again; what she skipped
 *           goes to the end.
 * Touches:  sends each decision when its «ביטול» is gone (lib/use-undo-delete),
 *           then reads the list again, so new items join the same walk.
 * Does NOT: know the routes (decisions.js) or draw anything.
 * Related:  use-approvals.js, page.js.
 * History:  MEH-2359 (creation; Sapir 30/12/2026).
 */
import { useCallback, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { errorMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { useUndoDelete } from "@/lib/use-undo-delete";
import { sendDecision, versionOf } from "./decisions";
import { useApprovals } from "./use-approvals";
import { useApprovalWords } from "./words";

/** @typedef {import("./decisions").ApprovalItem} ApprovalItem */
/** @typedef {import("./decisions").Decision} Decision */
/** @typedef {import("./decisions").Draft} Draft */
/** @typedef {{ id: string, action: Decision["action"] }} Decided */

/** @param {ApprovalItem} item */
const versionId = (item) => `${item.key}@${versionOf(item)}`;

/** Whose item it is; a workshop or a request for a category may have no business behind it.
 * @param {ApprovalItem} item @param {(key: string) => string} t */
export const titleOf = (item, t) => item.business?.name ?? item.content?.title ?? item.report?.target_title ?? item.category?.requested ?? t(`kind.${item.kind}`);

/** What is left, in the order she meets it. @param {ApprovalItem[]} items
 * @param {{ decided: Decided[], skipped: string[], kind: string | null }} walk */
export function leftOf(items, { decided, skipped, kind }) {
  const done = new Set(decided.map((d) => d.id));
  const left = items.filter((item) => !done.has(versionId(item)));
  /** @param {ApprovalItem} item */
  const place = (item) => {
    const at = skipped.lastIndexOf(item.key);
    if (at >= 0) return at + 2;
    return kind && item.kind === kind ? 0 : 1;
  };
  return left.sort((a, b) => place(a) - place(b));
}

/** @param {string | null} kind the kind she chose to start from */
export function useApprovalQueue(kind) {
  const t = useApprovalWords();
  const tError = useTranslations("error");
  const { items, loading, error, reload } = useApprovals();
  const undo = useUndoDelete();
  const [decided, setDecided] = useState(/** @type {Decided[]} */ ([]));
  const [skipped, setSkipped] = useState(/** @type {string[]} */ ([]));
  const [drafts, setDrafts] = useState(/** @type {Record<string, Draft>} */ ({}));
  const [currentKey, setCurrentKey] = useState(/** @type {string | null} */ (null));

  const left = useMemo(() => leftOf(items ?? [], { decided, skipped, kind }), [items, decided, skipped, kind]);
  const current = left.find((item) => item.key === currentKey) ?? left[0] ?? null;
  // Held once it is on screen: a report that arrives meanwhile comes next.
  if (current && current.key !== currentKey) setCurrentKey(current.key);

  const id = current ? versionId(current) : "";
  const setDraft = useCallback((/** @type {Draft} */ part) => {
    setDrafts((all) => ({ ...all, [id]: { ...all[id], ...part } }));
  }, [id]);

  /** @param {Decision} decision @param {string} message */
  const decide = (decision, message) => {
    if (!current) return;
    const item = current;
    const entry = { id, action: decision.action };
    const takeBack = () => setDecided((all) => all.filter((d) => d !== entry));
    setDecided((all) => [...all, entry]);
    setCurrentKey(null);
    undo.start({
      key: item.key,
      // She is on the next item by then, so the toast says which one it was.
      message: t("done_for", { name: titleOf(item, t), what: message }),
      label: t("undo"),
      keepFocus: true,
      restore: () => {
        takeBack();
        setCurrentKey(item.key);
      },
      // `send` answers for its own failures: she is on another item by then,
      // so the failed one waits in the list and does not jump onto the screen.
      failed: () => {},
      send: async () => {
        try {
          await sendDecision(item, decision);
        } catch (/** @type {any} */ err) {
          takeBack();
          const text = t("not_sent", { name: titleOf(item, t), reason: errorMessage(err, tError) });
          // 409: someone decided first, or it changed. Nothing went wrong.
          if (err?.response?.status === 409) showToast.info(text, { duration: 8000 });
          else showToast.error(text);
        }
        await reload();
      },
    });
  };

  const skip = () => {
    if (!current) return;
    setSkipped((all) => [...all.filter((key) => key !== current.key), current.key]);
    setCurrentKey(null);
  };

  const count = (/** @type {Decision["action"]} */ action) => decided.filter((d) => d.action === action).length;
  return {
    loading, error, reload, current, left: left.length,
    draft: drafts[id] ?? {}, setDraft, decide, skip,
    undo: undo.undo, flush: undo.flush,
    done: decided.length,
    tally: { approved: count("approve"), rejected: count("reject"), returned: count("note") },
  };
}
