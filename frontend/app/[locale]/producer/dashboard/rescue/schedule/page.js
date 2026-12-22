// @ts-check
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import RescueScheduleForm from "@/components/dashboard/RescueScheduleForm";
import { rescueBagsEnabled } from "@/lib/rescue";
import PageHeader from "@/components/ui/PageHeader";

/**
 * Route:    /producer/dashboard/rescue/schedule
 * Purpose:  Set a surprise-bag routine once per pickup point, so the bags of
 *           each chosen day publish themselves.
 * Does NOT: exist while the pilot is off — notFound(), like the rescue tab.
 * History:  MEH-3703 (creation; placement C, Sapir 24/11)
 */
/** @param {{ params: Promise<{ locale: string }> }} props */
export default async function RescueSchedulePage({ params }) {
  if (!rescueBagsEnabled()) notFound();
  // Without it next-intl reads the locale from the request, which blocks the page (MEH-4085).
  setRequestLocale((await params).locale);
  const t = await getTranslations("rescue.schedule");
  // One string, one key: the title is the tool's name, the way back the till card's.
  const tTool = await getTranslations("business_features.items.rescue_schedule");
  const tBack = await getTranslations("rescue.counter_card");

  return (
    <div className="max-w-3xl mx-auto px-4 py-10" data-testid="rescue-schedule-page">
      <PageHeader
        back={{ href: "/producer/dashboard/rescue", label: tBack("back") }}
        title={tTool("label")}
        description={t("lead")}
      />
      <RescueScheduleForm />
    </div>
  );
}
