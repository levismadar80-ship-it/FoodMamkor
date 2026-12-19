// @ts-check
"use client";

/**
 * Module:   DismissedHintsFooter
 * Purpose:  The two lines under a list of dashboard tips the owner can mark
 *           «לא רלוונטי לעסק שלנו»: the save error, and «להחזיר את מה
 *           שהסתרתם» while anything is hidden.
 * Does NOT: hide or list tips (hooks/useDismissedHints.js keeps them;
 *           CustomerQuestions.jsx and ProfileCompletenessCard.jsx show them).
 * History:  MEH-4463, moved out of ProfileCompletenessCard 15/12/2026 so the
 *           live business's own questions card (producer/CustomerQuestionsCard.jsx)
 *           uses the same lines.
 */

import { useTranslations } from "next-intl";
import InlineMessage from "@/components/ui/InlineMessage";
import Pressable from "@/components/ui/Pressable";

/** @param {{ dh: ReturnType<typeof import("@/hooks/useDismissedHints").default> }} props */
export default function DismissedHintsFooter({ dh }) {
  const tQ = useTranslations("dashboard.producer.questions");
  // Shared words, one key each (messages-hygiene): the save error.
  const tSave = useTranslations("settings.profile");
  return (
    <>
      {dh.failed && (
        <InlineMessage data-testid="dismissed-hints-error">{tSave("save_error_fallback")}</InlineMessage>
      )}
      {dh.hints.length > 0 && (
        <Pressable
          onClick={dh.restoreAll}
          data-testid="dismissed-hints-restore"
          className="mt-4 min-h-touch text-sm text-primary underline underline-offset-2 focus-ring rounded"
        >
          {tQ("restore")}
        </Pressable>
      )}
    </>
  );
}
