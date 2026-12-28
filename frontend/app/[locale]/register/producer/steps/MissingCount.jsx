// @ts-check
/**
 * Module:   MissingCount
 * Purpose:  The one line by «הבא» / «הצטרפו» that says how many items of this
 *           step are missing or invalid («שני פרטים חסרים או לא תקינים»). It is
 *           the step's single role=alert; each item carries its own message.
 * Does NOT: decide what is missing (each step does), or show a server error.
 * Related:  AccountStep.jsx · DetailsStep.jsx · ConsentSubmit.jsx (callers).
 * History:  23/12/2026 (creation, MEH-4467).
 */
import InlineMessage from "@/components/ui/InlineMessage";

/** @param {{ count: number, t: (key: string, values?: Record<string, any>) => string }} props */
export default function MissingCount({ count, t }) {
  if (count === 0) return null;
  return <InlineMessage>{t("auth.register.producer.validation.missing_count", { count })}</InlineMessage>;
}
