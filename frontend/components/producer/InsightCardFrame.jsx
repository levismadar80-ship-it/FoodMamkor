// @ts-check
"use client";

/**
 * Module:   InsightCardFrame
 * Purpose:  Shared heading, period label and card shell for owner insights.
 * Does NOT: fetch or interpret insight data.
 */

import { useTranslations } from "next-intl";
import Tooltip from "@/components/ui/Tooltip";
import { HELP_MARK } from "@/components/ui/help-mark";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";

/**
 * @param {{ testId: string, icon: import("react").ReactNode, title: string, tooltip: string, windowLabel: string, children: import("react").ReactNode }} props
 */
export default function InsightCardFrame({ testId, icon, title, tooltip, windowLabel, children }) {
  const tInfo = useTranslations("common.info_tooltip");

  return (
    <Card as="section" padding="lg" data-testid={testId}>
      <Heading level={2} size={3} className="flex items-center gap-1.5 font-bold mb-1">
        {icon}
        {title}
        <Tooltip content={tooltip}>
          <span className={`tap-area ${HELP_MARK}`}>
            <span aria-hidden="true">i</span>
            <span className="sr-only">{tInfo("trigger_aria")}</span>
          </span>
        </Tooltip>
      </Heading>
      <p className="text-xs text-fg-muted mb-4" data-testid={`${testId}-window`}>
        {windowLabel}
      </p>
      {children}
    </Card>
  );
}
