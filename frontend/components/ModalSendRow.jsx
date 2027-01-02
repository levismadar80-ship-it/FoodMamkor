// @ts-check
"use client";

/**
 * Module:   ModalSendRow
 * Purpose:  The last row of a small «write to us» dialog: send on the start
 *           side, close next to it. While the message is on its way the send
 *           button is off and says so; close stays on, since the robot check
 *           may be waiting for a tick (MEH-4467).
 * Does NOT: validate; the form's onSubmit does (lib/use-missing-fields.js).
 * Related:  CategoryRequestModal.jsx, ReportInfoModal.jsx, ReviewReportMenu.jsx,
 *           BusinessReportDialog.jsx, ReportButton.jsx.
 *
 * @example
 * <ModalSendRow t={t} loading={loading} onClose={onClose} />
 */

import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";

/** @param {{ t: (key: string) => string, loading: boolean, onClose?: () => void, submitLabel?: string }} props t: reads `submit`, `submit_loading`, `close`; submitLabel replaces `submit` in a dialog that borrows another's words (MEH-4467); no onClose: the window has its X (ui/WindowHead) and the row is send alone */
export default function ModalSendRow({ t, loading, onClose, submitLabel }) {
  return (
    <ActionRow>
      <Button type="submit" disabled={loading} variant="primary" size="sm">
        {loading ? t("submit_loading") : submitLabel ?? t("submit")}
      </Button>
      {onClose && (
        <Button
          type="button"
          onClick={onClose}
          variant="outlined" size="sm"
        >
          {t("close")}
        </Button>
      )}
    </ActionRow>
  );
}
