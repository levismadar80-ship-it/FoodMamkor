// @ts-check
"use client";

/**
 * Module:   RemovedRow
 * Purpose:  After a row of an unsaved list was taken off: a line that says so,
 *           with «ביטול» that puts the row back in its place. In the form, not
 *           a toast, because an open dialog covers toasts (lib/offer-undo.js).
 * Does NOT: save anything, or offer a row that had nothing written in it.
 * Related:  dashboard/options/OptionGroupEditor.jsx,
 *           dashboard/ProductVariantsField.jsx, DeliveryZonesEditor.jsx.
 * History:  MEH-4467 (button placement, 29/12/2026).
 */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";

/**
 * @template {{ name: string }} T
 * @param {T[]} rows  the list as it is now
 * @param {(rows: T[]) => void} setRows
 * @returns {{ remove: (i: number) => void, gone: T | null, putBack: () => void, forget: () => void }}
 */
export function useRemovedRow(rows, setRows) {
  const [gone, setGone] = useState(/** @type {{ row: T, at: number } | null} */ (null));
  return {
    remove: (i) => {
      setGone(rows[i].name.trim() ? { row: rows[i], at: i } : null);
      setRows(rows.filter((_, n) => n !== i));
    },
    gone: gone?.row ?? null,
    putBack: () => {
      if (gone) setRows([...rows.slice(0, gone.at), gone.row, ...rows.slice(gone.at)]);
      setGone(null);
    },
    forget: () => setGone(null),
  };
}

/** @param {{ name?: string | null, row?: object | null, onUndo: () => void }} props
 * no name draws nothing; `row` is `gone`, so a second row of the same name is news too */
export default function RemovedRow({ name, row, onUndo }) {
  const t = useTranslations("common");
  const undo = useRef(/** @type {HTMLSpanElement | null} */ (null));
  useEffect(() => {
    // The pressed bin left with its row, so a keyboard starts from «ביטול».
    if (name && document.activeElement === document.body) undo.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [name, row]);
  return (
    <div role="status">
      {name && (
        <p className="flex flex-wrap items-center gap-x-4 text-sm text-text" data-testid="row-removed">
          <span className="min-w-0 break-words">{t("row_removed", { name })}</span>
          {/* The word starts where the line does when it wraps under it. */}
          <span ref={undo} className="-ms-3">
            <Button variant="text" size="sm" onClick={onUndo}>{t("undo")}</Button>
          </span>
        </p>
      )}
    </div>
  );
}
