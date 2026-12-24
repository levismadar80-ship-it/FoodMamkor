// @ts-check
"use client";

/**
 * Module:   ModalSendRow
 * Purpose:  The last row of a small «write to us» dialog: send on the start
 *           side, close next to it. While the message is on its way the send
 *           button is off and says so.
 * Does NOT: validate; the form's onSubmit does (lib/use-missing-fields.js).
 * Related:  CategoryRequestModal.jsx, ReportInfoModal.jsx, ReviewReportMenu.jsx.
 *
 * closeLocked: close is off too while the message is on its way, for a dialog
 *              that cannot be dismissed then (Dialog `dismissible={!loading}`).
 *
 * @example
 * <ModalSendRow t={t} loading={loading} onClose={onClose} />
 */

import Button from "@/components/ui/Button";
import Pressable from "@/components/ui/Pressable";

/** @param {{ t: (key: string) => string, loading: boolean, onClose: () => void, closeLocked?: boolean }} props t: reads `submit`, `submit_loading`, `close` */
export default function ModalSendRow({ t, loading, onClose, closeLocked = false }) {
  return (
    <div className="flex gap-3 pt-1">
      <Button type="submit" disabled={loading} variant="primary" size="sm" className="flex-1">
        {loading ? t("submit_loading") : t("submit")}
      </Button>
      <Pressable
        type="button"
        onClick={onClose}
        disabled={closeLocked && loading}
        className="min-h-touch md:min-h-0 px-4 py-2 rounded-md text-sm text-fg-muted hover:text-text border transition disabled:opacity-50"
      >
        {t("close")}
      </Pressable>
    </div>
  );
}
