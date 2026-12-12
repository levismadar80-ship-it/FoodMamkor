// @ts-check
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import RescueTab from "@/components/dashboard/RescueTab";
import { Link } from "@/i18n/navigation";
import { rescueBagsEnabled } from "@/lib/rescue";
import ToolGuideLink from "@/components/join/ToolGuideLink";
import { RESCUE_GUIDE_PATH } from "@/lib/tool-guides";
import PageHeader from "@/components/ui/PageHeader";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * Route:    /producer/dashboard/rescue
 * Purpose:  The business's rescue-bag counter tool (chunk 5).
 * Does NOT: exist while the pilot is off — notFound(), matching the backend,
 *           which 404s every rescue route behind the same switch.
 * History:  MEH-2649 (creation); MEH-2728 («חזרה לכלים», like every other
 *           screen opened from the tools tab — it was the only one without);
 *           MEH-3271 (the title is the h1); MEH-4316 («איך זה עובד»).
 */
export default async function RescueDashboardPage() {
  if (!rescueBagsEnabled()) notFound();
  const t = await getTranslations("rescue.dashboard");
  const tJoin = await getTranslations("join");

  return (
    <div className="max-w-3xl mx-auto px-4 py-10" data-testid="rescue-dashboard-page">
      {/* MEH-4469: the shared dashboard header (was a hand-written h1, MEH-3271). */}
      <PageHeader
        back={{ href: "/producer/dashboard/tools", label: t("back") }}
        title={t("title")}
        description={t("lead")}
      />
      {/* MEH-2733: the printable till card (MEH-2649) was reachable from nowhere. */}
      <Link
        href="/producer/dashboard/rescue/counter-card"
        data-testid="rescue-counter-card-link"
        className="inline-flex items-center min-h-touch mb-3 text-sm font-medium text-primary underline underline-offset-2 focus-ring rounded-sm"
      >
        {t("counter_card_link")}
      </Link>
      {/* MEH-4316: how bags work, in plain words (/join/rescue). */}
      <p className="mb-3">
        <ToolGuideLink href={RESCUE_GUIDE_PATH} label={tJoin("guide_links.rescue_bags")} testId="rescue-guide-link" />
      </p>
      <RescueTab />
    </div>
  );
}
