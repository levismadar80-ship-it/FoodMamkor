// @ts-check
"use client";

/**
 * Producer event edit page — MEH-1405.
 *
 * Loads the event via GET /events/{id} (owner sees it even when inactive) and
 * renders <EventForm mode="edit">. On save, returns to the manage list.
 */

import { useRouter } from "@/i18n/navigation";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import EventForm from "@/components/EventForm";
// MEH-999: shared back link — one owner for target + arrow direction.
import { SkeletonForm } from "@/components/Skeleton";
import DashboardPage from "@/components/ui/DashboardPage";
import EditLoadError from "@/components/producer/EditLoadError";

const LIST_HREF = "/producer/dashboard/events";

export default function EditEventPage() {
  const t = useTranslations("dashboard.producer.manage_events");
  const router = useRouter();
  const params = useParams();
  const eventId = params?.id;
  const { user, loading: authLoading } = useAuth();
  const [event, setEvent] = useState(null);
  const [error, setError] = useState(/** @type {any} */ (null));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") {
      router.push("/login");
      return;
    }
    api
      .get(`/events/${eventId}`)
      .then((r) => setEvent(r.data))
      .catch(setError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, authLoading, eventId, attempt]);

  const retry = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };

  if (authLoading || !user) return null;

  return (
    <DashboardPage template="form" back={{ href: LIST_HREF, label: t("back") }} title={t("edit_heading")}>
      {/* MEH-999: entered from the events list, so back goes there. */}
      {error ? (
        <EditLoadError error={error} missingText={t("not_found")} onRetry={retry} />
      ) : event ? (
        <EventForm
          mode="edit"
          initial={event}
          onSuccess={() => router.push(LIST_HREF)}
          cancelHref={LIST_HREF}
        />
      ) : (
        <SkeletonForm fields={5} label={t("loading")} className="py-4" />
      )}
    </DashboardPage>
  );
}
