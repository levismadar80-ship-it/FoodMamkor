// @ts-check
"use client";
/**
 * Module:   dashboard/WritingHelp
 * Purpose:  «הצעת ניסוח» under a text field (MEH-4467): sends the few words
 *           the owner typed, shows a clearer wording as an editable preview,
 *           and on «שימוש בהצעה» hands it to the field.
 * Touches:  POST /producers/me/writing-help only.
 * Does NOT: save, publish or moderate (the field's own save does), or write
 *           from an empty field: it asks for a few words first.
 * Used by:  offer/PostsCard.jsx (an update), edit/cards/FaqCard.jsx (an
 *           answer), edit/cards/OwnerStoryCard.jsx (the owner story).
 * Related:  components/AiTextSuggest.jsx (the button and the preview, shared
 *           with the product description and the review reply).
 * History:  MEH-4467 (creation; Sapir 30/12, «כפתור בתוך הטופס»)
 */
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import AiTextSuggest from "@/components/AiTextSuggest";

const OWN_WORDS = new Set(["cta", "hint", "no_name", "choose"]);

/**
 * @param {{
 *   kind: "update" | "faq" | "story",
 *   text: string,
 *   question?: string,
 *   onUse: (text: string) => void,
 *   fieldId: string,
 *   maxLength: number,
 *   onOpenChange: (open: boolean) => void,
 * }} props  fieldId: the field the wording lands in; it takes the focus back.
 *   onOpenChange: a preview is waiting, so the form holds its own save
 */
export default function WritingHelp({ kind, text, question = "", onUse, fieldId, maxLength, onOpenChange }) {
  const own = useTranslations("dashboard.producer.writing_help");
  const shared = useTranslations("settings.products.describe");
  const errors = useTranslations("error.api");
  // The words every AI suggestion shares live once, with the product description.
  const t = (/** @type {string} */ key) => {
    if (key === "failed") return errors("writing_help_unavailable");
    return OWN_WORDS.has(key) ? own(key) : shared(key);
  };
  return (
    <AiTextSuggest
      t={t}
      testId="writing-help"
      idPrefix={fieldId}
      maxLength={maxLength}
      focusAfterUse={fieldId}
      // The whole request: a changed question makes the suggestion old too.
      source={JSON.stringify([kind, text, question])}
      onOpenChange={onOpenChange}
      ready={() => text.trim() !== ""}
      request={async () => {
        const r = await api.post("/producers/me/writing-help", {
          kind,
          text: text.trim(),
          ...(question.trim() ? { question: question.trim() } : {}),
        });
        return typeof r.data?.text === "string" ? r.data.text : "";
      }}
      onUse={onUse}
    />
  );
}
