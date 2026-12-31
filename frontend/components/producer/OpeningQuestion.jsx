// @ts-check
"use client";

/**
 * Module:   OpeningQuestion
 * Purpose:  «מה היה קשה או לא ברור?», one optional question on the dashboard
 *           home after a shop was sent for approval. The answer reaches
 *           Mehamakor's morning email with the shop's name.
 * Touches:  POST /producers/me/answer · localStorage
 *           mehamakor.opening_question.<producer id> (answered or closed).
 * Does NOT: decide when it is asked (the dashboard home does), or ask again on
 *           this device once it was answered or closed.
 * States:   open · sending · failed (the words stay) · sent (one thank-you
 *           line until she leaves the page) · closed (nothing).
 * Related:  AccountDeleteCard.jsx asks the other question («למה אתם עוזבים?»).
 * History:  MEH-4467 (creation, Sapir 30/12/2026).
 */

import { useCallback, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { formErrorMessage } from "@/lib/errors";
import { notifyClientStore, useStoredValue } from "@/lib/use-client-store";
import SHARED from "@/lib/server-form-constants.json";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import InlineMessage from "@/components/ui/InlineMessage";
import OptionalMark from "@/components/ui/OptionalMark";
import Textarea from "@/components/ui/Textarea";

const KEY = "mehamakor.opening_question.";
const ANSWER_MAX = SHARED.field_max.StepAnswerIn.text;

/** @param {{ producerId: string }} props */
export default function OpeningQuestion({ producerId }) {
  const t = useTranslations("dashboard.producer.opening_question");
  const tDash = useTranslations("dashboard.producer");
  const tErr = useTranslations("error");
  const key = `${KEY}${producerId}`;
  // eslint-disable-next-line no-restricted-syntax -- the dashboard renders only after the client has auth, so nothing server-painted changes (as in OrdersIntroCard.jsx)
  const done = useStoredValue(useCallback(() => window.localStorage.getItem(key) === "1", [key]), true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState("");
  const field = useRef(/** @type {HTMLTextAreaElement | null} */ (null));

  const remember = () => {
    try {
      window.localStorage.setItem(key, "1");
      notifyClientStore();
    } catch {
      // Private mode: it may ask again next time, nothing breaks.
    }
  };

  if (sent) return <InlineMessage tone="success" data-testid="opening-question-sent">{t("thanks")}</InlineMessage>;
  if (done || closed) return null;

  const submit = async (/** @type {import("react").FormEvent} */ event) => {
    event.preventDefault();
    if (!text.trim()) {
      // A pale button read as broken; nothing typed yet leads to the field.
      field.current?.focus();
      return;
    }
    setSending(true);
    setError("");
    try {
      await api.post("/producers/me/answer", { place: "shop_opened", text: text.trim() });
      setSent(true);
      remember();
    } catch (error_) {
      setError(formErrorMessage(error_, tErr, t("failed")));
    } finally {
      setSending(false);
    }
  };
  const close = () => {
    setClosed(true);
    remember();
  };

  return (
    <Card as="section" data-testid="opening-question">
      <form onSubmit={submit} className="space-y-3">
        <Textarea
          id="opening-question"
          ref={field}
          label={<>{t("question")} <OptionalMark /></>}
          helperText={t("help")}
          maxLength={ANSWER_MAX}
          rows={2}
          value={text}
          onChange={(/** @type {any} */ event) => setText(event.target.value)}
        />
        {error && <InlineMessage>{error}</InlineMessage>}
        <ActionRow>
          <Button type="submit" size="sm" busy={sending}>{tDash("orders.actions.send")}</Button>
          <Button variant="text" size="sm" busy={sending} onClick={close}>{tDash("orders.intro.later")}</Button>
        </ActionRow>
      </form>
    </Card>
  );
}
