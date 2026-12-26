// @ts-check
"use client";

/**
 * Module:   DismissHintMenu
 * Purpose:  The ⋮ at the end of a dashboard suggestion row, holding one item,
 *           «לא רלוונטי לעסק שלנו». A rare action sits behind the row's
 *           overflow menu, as on LinkedIn and YouTube («Not interested» under
 *           ⋯), instead of a repeated line under every row (Sapir 08/12).
 * Does NOT: save anything — `onDismiss` does (hooks/useDismissedHints.js).
 * Related:  components/admin/AdminRowMenu.jsx (the menu, `touch` = 44px) ·
 *           components/CustomerQuestions.jsx · components/ProfileCompletenessCard.jsx
 * History:  MEH-4463, 08/12/2026.
 */

import { useTranslations } from "next-intl";
import AdminRowMenu from "@/components/admin/AdminRowMenu";

/**
 * @param {{ item: string, onDismiss: () => void, testId: string, label?: string }} props
 *   item — the row's text, for the screen-reader name of the ⋮.
 *   label — the menu item's words when «לא רלוונטי» is not the reason
 *   (CommunityRow: «כבר הצטרפתי»).
 */
export default function DismissHintMenu({ item, onDismiss, testId, label }) {
  const t = useTranslations("dashboard.producer.questions");
  return (
    <span data-testid={testId} className="shrink-0">
      <AdminRowMenu
        touch
        ariaLabel={t("menu_aria", { item })}
        items={[{ key: "not_relevant", label: label ?? t("not_relevant"), onSelect: onDismiss }]}
      />
    </span>
  );
}
