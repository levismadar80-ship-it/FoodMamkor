// @ts-check
"use client";
/**
 * Module:   admin/ConfirmDeleteDialog
 * Purpose:  «Delete this?» over an admin list: the question, the red action
 *           with the word it takes while it works, then «ביטול», which has the focus.
 * Used by:  admin/content (categories), admin/reviews.
 * Does NOT: delete, or decide when it is open: render it when there is a row.
 * Related:  admin/producers/DeleteProducerDialog.jsx (asks for more than a yes).
 * History:  MEH-4467 (28/12/2026), the same window was written in two pages.
 */
import { useTranslations } from "next-intl";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";

/** @param {{ id: string, title: string, action: string, busyAction: string, busy: boolean, onConfirm: () => void, onClose: () => void }} props */
export default function ConfirmDeleteDialog({ id, title, action, busyAction, busy, onConfirm, onClose }) {
  const t = useTranslations("admin");
  return (
    <Dialog labelledBy={id} title={title} size="sm" dismissible={!busy} onClose={onClose} className="space-y-4">
      <ActionRow>
        <Button disabled={busy} onClick={onConfirm} variant="danger">
          {busy ? busyAction : action}
        </Button>
        <Button data-autofocus disabled={busy} onClick={onClose} variant="outlined">
          {t("common.cancel")}
        </Button>
      </ActionRow>
    </Dialog>
  );
}
