// @ts-check
"use client";

/**
 * Module:   DraftBanner
 * Purpose:  «שמרנו טיוטה ממילוי קודם. רוצים להמשיך?» on the business sign-up,
 *           above the list of ways and above the form.
 * Does NOT: read or delete the draft (RegisterProducerClient does).
 * History:  MEH-1769 (creation, inside RegisterProducerClient); MEH-4590
 *           (own file, shown on the opening screen too).
 */

import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";

/** @param {{ onContinue: () => void, onDismiss: () => void }} props */
export default function DraftBanner({ onContinue, onDismiss }) {
  const t = useTranslations();
  return (
    <div data-testid="register-draft-banner" className="bg-green-50 border border-primary/20 rounded-md px-4 py-3 mb-4 flex items-center justify-between gap-3 text-sm">
      <span className="text-text">{t("auth.register.producer.draft.prompt")}</span>
      <div className="flex shrink-0 gap-3 whitespace-nowrap">
        <Pressable data-testid="register-draft-continue" onClick={onContinue} className="min-h-touch min-w-touch md:min-h-8 md:min-w-8 text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">{t("auth.register.producer.draft.continue")}</Pressable>
        <Pressable data-testid="register-draft-dismiss" onClick={onDismiss} className="min-h-touch min-w-touch md:min-h-8 md:min-w-8 text-fg-muted hover:text-text">{t("auth.register.producer.draft.dismiss")}</Pressable>
      </div>
    </div>
  );
}
