// @ts-check
"use client";

/**
 * Module:   PunchCard
 * Purpose:  One «כרטיסייה» as the customer sees it: whose it is, a mark for
 *           each order so far, and what is left until the gift. The owner's
 *           settings page draws the same card as a preview.
 * Does NOT: count or fetch: the card comes on each order (`punch_card`).
 * Related:  lib/punch-card.js · app/[locale]/order/[id]/OrderStatusClient.jsx ·
 *           app/[locale]/my-orders/MyOrdersClient.jsx
 * History:  Sapir 26/12/2026 (the Shopify comparison, item 4).
 */

import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react";

import { isolate } from "@/lib/bidi";

/**
 * `inList`: under a heading that already says these are her cards, the
 * business's name is title enough.
 * @param {{
 *   name: string,
 *   card: { stamps: number, needed: number, reward: string, full: boolean, active: boolean },
 *   inList?: boolean,
 * }} props
 */
export default function PunchCard({ name, card, inList = false }) {
  const t = useTranslations("punch_card");
  const { stamps, needed, full, active } = card;
  const reward = isolate(card.reward);
  return (
    <div className="bg-surface border border-border rounded-md p-4 space-y-2" data-testid="punch-card">
      <p className="font-semibold text-text break-words">{inList ? name : t("title", { name: isolate(name) })}</p>
      {/* The marks repeat the line under them, so a screen reader gets the count once. */}
      <p className="sr-only">{t("count", { stamps, needed })}</p>
      <div aria-hidden="true" className="flex flex-wrap gap-1.5" data-testid="punch-card-marks">
        {Array.from({ length: needed }, (_, i) => (
          <span
            key={i}
            className={`w-6 h-6 rounded-full flex items-center justify-center ${
              i < stamps ? "bg-primary text-white" : "border border-control"
            }`}
          >
            {i < stamps && <Check size={14} weight="bold" />}
          </span>
        ))}
      </div>
      <p className="text-sm text-text break-words" data-testid="punch-card-line">
        {full ? t("full", { reward }) : t("left", { count: needed - stamps, reward })}
      </p>
      {!active && !full && <p className="text-sm text-fg-muted" data-testid="punch-card-stopped">{t("stopped")}</p>}
    </div>
  );
}
