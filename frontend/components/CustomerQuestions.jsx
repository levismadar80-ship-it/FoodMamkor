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
 *           first 3. Kosher has «לא רלוונטי לנו», kept in this browser.
 * History:  MEH-4463, 08/12/2026.
 */

import { useEffect, useState } from "react";
import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { CaretLeft } from "@phosphor-icons/react";

const EDIT_HUB = "/producer/dashboard/edit";
const MAX_SHOWN = 3;
const DISMISS_KEY = "mehamakor.customerQuestions.notRelevant";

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

/** Questions with a second line saying what is missing. */
const WITH_HINT = new Set(["prices", "allergens", "ingredients", "storage"]);
/** Questions she can mark as not relevant (a business that is not kosher). */
const DISMISSIBLE = new Set(["kosher"]);

function readDismissed(producerId) {
  try {
    const all = JSON.parse(window.localStorage.getItem(DISMISS_KEY) || "{}");
    const mine = all?.[String(producerId)];
    return Array.isArray(mine) ? mine : [];
  } catch {
    return [];
  }
}

function writeDismissed(producerId, ids) {
  try {
    const all = JSON.parse(window.localStorage.getItem(DISMISS_KEY) || "{}") || {};
    all[String(producerId)] = ids;
    window.localStorage.setItem(DISMISS_KEY, JSON.stringify(all));
  } catch {
    // Private mode / storage full: the question just stays.
  }
}

/** @param {{ producer: any }} props */
export default function CustomerQuestions({ producer }) {
  const t = useTranslations("dashboard.producer.questions");
  // The business page's «שאלות נפוצות» already asks «איך משלמים?» — one key.
  const tChips = useTranslations("whatsapp.question_chips");
  const question = (/** @type {string} */ id) => (id === "payment" ? tChips("payment_q") : t(`items.${id}.q`));
  const [dismissed, setDismissed] = useState(/** @type {string[]} */ ([]));
  const producerId = producer?.id;

  useEffect(() => {
    if (producerId != null) setDismissed(readDismissed(producerId));
  }, [producerId]);

  const missing = (producer?.customer_questions_missing || []).filter(
    (/** @type {string} */ id) => QUESTION_HREF[id] && !dismissed.includes(id),
  );
  if (missing.length === 0) return null;
  const shown = missing.slice(0, MAX_SHOWN);

  const dismiss = (/** @type {string} */ id) => {
    const next = [...dismissed, id];
    setDismissed(next);
    writeDismissed(producerId, next);
  };

  return (
    <section className="mt-6 border-t border-border pt-5" data-testid="customer-questions" aria-labelledby="customer-questions-title">
      <h3 id="customer-questions-title" className="font-headline-md text-base font-bold text-text">
        {t("title")}
      </h3>
      <p className="text-sm text-fg-muted mt-1">{t("sub")}</p>
      <ul className="mt-3 space-y-1">
        {shown.map((id) => (
          <li key={id} data-testid={`customer-question-${id}`} className="flex items-center gap-2">
            <Link
              href={QUESTION_HREF[id]}
              className="flex flex-1 items-center gap-2 min-h-touch text-sm rounded-sm -mx-2 px-2 py-1.5 hover:bg-primary/5 transition-colors focus-ring"
            >
              <span className="flex flex-col">
                <span className="text-primary font-medium">{question(id)}</span>
                {WITH_HINT.has(id) && <span className="text-xs text-fg-muted">{t(`items.${id}.hint`)}</span>}
              </span>
              <CaretLeft size={14} aria-hidden="true" className="ms-auto shrink-0 ltr:rotate-180 text-primary" />
            </Link>
            {DISMISSIBLE.has(id) && (
              <button
                type="button"
                onClick={() => dismiss(id)}
                className="min-h-touch shrink-0 px-2 text-xs text-fg-muted underline underline-offset-2 focus-ring rounded"
                data-testid={`customer-question-dismiss-${id}`}
              >
                {t("not_relevant")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
