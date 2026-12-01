// @ts-check
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import RescueScheduleForm from "@/components/dashboard/RescueScheduleForm";
import BackLink from "@/components/ui/BackLink";
import Heading from "@/components/ui/Heading";
import { rescueBagsEnabled } from "@/lib/rescue";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * Route:    /producer/dashboard/rescue/schedule
 * Purpose:  Set a surprise-bag routine once per pickup point, so the bags of
 *           each chosen day publish themselves.
 * Does NOT: exist while the pilot is off — notFound(), like the rescue tab.
 * History:  MEH-3703 (creation; placement C, Sapir 24/11)
 */
export default async function RescueSchedulePage() {
  if (!rescueBagsEnabled()) notFound();
  const t = await getTranslations("rescue.schedule");
  // One string, one key: the title is the tool's name, the way back the till card's.
  const tTool = await getTranslations("business_features.items.rescue_schedule");
  const tBack = await getTranslations("rescue.counter_card");

  return (
    <div className="max-w-3xl mx-auto px-4 py-10" data-testid="rescue-schedule-page">
      <BackLink href="/producer/dashboard/rescue" label={tBack("back")} />
      <Heading level={1} className="mt-1 mb-1">{tTool("label")}</Heading>
      <p className="font-body-sm text-sm text-fg-muted mb-4">{t("lead")}</p>
      <RescueScheduleForm />
    </div>
  );
}
