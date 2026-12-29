// @ts-check
"use client";

/**
 * Producer event edit page — MEH-1405.
 *
 * Loads the event via GET /events/{id} (owner sees it even when inactive) and
 * renders <EventForm mode="edit">. On save, says so and returns to the manage list.
 */

import { useRouter } from "@/i18n/navigation";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { showToast } from "@/lib/toast";
import { useOwnerItem } from "@/lib/use-owner-item";
import OwnerItemState from "@/components/dashboard/OwnerItemState";
import EventForm from "@/components/EventForm";
import DashboardPage from "@/components/ui/DashboardPage";

const LIST_HREF = "/producer/dashboard/events";

export default function EditEventPage() {
  const t = useTranslations("dashboard.producer.manage_events");
  const router = useRouter();
  const params = useParams();
  const eventId = params?.id;
  const { allowed, item: event, problem, retry } = useOwnerItem(`/events/${eventId}`);

  if (!allowed) return null;

  return (
    <DashboardPage template="form" back={{ href: LIST_HREF, label: t("back") }} title={t("edit_heading")}>
      {/* MEH-999: entered from the events list, so back goes there. */}
      {event ? (
        <EventForm
          mode="edit"
          initial={event}
          onSuccess={() => {
            showToast.success(t("toast_updated"));
            router.push(LIST_HREF);
          }}
          cancelHref={LIST_HREF}
        />
      ) : (
        <OwnerItemState problem={problem} onRetry={retry} missingText={t("not_found")} loadingText={t("loading")} />
      )}
    </DashboardPage>
  );
}
