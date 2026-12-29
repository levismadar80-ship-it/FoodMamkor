// @ts-check
"use client";

/**
 * Module:   AiNotice
 * Purpose:  The one line under a box whose text or file is sent to Anthropic's
 *           model: what is sent, to whom, and what for (MEH-4467). The two
 *           chats had such a line; the filling and suggestion tools did not.
 * Touches:  nothing — wraps CollectionNotice, which adds the /privacy link.
 * Does NOT: gate anything. A new tool that sends what a person writes or
 *           attaches to the model renders this beside its box;
 *           __tests__/AiNoticeCoverage.test.js fails when it does not.
 * Related:  components/CollectionNotice.jsx · privacy.sections.third_parties
 *           .items.anthropic (the full list on the privacy page).
 */
import { useTranslations } from "next-intl";
import CollectionNotice from "@/components/CollectionNotice";

/**
 * @param {{ kind: "ai_fill_text"|"ai_fill_both"|"ai_fill_file"|"ai_suggest"|"ai_offer"|"pricing_fill"|"review"|"reply"|"certificate"|"stamp"|"experience",
 *   testId: string, className?: string }} props
 */
export default function AiNotice({ kind, testId, className }) {
  const t = useTranslations("privacy.collection_notice");
  const tLink = useTranslations("auth.register.consumer.terms");
  return <CollectionNotice message={t(kind)} linkLabel={tLink("privacy_link")} testId={testId} className={className} />;
}
