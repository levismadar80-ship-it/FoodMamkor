// @ts-check
/**
 * Module:   AdminDraftTwin
 * Purpose:  On a row of the admin producers list, say that a draft the admin
 *           prepared and a business its owner registered herself look like one
 *           business, why (same phone, same Instagram, a similar name in the
 *           same city…), and move the draft to the owner after a
 *           confirmation dialog (MEH-3865).
 * Touches:  POST /admin/producers/{draft_id}/merge-owner
 *           (routers/admin_draft_merge.py). Reloads the list after it.
 * Does NOT: decide what matches (services/draft_twins.py, the server sends
 *           `draft_twin`), merge without the admin's second click, or show
 *           anything to the owner.
 * Related:  AdminDraftClaimActions.jsx (the claim-link chip, same column) ·
 *           services/draft_merge_emails.py REASON_LABELS (the same labels in
 *           the admin email).
 * History:  MEH-3865 (creation).
 */
"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { DraftMergeSchema } from "@/lib/api-responses-admin";
import { showToast } from "@/lib/toast";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";

const REASONS = [
  "phone", "email", "instagram", "website", "facebook", "name_city", "name_contains_city",
];
// A merge moves rows and deletes a business; give it longer than a read.
const MERGE_TIMEOUT_MS = 30000;

/**
 * @param {{ producer: any, onMerged: () => void }} props
 */
export function DraftTwinNotice({ producer, onMerged }) {
  const t = useTranslations("admin.producers.table.draft_twin");
  const tCommon = useTranslations("admin.common");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const titleId = useId(); // both rows of a pair can be on screen
  const twin = producer.draft_twin;
  if (!twin || typeof twin !== "object") return null;

  const isDraftRow = String(producer.id) === String(twin.draft_id);
  const otherName = isDraftRow ? twin.target_name : twin.draft_name;
  const reasons = (twin.reasons || [])
    .filter((/** @type {string} */ r) => REASONS.includes(r))
    .map((/** @type {string} */ r) => t(`reasons.${r}`))
    .join(" · ");

  const merge = () => {
    setBusy(true);
    api
      .post(
        `/admin/producers/${twin.draft_id}/merge-owner`,
        { target_producer_id: twin.target_id },
        { timeout: MERGE_TIMEOUT_MS },
      )
      .then((r) => {
        // Rule 19: an unexpected body is reported, the list reloads anyway.
        if (!DraftMergeSchema.safeParse(r.data).success) showToast.error(t("error"));
        else showToast.success(t("done"));
      })
      .catch((error) => {
        showToast.error(detailToMessage(error?.response?.data?.detail) || t("error"));
      })
      .finally(() => {
        setBusy(false);
        setConfirming(false);
        onMerged();
      });
  };

  return (
    <div data-testid="draft-twin" className="flex flex-col items-start gap-1 max-w-xs">
      <span className="inline-flex items-center rounded-full bg-warning-100 text-warning-800 px-2 py-0.5 text-compact font-medium">
        {isDraftRow ? t("tag_on_draft") : t("tag_on_owner")}
      </span>
      <span className="text-xs text-muted" data-testid="draft-twin-detail">
        {otherName} · {reasons}
      </span>
      <Button variant="outlined" size="sm" className="whitespace-nowrap" onClick={() => setConfirming(true)}>
        {t("merge")}
      </Button>
      {/* The site's own dialog: inside the table cell the question was a
          column 140px wide on a phone. */}
      <Dialog
        open={confirming}
        labelledBy={titleId}
        size="sm"
        dismissible={!busy}
        onClose={() => setConfirming(false)}
        className="space-y-4"
      >
        <div className="space-y-2">
          <p id={titleId} className="font-medium text-base [overflow-wrap:anywhere]">
            {/* One name when both rows carry it; both when they differ. */}
            {twin.draft_name === twin.target_name
              ? t("question", { own: twin.target_name })
              : t("question_named", { draft: twin.draft_name, own: twin.target_name })}
          </p>
          <p className="text-sm text-fg-muted">{t("confirm")}</p>
        </div>
        <ActionRow>
          <Button variant="primary" loading={busy} disabled={busy} onClick={merge}>
            {t("confirm_yes")}
          </Button>
          <Button variant="outlined" data-autofocus disabled={busy} onClick={() => setConfirming(false)}>
            {tCommon("cancel")}
          </Button>
        </ActionRow>
      </Dialog>
    </div>
  );
}
