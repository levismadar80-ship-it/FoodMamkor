// @ts-check
"use client";

/**
 * Module:   InsightCardFrame
 * Purpose:  Shared heading, period label and card shell for owner insights.
 * Does NOT: fetch or interpret insight data.
 */

import InfoTooltip from "@/components/InfoTooltip";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";

/**
 * @param {{ testId: string, icon: import("react").ReactNode, title: string, tooltip: string, windowLabel: string, children: import("react").ReactNode }} props
 */
export default function InsightCardFrame({ testId, icon, title, tooltip, windowLabel, children }) {
  return (
    <Card as="section" padding="lg" data-testid={testId}>
      <Heading level={2} size={3} className="flex items-center gap-1.5 font-bold mb-1">
        {icon}
        {title}
        <InfoTooltip content={tooltip} />
      </Heading>
      <p className="text-xs text-fg-muted mb-4" data-testid={`${testId}-window`}>
        {windowLabel}
      </p>
      {children}
    </Card>
  );
}
