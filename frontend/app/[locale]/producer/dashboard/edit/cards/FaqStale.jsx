"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/FaqStale
 * Purpose:  One line under an answer she has not gone over for half a year,
 *           with «כן, עדיין נכונה». Changing it is the row's own «עריכה».
 * Touches:  POST /producers/me/faqs/{id}/confirm (moves its date, not the text).
 * Does NOT: decide what is old: the ids come with /producers/me
 *           (`stale_faq_ids`, backend/app/services/producer_faqs.py FAQ_STALE_AFTER).
 * Related:  ./FaqCard.jsx (the one user; a contradiction with the page wins over
 *           this line) · backend/app/services/page_freshness.py (the monthly email).
 * History:  MEH-3506 (creation).
 *
 * States: asking · sending · failed (the line stays, with an error).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";

/** @param {{ faq: { id: string, question: string }, onConfirmed: () => void }} props */
export default function FaqStale({ faq, onConfirmed }) {
  const t = useTranslations("dashboard.producer.faq");
  const tErr = useTranslations("error");
  const [state, setState] = useState(/** @type {"ask" | "sending" | "failed"} */ ("ask"));

  const yes = async () => {
    setState("sending");
    try {
      await api.post(`/producers/me/faqs/${faq.id}/confirm`);
      onConfirmed();
    } catch {
      setState("failed");
    }
  };

  return (
    <div className="mt-2" data-testid="faq-stale">
      <InlineMessage tone="info" size="xs">{t("stale")}</InlineMessage>
      <Button
        variant="outlined"
        size="sm"
        className="mt-2"
        onClick={yes}
        loading={state === "sending"}
        aria-label={t("stale_yes_aria", { question: faq.question })}
        data-testid="faq-stale-yes"
      >
        {t("stale_yes")}
      </Button>
      {state === "failed" && <InlineMessage size="xs" className="mt-1">{tErr("generic")}</InlineMessage>}
    </div>
  );
}
