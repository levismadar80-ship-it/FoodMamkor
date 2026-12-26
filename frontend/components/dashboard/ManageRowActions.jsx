// @ts-check
"use client";

/**
 * Module:   ManageRowActions
 * Purpose:  The action strip of one row in «האירועים שלי», «הסדנאות והחוויות שלי» and «המתכונים שלי»:
 *           «עריכה» and «שכפול» stay out, the rarer and riskier «ביטול» /
 *           «הפעלה» and «מחיקה» move into the row's ⋮ (Eventbrite and Airbnb
 *           keep cancel and delete behind the listing's overflow menu). At 390
 *           the four boxed buttons wrapped and «מחיקה» sat next to «ביטול».
 * Does NOT: confirm or call the API — the page's handlers do (cancel and
 *           delete ask first, lib/use-ask-first.jsx).
 * Related:  app/[locale]/producer/dashboard/events/page.js ·
 *           app/[locale]/producer/dashboard/experiences/page.js ·
 *           components/admin/AdminRowMenu.jsx (the ⋮, `touch` = 44px).
 * History:  MEH-4467 (creation, from the two pages' copies).
 */

import { useTranslations } from "next-intl";
import { Copy, PencilSimple } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import AdminRowMenu from "@/components/admin/AdminRowMenu";

const LINK = "inline-flex items-center gap-1 border border-border rounded-sm px-3 py-1.5 min-h-touch text-xs hover:bg-green-50 transition";

/**
 * @param {{
 *   t: (key: string) => string, title: string, editHref: string, duplicateHref?: string, duplicateTestId?: string,
 *   toggle?: null | { active: boolean, onSelect: () => void }, onDelete: () => void, busy?: boolean,
 * }} props
 *   t — the page's namespace (action_edit / action_duplicate / action_cancel /
 *   action_activate / action_delete). toggle — null when the row cannot be
 *   cancelled (past, or not approved; a recipe never). No duplicateHref → no
 *   «שכפול» (a recipe has no «start from this one»).
 */
export default function ManageRowActions({ t, title, editHref, duplicateHref, duplicateTestId, toggle = null, onDelete, busy = false }) {
  // «אפשרויות עבור: …», the ⋮ name the dashboard's other row menus use (one key).
  const tQ = useTranslations("dashboard.producer.questions");
  const items = [
    ...(toggle
      ? [{ key: "toggle", label: t(toggle.active ? "action_cancel" : "action_activate"), onSelect: toggle.onSelect, disabled: busy }]
      : []),
    { key: "delete", label: t("action_delete"), onSelect: onDelete, tone: /** @type {"danger"} */ ("danger"), disabled: busy },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Link href={editHref} aria-label={`${t("action_edit")}: ${title}`} className={LINK}>
        <PencilSimple size={16} aria-hidden="true" />
        {t("action_edit")}
      </Link>
      {/* MEH-3438: a repeat starts from this one, date cleared. */}
      {duplicateHref && (
        <Link href={duplicateHref} aria-label={`${t("action_duplicate")}: ${title}`} data-testid={duplicateTestId} className={LINK}>
          <Copy size={16} aria-hidden="true" />
          {t("action_duplicate")}
        </Link>
      )}
      <AdminRowMenu touch ariaLabel={tQ("menu_aria", { item: title })} items={items} />
    </div>
  );
}
