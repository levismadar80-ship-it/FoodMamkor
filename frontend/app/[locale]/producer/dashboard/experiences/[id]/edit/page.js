// @ts-check
"use client";

/**
 * Producer experience edit page — MEH-1405.
 *
 * Loads the experience via GET /experiences/{id} (owner/admin see it even when
 * pending; the owner also gets the private address) and renders
 * <ExperienceForm mode="edit">. On save, returns to the manage list.
 */

import { useRouter } from "@/i18n/navigation";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import Seed from "@/components/brand/Seed";
import { useOwnerItem } from "@/lib/use-owner-item";
import OwnerItemState from "@/components/dashboard/OwnerItemState";
import { showToast } from "@/lib/toast";
import ExperienceForm from "@/components/ExperienceForm";
import { publishedToastKey } from "@/lib/experience-toast";
import DashboardPage from "@/components/ui/DashboardPage";

const LIST_HREF = "/producer/dashboard/experiences";

export default function EditExperiencePage() {
  const t = useTranslations("dashboard.producer.manage_experiences");
  const tNew = useTranslations("experiences.new");
  const router = useRouter();
  const params = useParams();
  const experienceId = params?.id;
  const { allowed, item: experience, problem, retry } = useOwnerItem(`/experiences/${experienceId}`);

  if (!allowed) return null;

  const handleSuccess = (data) => {
    // MEH-4150: an edit the AI approved stays published.
    const toast = data?.status === "approved" ? tNew(publishedToastKey(data)) : tNew("toast_submitted");
    showToast.success(toast, { icon: <Seed size={12} /> });
    router.push(LIST_HREF);
  };

  return (
    <DashboardPage template="form" back={{ href: LIST_HREF, label: t("back") }} title={t("edit_heading")}>
      {/* MEH-999: entered from the experiences list, so back goes there. */}
      {experience ? (
        <ExperienceForm mode="edit" initial={experience} onSuccess={handleSuccess} cancelHref={LIST_HREF} />
      ) : (
        <OwnerItemState problem={problem} onRetry={retry} missingText={t("not_found")} loadingText={t("loading")} />
      )}
    </DashboardPage>
  );
}
