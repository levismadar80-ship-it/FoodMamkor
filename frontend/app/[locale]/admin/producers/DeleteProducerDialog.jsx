// @ts-check
/**
 * Module:   DeleteProducerDialog
 * Purpose:  The confirm step before DELETE /admin/producers/:id. The delete
 *           button stays locked until the admin types the business's name,
 *           so a mis-click on a live business cannot delete it.
 * Does NOT: call the API (use-admin-producers.js does), or decide what the
 *           delete removes (backend/app/routers/admin.py admin_delete_producer).
 * Related:  app/[locale]/admin/producers/page.js (renders it) ·
 *           components/ui/Dialog.jsx (focus + Escape contract).
 * History:  MEH-1027 (dialog replaced native confirm) · MEH-4224 (type the
 *           name to unlock, the GitHub / Vercel pattern for a destructive
 *           action; moved out of page.js).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import Dialog from "@/components/ui/Dialog";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { splitQuestion } from "@/lib/split-question";

/** @param {string} value */
const normalize = (value) => value.trim().replace(/\s+/g, " ");

/**
 * @param {{ confirmDelete: { id: string, name: string } | null, deleting: boolean, onConfirm: () => void, onCancel: () => void }} props
 */
export default function DeleteProducerDialog({ confirmDelete, deleting, onConfirm, onCancel }) {
  const t = useTranslations("admin");
  const [typed, setTyped] = useState("");

  if (!confirmDelete) return null;
  const matches = normalize(typed) === normalize(confirmDelete.name ?? "");
  const [question, after] = splitQuestion(t("producers.table.confirm_delete", { name: confirmDelete.name }));
  return (
    <Dialog mobileSheet
      labelledBy="producer-delete-title"
      title={question}
      size="sm"
      dismissible={!deleting}
      onClose={onCancel}
      className="space-y-4"
    >
        {after && <p className="text-sm text-fg-muted">{after}</p>}
        <Input
          data-autofocus
          data-testid="producer-delete-name"
          label={t("producers.table.confirm_delete_type_name")}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          disabled={deleting}
          autoComplete="off"
        />
        <ActionRow>
          <Button
            disabled={deleting || !matches}
            onClick={onConfirm}
            variant="danger"
          >
            {deleting ? t("producers.table.deleting") : t("common.delete")}
          </Button>
          <Button
            disabled={deleting}
            onClick={onCancel}
            variant="outlined"
          >
            {t("common.cancel")}
          </Button>
        </ActionRow>
    </Dialog>
  );
}
