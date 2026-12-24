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
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import Seed from "@/components/brand/Seed";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { useAuth } from "@/lib/auth-context";
import ExperienceForm from "@/components/ExperienceForm";
// MEH-999: shared back link — one owner for target + arrow direction.
import { SkeletonForm } from "@/components/Skeleton";
import DashboardPage from "@/components/ui/DashboardPage";
import EditLoadError from "@/components/producer/EditLoadError";

const LIST_HREF = "/producer/dashboard/experiences";

export default function EditExperiencePage() {
  const t = useTranslations("dashboard.producer.manage_experiences");
  const tNew = useTranslations("experiences.new");
  const router = useRouter();
  const params = useParams();
  const experienceId = params?.id;
  const { user, loading: authLoading } = useAuth();
  const [experience, setExperience] = useState(null);
  const [error, setError] = useState(/** @type {any} */ (null));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") {
      router.push("/login");
      return;
    }
    api
      .get(`/experiences/${experienceId}`)
      .then((r) => setExperience(r.data))
      .catch(setError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, authLoading, experienceId, attempt]);

  const retry = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };

  if (authLoading || !user) return null;

  const handleSuccess = (data) => {
    // MEH-4150: an edit the AI approved stays published.
    const toast = data?.status === "approved" ? tNew("toast_published") : tNew("toast_submitted");
    showToast.success(toast, { icon: <Seed size={12} /> });
    router.push(LIST_HREF);
  };

  return (
    <DashboardPage template="form" back={{ href: LIST_HREF, label: t("back") }} title={t("edit_heading")}>
      {/* MEH-999: entered from the experiences list, so back goes there. */}
      {error ? (
        <EditLoadError error={error} missingText={t("not_found")} onRetry={retry} />
      ) : experience ? (
        <ExperienceForm mode="edit" initial={experience} onSuccess={handleSuccess} cancelHref={LIST_HREF} />
      ) : (
        <SkeletonForm fields={5} label={t("loading")} className="py-4" />
      )}
    </DashboardPage>
  );
}
