// @ts-check
"use client";

/**
 * Module:   ModalSendRow
 * Purpose:  The last row of a small «write to us» dialog: send on the start
 *           side, close next to it. While the message is on its way the send
 *           button is off and says so; close stays on, since the robot check
 *           may be waiting for a tick (MEH-4467).
 * Does NOT: validate; the form's onSubmit does (lib/use-missing-fields.js).
 * Related:  CategoryRequestModal.jsx, ReportInfoModal.jsx, ReviewReportMenu.jsx.
 *
 * @example
 * <ModalSendRow t={t} loading={loading} onClose={onClose} />
 */

import { useTranslations } from "next-intl";

import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";

/** @param {{ t: (key: string) => string, loading: boolean, onClose: () => void }} props t: reads `submit`, `submit_loading` */
export default function ModalSendRow({ t, loading, onClose }) {
  // A form's way out is «ביטול».
  const tReport = useTranslations("report");
  return (
    <ActionRow>
      <Button type="submit" disabled={loading} variant="primary">
        {loading ? t("submit_loading") : t("submit")}
      </Button>
      <Button
        type="button"
        onClick={onClose}
        variant="outlined"
      >
        {tReport("cancel")}
      </Button>
    </ActionRow>
  );
}
