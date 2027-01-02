// @ts-check
"use client";
/**
 * Module:   AnswerHelped
 * Purpose:  «התשובה עזרה?» under the assistant's latest answer (MEH-4821).
 * Does NOT: send the question, the answer or who asked: one count, yes or no,
 *           and what the chat was about (docs/analytics-events.tsv).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import { trackEvent } from "@/lib/analytics";
import Pressable from "@/components/ui/Pressable";

/** @param {{ about: string }} props Mounted anew (`key`) for each answer. */
export default function AnswerHelped({ about }) {
  const t = useTranslations("chat.helped");
  const [answered, setAnswered] = useState(false);
  const say = (/** @type {"yes" | "no"} */ helped) => {
    trackEvent("assistant_answer_rated", { helped, about });
    setAnswered(true);
  };
  return (
    <div className="flex min-h-touch items-center justify-end gap-1 text-sm text-fg-muted" data-testid="answer-helped">
      {answered ? (
        <span role="status">{t("thanks")}</span>
      ) : (
        <span role="group" aria-label={t("question")} className="inline-flex items-center gap-1">
          <span aria-hidden="true">{t("question")}</span>
          {/** @type {const} */ (["yes", "no"]).map((helped) => (
            <Pressable key={helped} type="button" onClick={() => say(helped)}
              className="inline-flex min-h-touch min-w-touch items-center justify-center rounded-lg px-2 font-medium text-primary text-link focus-ring">
              {t(helped)}
            </Pressable>
          ))}
        </span>
      )}
    </div>
  );
}
