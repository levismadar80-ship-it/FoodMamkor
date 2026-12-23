// @ts-check
"use client";

/**
 * Module:   CustomerQuestionsCard
 * Purpose:  «שאלות שלקוחות שואלים עסקים כמו שלכם» as a card of its own on the
 *           dashboard home of a live business whose page is complete. Such a
 *           business never sees the setup checklist (MEH-1397), which is where
 *           the questions sat, so until 15/12 it never saw them at all.
 * States:   A question open, or one just hidden (for «ביטול») → the card:
 *           the questions, then the save error / «להחזיר את מה שהסתרתם».
 *           None open but some hidden → one line, no card, so a question
 *           hidden on an earlier visit can still be brought back. Nothing
 *           open or hidden → nothing (a card with nothing to do is noise,
 *           MEH-1397). Ids this build doesn't know count as not open, as in
 *           CustomerQuestions.jsx.
 * Does NOT: decide which questions are open (services/customer_questions.py)
 *           or show for a business still setting up (the checklist holds the
 *           questions then, ProfileCompletenessCard.jsx).
 * History:  MEH-4463, 15/12/2026. MEH-4467, 23/12: closed to one row (the
 *           title and «X מתוך Y»); the questions open on tap. On a phone the
 *           open card was 856px, taller than everything above it together.
 */

import { useTranslations } from "next-intl";
import CustomerQuestions, { QUESTION_HREF, questionsProgress } from "@/components/CustomerQuestions";
import GoogleDetailsCheck from "@/components/producer/GoogleDetailsCheck";
import DismissedHintsFooter from "@/components/DismissedHintsFooter";
import FoldCard from "@/components/ui/FoldCard";
import Heading from "@/components/ui/Heading";
import useDismissedHints from "@/hooks/useDismissedHints";

const BOX = "bg-surface border border-border rounded-lg p-4 mb-8";
const HASHES = ["customer-questions"];

/** @param {{ producer: any }} props */
export default function CustomerQuestionsCard({ producer }) {
  const dh = useDismissedHints(producer);
  const tQ = useTranslations("dashboard.producer.questions");
  if (!producer) return null;
  const justHidden = dh.lastHidden?.startsWith("question:");
  const open = dh.missingQuestions.filter((id) => Object.hasOwn(QUESTION_HREF, id));
  // Google shows other details: said in the open, never inside the closed row.
  const google = <GoogleDetailsCheck producer={producer} quiet className={BOX} />;
  if (open.length === 0 && !justHidden) {
    // MEH-4463 (15/12): without this line a question hidden on an earlier
    // visit could never come back once nothing else was open.
    const hiddenCount = dh.hints.filter((key) => key.startsWith("question:")).length;
    if (hiddenCount === 0) return google;
    return (
      <>
        {google}
        <div data-testid="customer-questions-hidden-only" className="mb-8 text-sm text-fg-muted">
          <p>{tQ("hidden_only", { count: hiddenCount })}</p>
          <DismissedHintsFooter dh={dh} />
        </div>
      </>
    );
  }
  const progress = questionsProgress(dh);
  return (
    <>
      {google}
      <FoldCard
        id="customer-questions"
        hashes={HASHES}
        data-testid="customer-questions-card"
        summary={
          <>
            <Heading level={2} size={4} id="customer-questions-title">{tQ("title")}</Heading>
            {progress && (
              <span className="block text-sm text-fg-muted" data-testid="customer-questions-progress">
                {tQ("progress", progress)}
              </span>
            )}
          </>
        }
      >
        <CustomerQuestions producer={producer} dh={dh} standalone />
        <DismissedHintsFooter dh={dh} />
      </FoldCard>
    </>
  );
}
