// @ts-check
"use client";

/**
 * Module:   CustomerQuestionsCard
 * Purpose:  «שאלות שלקוחות שואלים עסקים כמו שלכם» as a card of its own on the
 *           dashboard home of a live business whose page is complete. Such a
 *           business never sees the setup checklist (MEH-1397), which is where
 *           the questions sat, so until 15/12 it never saw them at all.
 * States:   No question open and none just hidden → renders nothing (a card
 *           with nothing to do is noise, MEH-1397). Otherwise the questions,
 *           then the save error / «להחזיר את מה שהסתרתם».
 * Does NOT: decide which questions are open (services/customer_questions.py)
 *           or show for a business still setting up (the checklist holds the
 *           questions then, ProfileCompletenessCard.jsx).
 * History:  MEH-4463, 15/12/2026.
 */

import CustomerQuestions from "@/components/CustomerQuestions";
import DismissedHintsFooter from "@/components/DismissedHintsFooter";
import useDismissedHints from "@/hooks/useDismissedHints";

/** @param {{ producer: any }} props */
export default function CustomerQuestionsCard({ producer }) {
  const dh = useDismissedHints(producer);
  if (!producer) return null;
  const justHidden = dh.lastHidden?.startsWith("question:");
  if (dh.missingQuestions.length === 0 && !justHidden) return null;
  return (
    <div
      data-testid="customer-questions-card"
      className="bg-background border border-border rounded-lg p-6 md:p-8 mb-8"
    >
      <CustomerQuestions producer={producer} dh={dh} standalone />
      <DismissedHintsFooter dh={dh} />
    </div>
  );
}
