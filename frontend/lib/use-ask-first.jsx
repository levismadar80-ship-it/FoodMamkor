// @ts-check
"use client";

/**
 * Module:   useAskFirst
 * Purpose:  One question before an action that cannot be taken back: a delete,
 *           «לא הגיע», a link that stops working for whoever holds it. The
 *           action runs only from the confirm button. The dialog stays open,
 *           with its button loading, until the action has settled.
 * Does NOT: know the action's own error. The caller's `run` shows it as a toast:
 *           an inline line behind the dialog can be off a phone's screen. A
 *           `run` that throws gets the site's general error toast. No undo: for a delete that can be undone use
 *           lib/use-undo-delete.js instead of a question.
 * Related:  components/ui/Dialog.jsx, __tests__/AskFirst.test.jsx.
 *
 * Order: the action, then «ביטול». Focus starts on «ביטול», so Enter never
 * confirms by accident. When the action itself is a cancel, pass
 * `cancels: true`: the way out reads «חזרה», so two buttons never both say
 * «ביטול». After the action, when the pressed button is gone (its row was
 * deleted), focus goes to the section it was in and not to the page's top.
 *
 * @example
 * const { ask, question } = useAskFirst();
 * <Button onClick={() => ask({ title, body, confirm, run: () => remove(id) })} />
 * {question}
 */

import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";
import { showErrorToast } from "@/lib/errors";

/**
 * @typedef {{ title: string, body?: string, confirm: string, danger?: boolean,
 *   cancels?: boolean, run: () => unknown }} Question
 */

/** @param {{ asked: Question, place: Element | null, onClose: () => void }} props */
function AskFirstDialog({ asked, place, onClose }) {
  const t = useTranslations("settings.security.common");
  const tBack = useTranslations("dashboard.producer.orders.actions");
  const tError = useTranslations("error");
  const titleId = useId();
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      await asked.run();
    } catch (err) {
      showErrorToast(err, tError);
    } finally {
      onClose();
    }
  };

  const focusPlace = () => {
    // The action already moved focus (a cancelled event's row, in its new list).
    if (document.activeElement && document.activeElement !== document.body) return null;
    const el = place?.isConnected ? place : document.querySelector("main");
    if (el instanceof HTMLElement) {
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    }
    return null;
  };

  // In <body>: inside a `space-y-*` card the scrim took the card's margin.
  return createPortal(
    <Dialog labelledBy={titleId} size="sm" fallbackFocus={focusPlace} dismissible={!busy} onClose={onClose} className="space-y-4" testId="ask-first">
      <Heading level={2} size={4} id={titleId} className="[overflow-wrap:anywhere]">{asked.title}</Heading>
      {asked.body && <p className="whitespace-pre-line text-sm text-fg-muted [overflow-wrap:anywhere]">{asked.body}</p>}
      <ActionRow>
        <Button variant={asked.danger === false ? "primary" : "danger"} loading={busy} onClick={confirm} data-testid="ask-first-confirm">
          {asked.confirm}
        </Button>
        <Button variant="outlined" disabled={busy} onClick={onClose} data-autofocus data-testid="ask-first-cancel">
          {asked.cancels ? tBack("back") : t("cancel")}
        </Button>
      </ActionRow>
    </Dialog>,
    document.body,
  );
}

export function useAskFirst() {
  const [asked, setAsked] = useState(/** @type {{ q: Question, place: Element | null } | null} */ (null));
  return {
    /** @param {Question} q */
    ask: (q) => setAsked({ q, place: document.activeElement?.closest("section, main") ?? null }),
    question: asked ? <AskFirstDialog asked={asked.q} place={asked.place} onClose={() => setAsked(null)} /> : null,
  };
}
