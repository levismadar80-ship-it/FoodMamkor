// @ts-check
/**
 * Module:   FoodSafetyNote
 * Purpose:  What to do when food may have made somebody ill, shown in a report
 *           window once that reason is chosen.
 * Does NOT: send anything.
 * Related:  components/BusinessReportDialog.jsx, components/ReportButton.jsx
 * History:  MEH-1266; its own file since both windows show it (MEH-4821)
 */
import { useTranslations } from "next-intl";
import ExternalLink from "@/components/ui/ExternalLink";

const phone = (/** @type {import("react").ReactNode} */ chunks) => (
  <ExternalLink href="tel:*5400" dir="ltr" className="text-link whitespace-nowrap">{chunks}</ExternalLink>
);

/** @param {{ category: string }} props */
export default function FoodSafetyNote({ category }) {
  const t = useTranslations("report");
  return (
    <div aria-live="polite">
      {category === "food_safety" && (
        <p className="text-sm text-text" data-testid="food-safety-note">{t.rich("food_safety_note", { phone })}</p>
      )}
    </div>
  );
}
