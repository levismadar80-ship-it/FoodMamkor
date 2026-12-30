// @ts-check
/**
 * Module:       producer/dashboard/edit/ProfileNotReady
 * Purpose:      What the edit page shows before the shop's details are here:
 *               the grey shapes while loading, or the title, what failed and «נסו שוב».
 * Does NOT:     read anything. The page owns the request and passes `onRetry`.
 * Related:      ./page.js
 * History:      MEH-4406 (30/12/2026).
 */

import { useTranslations } from "next-intl";
import { SkeletonDashboardPage } from "@/components/Skeleton";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import InlineMessage from "@/components/ui/InlineMessage";
import PageTitle from "@/components/ui/PageTitle";

/**
 * @param {{ failed: boolean, onRetry: () => void }} props
 */
export default function ProfileNotReady({ failed, onRetry }) {
  const t = useTranslations("dashboard.producer");
  const tAcc = useTranslations("dashboard.producer.edit_accordion");
  if (!failed) return <SkeletonDashboardPage label={t("loading_data")} />;
  return (
    <div className="max-w-5xl mx-auto px-4 py-12 space-y-6">
      <PageTitle kind="tool">{tAcc("hub_title")}</PageTitle>
      <Card padding="lg" data-testid="edit-load-error" className="text-center">
        <InlineMessage className="mb-3">{t("section_errors.profile")}</InlineMessage>
        <Button variant="primary" size="sm" onClick={onRetry}>
          {t("section_errors.retry_cta")}
        </Button>
      </Card>
    </div>
  );
}
