// @ts-check
"use client";

/**
 * Module:   DismissHintNotice
 * Purpose:  The line after a dashboard tip is hidden: what happened, and
 *           «ביטול» to bring it back (Gmail's «בוטל … ביטול» pattern).
 * Does NOT: save anything — `onUndo` does (hooks/useDismissedHints.js).
 * Related:  components/DismissHintMenu.jsx (the ⋮ that hides) ·
 *           CustomerQuestions.jsx · ProfileCompletenessCard.jsx ·
 *           producer/OwnerAttentionCard.jsx ·
 *           producer/CommunityRow.jsx — its users.
 * History:  MEH-4467 (one component for the three copies of MEH-4463's line).
 */

import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import { uiNames } from "@/components/ui/UiNames";

/** @param {{ text: string, onUndo: () => void, testId: string }} props */
export default function DismissHintNotice({ text, onUndo, testId }) {
  // One key for the shared word (messages-hygiene).
  const tUndo = useTranslations("common");
  return (
    <p role="status" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-text" data-testid={testId}>
      {uiNames(text)}
      <Pressable onClick={onUndo} data-focus="undo" className="min-h-touch px-1 text-primary underline underline-offset-2 focus-ring rounded">
        {tUndo("undo")}
      </Pressable>
    </p>
  );
}
