// @ts-check
"use client";

import { buttonLook } from "@/components/ui/button-look";
import { surfaceLook } from "@/components/ui/surface-look";
import MarkedText from "@/components/ui/MarkedText";
import { Link, useRouter } from "@/i18n/navigation";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import EventForm from "@/components/EventForm";
import useDuplicateSource from "@/lib/use-duplicate-source";
import { SkeletonForm } from "@/components/Skeleton";
import PageTitle from "@/components/ui/PageTitle";
import DashboardPage from "@/components/ui/DashboardPage";
import NotLiveNote from "@/components/dashboard/NotLiveNote";
import Notice from "@/components/ui/Notice";

export default function NewEventPage() {
  const router = useRouter();
  const t = useTranslations("sweep_tail.event_new");
  const tOwner = useTranslations("dashboard.producer");
  const { user, loading: authLoading } = useAuth();
  // MEH-3438: «שכפול» lands here with ?from=<id>; the form opens pre-filled.
  const tDup = useTranslations("dashboard.producer.manage_events");
  const dup = useDuplicateSource("events");
  // MEH-1161: a pending producer's event is hidden from the public until the
  // business is approved — the public detail would 404 for anyone else, so
  // instead of redirecting there, show an in-page success state with the
  // "visible after approval" hint. null = status unknown → see handleSuccess.
  const [producerStatus, setProducerStatus] = useState(null);
  const [createdPending, setCreatedPending] = useState(false);
  // MEH-3213: EventForm re-enables its button as soon as onSuccess returns,
  // while handleSuccess may still be asking for the status — one landing only.
  const landedRef = useRef(false);

  useEffect(() => {
    if (!user || user.role !== "producer") return;
    api
      .get("/producers/me")
      .then((r) => setProducerStatus(r.data?.status || null))
      .catch(() => setProducerStatus(null));
  }, [user]);

  if (!authLoading && (!user || user.role !== "producer")) {
    if (typeof window !== "undefined") router.push("/login");
    return null;
  }

  // MEH-1405: form body extracted to <EventForm>. The create page keeps the
  // pending-approval decision (it depends on the page-level producerStatus).
  // MEH-3213: the public /events/<id> page is fetched anonymously and 404s for
  // a business that is not live. So an unknown status (the load-time fetch
  // failed or has not landed) is asked again here, and if it is STILL unknown
  // the owner goes to their own events list, never to the public page.
  const handleSuccess = async (data) => {
    if (landedRef.current) return;
    landedRef.current = true;
    let status = producerStatus;
    if (!status) {
      status = await api
        .get("/producers/me")
        .then((r) => r.data?.status || null)
        .catch(() => /* no status known: after the save she lands on her events list */ null);
    }
    if (status === "approved") {
      router.push(`/events/${data.id}`);
    } else if (status) {
      setCreatedPending(true);
    } else {
      router.push("/producer/dashboard/events");
    }
  };

  if (createdPending) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-10">
        <div
          className={`${surfaceLook("green", "row", "strong")} p-6 text-center`}
          role="status"
        >
          <PageTitle kind="tool" className="mb-2">
            {t("pending_success_title")}
          </PageTitle>
          <p className="text-fg-muted mb-6">{t("pending_success_hint")}</p>
          <Link
            href="/producer/dashboard"
            className={buttonLook("primary", "lg")}
          >
            <MarkedText mark="back">{tOwner("back_to_dashboard")}</MarkedText>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <DashboardPage
      template="form"
      back={{ href: "/producer/dashboard/events", label: tDup("back") }}
      title={t("heading")}
      description={t.rich("intro", {
        link: (chunks) => (
          <Link href="/producer/dashboard/experiences/new" className="text-primary text-link">
            {chunks}
          </Link>
        ),
      })}
    >
      {/* Said before she fills the form, not only after she sends it. */}
      <NotLiveNote t={tDup} testId="new-event-pending-note" />
      {/* MEH-4469: the shared dashboard header (was a › breadcrumb + a 36px h1). */}

      {dup.source && (
        <Notice as="p" className="mb-6" role="status" data-testid="duplicate-note">
          {tDup("copied_from", { title: dup.source.title })}
        </Notice>
      )}
      {dup.loading ? (
        <SkeletonForm />
      ) : (
        <EventForm mode="create" initial={dup.source} onSuccess={handleSuccess} cancelHref="/producer/dashboard/events" emailUnverified={user?.email_verified === false} />
      )}
    </DashboardPage>
  );
}
