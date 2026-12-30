// @ts-check
"use client";

/**
 * Module:   OwnerAssistantNudge
 * Purpose:  The assistant speaks first: on the dashboard home of a business in
 *           draft that still has items before «שליחה לבדיקה», one line says
 *           so and a button opens the assistant on «מה הצעד הבא שלי?». A new
 *           owner does not have to know the assistant exists. No number: the
 *           checklist under it counts its own steps, and the two disagreed.
 * Touches:  nothing (opens the assistant through lib/owner-page-updated.js).
 * Does NOT: list the items (ProfileCompletenessCard, right under it, does) or
 *           call the model before she taps.
 * Related:  components/owner-assistant/OwnerAssistant.jsx (opens) ·
 *           lib/submission-gate.js (what is left).
 * History:  MEH-3902 (26/11; Shopify shows Sidekick suggestions on the admin home).
 */

import { useTranslations } from "next-intl";
import { Sparkle } from "@phosphor-icons/react";
import Button from "@/components/ui/Button";
import { MISSING_EMAIL_VERIFIED, MISSING_PHONE_VERIFIED, submissionMissingItems } from "@/lib/submission-gate";
import { openOwnerAssistant } from "@/lib/owner-page-updated";

/** @param {{ producer: any, variant?: "card" | "link" }} props link: one quiet line inside the setup card, so its first step keeps the one filled button (visual review on #8046, 27/12) */
export default function OwnerAssistantNudge({ producer, variant = "card" }) {
  const t = useTranslations("owner_assistant.nudge");
  if (!producer || producer.status !== "draft") return null;
  // The assistant can fill the page, not confirm a phone or an email: with only
  // those left it has nothing to offer.
  const canHelp = submissionMissingItems(producer).some((item) => item !== MISSING_PHONE_VERIFIED && item !== MISSING_EMAIL_VERIFIED);
  if (!canHelp) return null;
  if (variant === "link") {
    return (
      <p data-testid="owner-assistant-nudge" data-variant="link" className="mt-3 flex items-start sm:items-center gap-x-2 text-sm text-fg-muted">
        <Sparkle size={16} aria-hidden="true" className="text-primary shrink-0 mt-0.5 sm:mt-0" />
        {/* Only the sentence and its link may wrap: the icon stays beside them. */}
        <span className="flex flex-wrap items-center gap-x-2">
          <span>{t("body")}</span>
          <Button variant="text" size="sm" onClick={() => openOwnerAssistant("next_step")} className="!px-0 underline underline-offset-2">
            {t("cta")}
          </Button>
        </span>
      </p>
    );
  }
  return (
    <section
      data-testid="owner-assistant-nudge"
      className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4"
    >
      <Sparkle size={20} aria-hidden="true" className="text-primary shrink-0 hidden sm:block" />
      <p className="text-sm text-text flex-1">{t("body")}</p>
      <Button variant="outlined" size="sm" onClick={() => openOwnerAssistant("next_step")} className="self-start sm:self-auto">
        {t("cta")}
      </Button>
    </section>
  );
}
