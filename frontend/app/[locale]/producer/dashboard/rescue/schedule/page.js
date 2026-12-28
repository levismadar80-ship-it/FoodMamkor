// @ts-check
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import RescueScheduleForm from "@/components/dashboard/RescueScheduleForm";
import { rescueBagsEnabled } from "@/lib/rescue";
import DashboardPage from "@/components/ui/DashboardPage";

/**
 * Route:    /producer/dashboard/rescue/schedule
 * Purpose:  Set a surprise-bag routine once, for one or several pickup points,
 *           so the bags of each chosen day publish themselves.
 * Does NOT: exist while the pilot is off — notFound(), like the rescue tab.
 * History:  MEH-3703 (creation; placement C, Sapir 24/11) · MEH-4480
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
    <DashboardPage
      template="settings"
      // While a form is open: on a phone it is the whole page, so the page's own
      // header steps aside; on a computer the list stays beside it.
      className="max-lg:[&:has([data-schedule-editing])>header]:hidden lg:has-[[data-schedule-editing]]:max-w-5xl"
      data-testid="rescue-schedule-page"
      back={{ href: "/producer/dashboard/rescue", label: tBack("back") }}
      title={tTool("label")}
      description={t("lead")}
    >
      <RescueScheduleForm />
    </DashboardPage>
  );
}
