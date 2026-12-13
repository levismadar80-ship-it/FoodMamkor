// @ts-check
"use client";

/**
 * Module:   OwnerGuidesCard
 * Purpose:  The «מדריכים» group on the dashboard's tools tab: one row per
 *           business guide, with its reading time. The library half of the
 *           placement Sapir chose 29/11/2026 (the other half is the links
 *           next to the action: ImagesCard, RequestReviewCard, the orders page).
 *           `guides.*` is a server-only namespace (lib/client-messages.js), so
 *           the reading time has its own dashboard key with the same text.
 * Does NOT: hold the list — lib/owner-guides.js does, shared with the public
 *           guides index.
 * History:  29/11/2026 (creation). Refs MEH-3429.
 */
import { useTranslations } from "next-intl";
import { BookOpenText, CaretDown } from "@phosphor-icons/react";
import { Forward } from "@/components/producer/ToolGroupCard";
import { Link } from "@/i18n/navigation";
import { dashboardGuideGroups } from "@/lib/owner-guides";

/** @param {{ isOrganizer?: boolean }} props */
export default function OwnerGuidesCard({ isOrganizer = false }) {
  const t = useTranslations("dashboard.producer.guides");
  const groups = dashboardGuideGroups({ isOrganizer });
  return (
    <div data-testid="owner-guides-card" className="bg-surface border border-border rounded-lg p-5">
      <BookOpenText size={24} className="text-primary mb-2" aria-hidden="true" />
      {/* The card's own title, as the other tool cards carry theirs (a raw
          <h2> is gated by design-system/no-html-heading). */}
      <p className="font-headline-md text-lg font-bold mb-1">{t("heading")}</p>
      {/* 8/12/2026: four topic groups (lib/owner-guides.js GUIDE_GROUPS).
          MEH-4467: each group folds under its name, closed, so the fifteen
          rows (≈1,100px at 390) are four lines until she opens one. A
          native <details>: find-in-page still opens it. */}
      {groups.map((group) => (
        <details key={group.key} data-testid={`owner-guides-group-${group.key}`} className="group border-t border-border first-of-type:mt-2">
          <summary className="flex items-center justify-between gap-3 py-3 min-h-touch cursor-pointer list-none [&::-webkit-details-marker]:hidden focus-ring">
            <span className="font-semibold text-text">{t(`groups.${group.key}`)}</span>
            <CaretDown size={18} className="shrink-0 text-primary transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <ul className="border-t border-border">
            {group.rows.map((row) => (
              <li key={row.key} className="border-b border-border last:border-b-0">
                <Link
                  href={row.href}
                  data-testid={`owner-guide-${row.key}`}
                  className="flex items-center justify-between gap-3 py-3 min-h-touch hover:text-primary focus-ring"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold">{t(`rows.${row.key}`)}</span>
                    <span className="block text-sm text-fg-muted">{t("minutes", { minutes: row.readMinutes })}</span>
                  </span>
                  <Forward />
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}
