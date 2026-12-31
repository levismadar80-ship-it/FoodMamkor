// @ts-check
"use client";

/**
 * Module:   admin/approvals/DecisionDialogs
 * Purpose:  The two questions between a press and a decision: why to refuse
 *           (one tap on a ready reason, or her own words), and what to ask the
 *           business to fix. What she typed stays if she closes the dialog.
 * Does NOT: send (use-approval-queue.js).
 * Related:  components/admin/AdminFeedbackModal.jsx (the queue pages' own:
 *           no ready reasons there), ui/Dialog.jsx.
 * History:  MEH-2359 (creation).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";
import Pressable from "@/components/ui/Pressable";
import Textarea from "@/components/ui/Textarea";
import { NOTE_MAX, REASON_MAX, TEXT_MIN } from "./decisions";

/** The text field and its two buttons, shared by both questions.
 * @param {{ label: string, value: string, onChange: (v: string) => void, max: number, submit: string, variant?: string, rows: number,
 *   focus?: boolean, onSend: (text: string) => void, onClose: () => void }} props */
function WordsForm({ label, value, onChange, max, submit, variant = "primary", rows, focus = false, onSend, onClose }) {
  const t = useTranslations("admin.approvals");
  const [short, setShort] = useState(false);
  return (
    <form
      noValidate
      className="mt-4"
      onSubmit={(e) => {
        e.preventDefault();
        const text = value.trim();
        if (text.length >= TEXT_MIN) return onSend(text);
        setShort(true);
        return /** @type {HTMLElement | null} */ (e.currentTarget.querySelector("textarea"))?.focus();
      }}
    >
      <Textarea
        label={label}
        rows={rows}
        maxLength={max}
        value={value}
        data-autofocus={focus || undefined}
        error={short ? t("words_missing") : undefined}
        onChange={(/** @type {any} */ e) => {
          onChange(e.target.value);
          setShort(false);
        }}
      />
      <ActionRow className="mt-4">
        <Button type="submit" variant={variant}>{submit}</Button>
        <Button variant="outlined" onClick={onClose}>{t("back")}</Button>
      </ActionRow>
    </form>
  );
}

/** @param {{ item: import("./decisions").ApprovalItem, value: string, onChange: (v: string) => void, onClose: () => void,
 *   onReason: (reason: { presetKey?: string, text: string }) => void }} props */
export function ReasonDialog({ item, value, onChange, onClose, onReason }) {
  const t = useTranslations("admin.approvals");
  const takeDown = item.kind === "report";
  return (
    <Dialog mobileSheet closeOnBackdrop={false} labelledBy="approval-reason-title" onClose={onClose} testId="approval-reason-dialog">
      <Heading level={2} size={3} id="approval-reason-title">{t(takeDown ? "why_take_down" : "why_reject")}</Heading>
      <p className="text-sm text-fg-muted mt-1">{t("reason_emailed")}</p>
      <div className="grid gap-2 mt-4">
        {(item.reasons ?? []).map((r) => (
          <Pressable
            key={r.key}
            onClick={() => onReason({ presetKey: r.key, text: r.label })}
            className="press focus-ring min-h-touch rounded-md border border-border px-4 py-2 text-start hover:border-primary hover:bg-green-50"
          >
            {r.label}
          </Pressable>
        ))}
      </div>
      <WordsForm
        label={t("other_reason")} rows={2} max={REASON_MAX} value={value} onChange={onChange}
        submit={t(takeDown ? "take_down" : "reject")} variant="danger" onClose={onClose} onSend={(text) => onReason({ text })}
      />
    </Dialog>
  );
}

/** @param {{ name: string, value: string, onChange: (v: string) => void, onClose: () => void, onNote: (text: string) => void }} props */
export function NoteDialog({ name, value, onChange, onClose, onNote }) {
  const t = useTranslations("admin.approvals");
  return (
    <Dialog mobileSheet closeOnBackdrop={false} labelledBy="approval-note-title" onClose={onClose} testId="approval-note-dialog">
      <Heading level={2} size={3} id="approval-note-title">{t("note_title", { name })}</Heading>
      <WordsForm
        focus label={t("note_label")} rows={4} max={NOTE_MAX} value={value} onChange={onChange}
        submit={t("send")} onClose={onClose} onSend={onNote}
      />
    </Dialog>
  );
}
