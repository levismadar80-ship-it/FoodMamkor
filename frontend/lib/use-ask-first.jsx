// @ts-check
"use client";

/**
 * Module:   useAskFirst
 * Purpose:  One question before an action that cannot be taken back: a delete,
 *           «לא הגיע», a link that stops working for whoever holds it. The
 *           action runs only from the confirm button. The dialog stays open,
 *           with its button loading, until the action has settled.
 * Does NOT: handle the action's errors (the caller's `run` shows them where it
 *           showed them before), or undo. For a delete that can be undone use
 *           lib/use-undo-delete.js instead of a question.
 * Related:  components/ui/Dialog.jsx, __tests__/AskFirst.test.jsx.
 *
 * Order: the action, then «ביטול». Focus starts on «ביטול», so Enter never
 * confirms by accident.
 *
 * @example
 * const { ask, question } = useAskFirst();
 * <Button onClick={() => ask({ title, body, confirm, run: () => remove(id) })} />
 * {question}
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";

/**
 * @typedef {{ title: string, body?: string, confirm: string, danger?: boolean,
 *   run: () => unknown }} Question
 */

/** @param {{ asked: Question, onClose: () => void }} props */
function AskFirstDialog({ asked, onClose }) {
  const t = useTranslations("settings.security.common");
  const titleId = useId();
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      await asked.run();
    } finally {
      onClose();
    }
  };

  return (
    <Dialog labelledBy={titleId} size="sm" dismissible={!busy} onClose={onClose} className="space-y-4" testId="ask-first">
      <Heading level={2} size={4} id={titleId} className="[overflow-wrap:anywhere]">{asked.title}</Heading>
      {asked.body && <p className="whitespace-pre-line text-sm text-fg-muted [overflow-wrap:anywhere]">{asked.body}</p>}
      <ActionRow>
        <Button variant={asked.danger === false ? "primary" : "danger"} loading={busy} onClick={confirm} data-testid="ask-first-confirm">
          {asked.confirm}
        </Button>
        <Button variant="outlined" disabled={busy} onClick={onClose} data-autofocus data-testid="ask-first-cancel">
          {t("cancel")}
        </Button>
      </ActionRow>
    </Dialog>
  );
}

export function useAskFirst() {
  const [asked, setAsked] = useState(/** @type {Question | null} */ (null));
  return {
    ask: setAsked,
    question: asked ? <AskFirstDialog asked={asked} onClose={() => setAsked(null)} /> : null,
  };
}
