// @ts-check
"use client";

/**
 * Module:   useUndoRows
 * Purpose:  «ביטול» after a delete, for an owner's list of rows (recipes,
 *           events, workshops): hides the row, sends the request when the
 *           toast closes, and brings the row back, in its place and in focus,
 *           on «ביטול». Apple HIG «Alerts»: no question before a delete that
 *           can be undone.
 * Does NOT: decide who asks first. An event with sign-ups still asks, because
 *           deleting it mails other people (the pages, lib/use-ask-first.jsx).
 *           `flush` sends a waiting delete now: await it before a write that
 *           must not meet the row on the server (the cap on recipes).
 * Related:  lib/use-undo-delete.js (the timer and the toast),
 *           lib/reveal-row.js, __tests__/OwnerListsUndo.test.jsx.
 *
 * @example
 * const { shown, remove } = useUndoRows(items);
 * remove({ id, url: `/events/${id}`, message: t("toast_deleted"), failed: t("action_error"), after });
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { useUndoDelete } from "@/lib/use-undo-delete";
import useRevealRow from "@/lib/reveal-row";
import { showToast } from "@/lib/toast";

const NOT_FOUND = 404;

/** The toast closed with the focus on it, and its row is gone. */
function focusMain() {
  const main = document.querySelector("main");
  if (!main) return;
  if (!main.hasAttribute("tabindex")) main.tabIndex = -1;
  main.focus({ preventScroll: true });
}

/**
 * @template {{ id: string }} Row
 * @param {Row[] | null} items the list as the server gave it; null while it loads
 */
export function useUndoRows(items) {
  const tProducts = useTranslations("settings.products"); // «ביטול המחיקה», one key with the products list
  const undo = useUndoDelete();
  const reveal = useRevealRow();
  const [gone, setGone] = useState(/** @type {string[]} */ ([]));

  /** @param {{ id: string, url: string, message: string, failed: string, after: () => void }} job
   *   failed: what to say when the server gave no reason; after: the row is off the server */
  const remove = ({ id, url, message, failed, after }) => {
    let refused = /** @type {any} */ (null);
    setGone((ids) => [...ids, id]);
    undo.start({
      message,
      label: tProducts("toast_deleted_undo"),
      send: async () => {
        try {
          await api.delete(url, { keepalive: true });
        } catch (err) {
          refused = err;
          // 404: deleted elsewhere, nothing to bring back.
          if (refused?.response?.status !== NOT_FOUND) throw err;
        }
        after();
      },
      restore: () => {
        setGone((ids) => ids.filter((other) => other !== id));
        if (!refused) reveal(id); // a refusal comes later, and must not move her
      },
      failed: () => showToast.error(detailToMessage(refused?.response?.data?.detail) || failed),
      focusBack: focusMain,
    });
  };

  return { shown: items && items.filter((row) => !gone.includes(row.id)), remove, flush: undo.flush };
}
