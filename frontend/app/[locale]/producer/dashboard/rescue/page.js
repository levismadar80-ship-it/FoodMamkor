// @ts-check
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import RescueTab from "@/components/dashboard/RescueTab";
import { rescueBagsEnabled } from "@/lib/rescue";
import ToolGuideLink from "@/components/join/ToolGuideLink";
import { RESCUE_GUIDE_PATH } from "@/lib/tool-guides";
import DashboardPage from "@/components/ui/DashboardPage";

/**
 * Route:    /producer/dashboard/rescue
 * Purpose:  The business's rescue-bag counter tool (chunk 5).
 * Does NOT: exist while the pilot is off — notFound(), matching the backend,
 *           which 404s every rescue route behind the same switch.
 * History:  MEH-2649 (creation); MEH-2728 («חזרה לכלים», like every other
 *           screen opened from the tools tab — it was the only one without);
 *           MEH-3271 (the title is the h1); MEH-4316 («איך זה עובד»);
 *           MEH-4480 (the links and the lead moved into RescueTab: today first); MEH-4821 (the
 *           guide is under the title again, as on every tool's screen).
 */
/** @param {{ params: Promise<{ locale: string }> }} props */
export default async function RescueDashboardPage({ params }) {
  if (!rescueBagsEnabled()) notFound();
  // Without it next-intl reads the locale from the request, which blocks the page (MEH-4085).
  setRequestLocale((await params).locale);
  const t = await getTranslations("rescue.dashboard");
  const tFeature = await getTranslations("business_features.items.rescue_schedule");

  return (
    <DashboardPage
      template="overview"
      data-testid="rescue-dashboard-page"
      back={{ href: "/producer/dashboard/tools", label: t("back") }}
      title={t("title")}
      links={<ToolGuideLink href={RESCUE_GUIDE_PATH} testId="rescue-guide-link" />}
    >
      {/* The till card (MEH-2733) is a row of its settings. */}
      <RescueTab scheduleLabel={tFeature("label")} />
    </DashboardPage>
  );
}
