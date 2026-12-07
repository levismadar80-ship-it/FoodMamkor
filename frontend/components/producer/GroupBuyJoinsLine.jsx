// @ts-check
"use client";

/**
 * Module:   GroupBuyJoinsLine
 * Purpose:  One line on the insights page: how many people joined this
 *           business's group buys in the last 30 days, and how many units
 *           they took. Hidden at 0 and on a payload without the key, so a
 *           business without group buys sees nothing new.
 * Does NOT: count anything (backend producer_insights `group_buy_joins`).
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point) ·
 *           components/producer/ShareVisitsLine.jsx (the same line shape).
 */

import { useTranslations } from "next-intl";
import { UsersThree } from "@phosphor-icons/react";

/** @param {{ joins?: { people?: number, units?: number } | null }} props */
export default function GroupBuyJoinsLine({ joins }) {
  const t = useTranslations("dashboard.producer.analytics");
  const people = joins?.people || 0;
  if (people <= 0) return null;
  const units = joins?.units || people;
  return (
    <p data-testid="insights-group-buy-joins" className="flex items-center gap-2 text-sm text-text">
      <UsersThree size={18} aria-hidden="true" className="text-primary shrink-0" />
      {t("group_buy_joins", { people, units })}
    </p>
  );
}
