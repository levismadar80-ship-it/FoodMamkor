// @ts-check
import { useTranslations } from "next-intl";
import { SkeletonDashboardPage } from "@/components/Skeleton";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import InlineMessage from "@/components/ui/InlineMessage";

/**
 * The page before the shop's details are here: loading, or a failed read.
 * @param {{ failed: boolean, onRetry: () => void }} props
 */
export default function ProfileNotReady({ failed, onRetry }) {
  const t = useTranslations("dashboard.producer");
  if (!failed) return <SkeletonDashboardPage label={t("loading_data")} />;
  return (
    <div className="max-w-5xl mx-auto px-4 py-16">
      <Card padding="lg" data-testid="edit-load-error" className="text-center">
        <InlineMessage className="mb-3">{t("section_errors.profile")}</InlineMessage>
        <Button variant="primary" size="sm" onClick={onRetry}>
          {t("section_errors.retry_cta")}
        </Button>
      </Card>
    </div>
  );
}
