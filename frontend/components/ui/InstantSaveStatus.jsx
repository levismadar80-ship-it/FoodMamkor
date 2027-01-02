"use client";
// @ts-check
/**
 * Module:   components/ui/InstantSaveStatus
 * Purpose:  The «נשמר» line and the error line under a field that saves on
 *           change (lib/use-instant-profile-save.js).
 * Related:  ReservistOwnedCard.jsx, cards/KashrutKitchenField.jsx.
 * History:  MEH-4379 — extracted with the hook (rule of two, MEH-3612).
 */
import { Warning } from "@phosphor-icons/react";
import InlineMessage from "@/components/ui/InlineMessage";
import { uiNames } from "@/components/ui/UiNames";

/**
 * @param {{ saved: boolean, savedText: string, errorMsg: string | null }} props
 */
export default function InstantSaveStatus({ saved, savedText, errorMsg }) {
  return (
    <>
      <p aria-live="polite" className="text-xs text-primary min-h-5 md:min-h-4">
        {saved ? savedText : ""}
      </p>
      {errorMsg && (
        <InlineMessage size="xs" className="flex items-center gap-1.5">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          {uiNames(errorMsg)}
        </InlineMessage>
      )}
    </>
  );
}
