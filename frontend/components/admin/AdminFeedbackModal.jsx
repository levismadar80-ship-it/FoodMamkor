// @ts-check
"use client";
/**
 * Module:   AdminFeedbackModal
 * Purpose:  The «request changes» / «reject» dialog of the admin review
 *           queues: a title, the item line, a feedback textarea, cancel and
 *           send. The copy comes from the queue's own namespace
 *           (`<ns>.modal.*`), so each queue keeps its words.
 *           An empty note is said at the field and not sent.
 * Does NOT: send anything (the page's onSubmit does) or decide which action
 *           is open (the page's state).
 * Related:  app/[locale]/admin/experiences/page.js,
 *           app/[locale]/admin/recipes/page.js (callers).
 * History:  MEH-3623 (creation: the two queues carried the same 50-line
 *           dialog; clone-baseline listed the pair at 14 windows).
 */
import { useState } from "react";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";
import Textarea from "@/components/ui/Textarea";
import { serverTextLimit } from "@/lib/server-text-limit";
import SHARED from "@/lib/server-form-constants.json";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";

/**
 * @param {{
 *   ns: "experiences" | "recipes",
 *   t: (key: string) => string,
 *   action: "changes" | "reject",
 *   itemLine: string,
 *   feedback: string,
 *   onFeedback: (value: string) => void,
 *   busy: boolean,
 *   onClose: () => void,
 *   onSubmit: () => void,
 *   testId?: string,
 * }} props
 */
export default function AdminFeedbackModal({
  ns, t, action, itemLine, feedback, onFeedback, busy, onClose, onSubmit, testId,
}) {
  const titleId = `${ns === "recipes" ? "recipe" : "experience"}-feedback-title`;
  const changes = action === "changes";
  const [asked, setAsked] = useState(false);
  const missing = asked && !feedback.trim();
  const submit = () => {
    setAsked(true);
    if (feedback.trim()) return onSubmit();
    document.getElementById(`${titleId}-field`)?.focus();
  };
  return (
    <Dialog mobileSheet closeOnBackdrop={false}
      labelledBy={titleId}
      size="lg"
      dismissible={!busy}
      onClose={onClose}
      testId={testId}
    >
        <Heading level={2} size={3} id={titleId} className="mb-2">
          {changes ? t(`${ns}.modal.changes_title`) : t(`${ns}.modal.reject_title`)}
        </Heading>
        <p className="text-fg-muted text-sm mb-4">{itemLine}</p>
        <Textarea size="sm"
          label={changes ? t(`${ns}.modal.changes_label`) : t(`${ns}.modal.reject_label`)}
          id={`${titleId}-field`}
          value={feedback}
          onChange={(e) => onFeedback(e.target.value)}
          {...serverTextLimit(SHARED.field_max.ExperienceModerationAction.feedback)}
          rows={5}
          error={missing ? t(`${ns}.validate_feedback`) : undefined}
          placeholder={
            changes ? t(`${ns}.modal.changes_placeholder`) : t(`${ns}.modal.reject_placeholder`)
          }
        />
        <ActionRow className="mt-4">
          <Button variant={changes ? "primary" : "danger"} size="sm" onClick={submit} disabled={busy}>
            {busy ? t("common.sending") : changes ? t("common.send_notes") : t(`${ns}.modal.reject_submit`)}
          </Button>
          <Button
            onClick={onClose}
            disabled={busy}
            variant="outlined" size="sm"
          >
            {t("common.cancel")}
          </Button>
        </ActionRow>
    </Dialog>
  );
}
