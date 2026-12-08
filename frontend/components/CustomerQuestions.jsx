// @ts-check
"use client";

/**
 * Module:   CustomerQuestions
 * Purpose:  «שאלות שלקוחות שואלים» — up to 3 questions customers usually ask
 *           a business of this category that the page does not answer yet,
 *           most important first. Each question is a link to the field that
 *           answers it.
 * Does NOT: decide which questions are missing — the server does
 *           (backend/app/services/customer_questions.py) and sends the ids as
 *           `customer_questions_missing` on /producers/me.
 * States:   0 missing → renders nothing. 1–3 → all shown. More than 3 → the
 *           first 3. Every question has «לא רלוונטי לעסק שלנו»; the choice is
 *           kept on the server (hooks/useDismissedHints.js) with «ביטול» right
 *           after, and the card's own «להחזיר את מה שהסתרתם» brings it back.
 * History:  MEH-4463, 08/12/2026.
 */

import { Link } from "@/i18n/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { trackEvent } from "@/lib/analytics";
import { CaretLeft } from "@phosphor-icons/react";

const EDIT_HUB = "/producer/dashboard/edit";
const MAX_SHOWN = 3;

/** Where each question is answered (anchors in lib/dashboard-edit-anchors.js). */
export const QUESTION_HREF = {
  kosher: `${EDIT_HUB}#kashrut`,
  prices: `${EDIT_HUB}#profile-products`,
  delivery_fee: `${EDIT_HUB}#delivery`,
  payment: `${EDIT_HUB}#payment-info`,
  allergens: `${EDIT_HUB}#profile-products`,
  ingredients: `${EDIT_HUB}#profile-products`,
  storage: `${EDIT_HUB}#profile-products`,
};

/** Optional reasons after «לא רלוונטי» — one tap, no typing (MEH-4463). */
export const NOT_RELEVANT_REASONS = ["dont_have", "not_asked", "already_answered"];

/**
 * @param {{ producer: any, dh: ReturnType<typeof import("@/hooks/useDismissedHints").default> }} props
 */
export default function CustomerQuestions({ producer, dh }) {
  const t = useTranslations("dashboard.producer.questions");
  // The business page's «שאלות נפוצות» already asks «איך משלמים?» — one key.
  const tChips = useTranslations("whatsapp.question_chips");
  const question = (/** @type {string} */ id) => (id === "payment" ? tChips("payment_q") : t(`items.${id}.q`));
  // «ביטול» right after hiding — the site's existing undo word, one key.
  const tUndo = useTranslations("rescue.dashboard");
  // The question whose reason was already given, so the reason row closes.
  const [reasonGiven, setReasonGiven] = useState(/** @type {string | null} */ (null));
  if (!producer) return null;

  const justHidden = dh.lastHidden?.startsWith("question:") ? dh.lastHidden : null;
  const missing = dh.missingQuestions.filter((/** @type {string} */ id) => QUESTION_HREF[id]);
  if (missing.length === 0 && !justHidden) return null;
  const shown = missing.slice(0, MAX_SHOWN);

  return (
    <section className="mt-6 border-t border-border pt-5" data-testid="customer-questions" aria-labelledby="customer-questions-title">
      <h3 id="customer-questions-title" className="font-headline-md text-base font-bold text-text">
        {t("title")}
      </h3>
      <p className="text-sm text-fg-muted mt-1">{t("sub")}</p>
      {justHidden && (
        <p role="status" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-text" data-testid="customer-question-hidden">
          {t("hidden")}
          <button type="button" onClick={dh.undo} className="min-h-touch px-1 text-primary underline underline-offset-2 focus-ring rounded">
            {tUndo("leftover_undo")}
          </button>
        </p>
      )}
      {justHidden && reasonGiven !== justHidden && (
        // Statistics only, to refine the question list; ignoring it costs nothing.
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-fg-muted" data-testid="customer-question-reasons">
          <span>{t("reason_ask")}</span>
          {NOT_RELEVANT_REASONS.map((reason) => (
            <button
              key={reason}
              type="button"
              onClick={() => {
                trackEvent("customer_question_not_relevant", { question: justHidden.slice("question:".length), reason });
                setReasonGiven(justHidden);
              }}
              className="min-h-touch rounded-full border border-border px-3 text-text focus-ring"
            >
              {t(`reasons.${reason}`)}
            </button>
          ))}
        </div>
      )}
      <ul className="mt-3 space-y-3">
        {shown.map((id) => (
          <li key={id} data-testid={`customer-question-${id}`} className="flex flex-col gap-1">
            <span className="text-sm font-medium text-text">{question(id)}</span>
            <span className="text-xs text-fg-muted">{t(`items.${id}.hint`)}</span>
            <span className="flex flex-wrap items-center gap-x-4">
              <Link
                href={QUESTION_HREF[id]}
                className="inline-flex items-center gap-1 min-h-touch text-sm text-primary font-medium focus-ring rounded"
              >
                {t("answer")}
                <CaretLeft size={14} aria-hidden="true" className="shrink-0 ltr:rotate-180" />
              </Link>
              <button
                type="button"
                onClick={() => dh.hide(`question:${id}`)}
                className="min-h-touch text-xs text-fg-muted underline underline-offset-2 focus-ring rounded"
                data-testid={`customer-question-dismiss-${id}`}
              >
                {t("not_relevant")}
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
