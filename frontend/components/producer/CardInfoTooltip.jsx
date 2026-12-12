// @ts-check
"use client";

/**
 * Module:   CardInfoTooltip
 * Purpose:  The «i» explainer beside an insights card title: an info icon
 *           with a screen-reader label, through the ui/Tooltip primitive.
 *           One copy for the insights cards (clone-ratchet), instead of the
 *           older InfoTooltip (HandWrittenRatchet: no new importers).
 * Related:  components/ui/Tooltip.jsx · TrafficSourcesCard, AiAppearancesCard,
 *           SearchTermsCard.
 * History:  MEH-4609 (creation).
 */

import { useTranslations } from "next-intl";
import { Info } from "@phosphor-icons/react";
import Tooltip from "@/components/ui/Tooltip";

/** @param {{ content: string }} props */
export default function CardInfoTooltip({ content }) {
  const t = useTranslations("common.info_tooltip");
  return (
    <Tooltip content={content}>
      <span className="inline-flex text-fg-muted">
        <Info size={16} aria-hidden="true" />
        <span className="sr-only">{t("trigger_aria")}</span>
      </span>
    </Tooltip>
  );
}
