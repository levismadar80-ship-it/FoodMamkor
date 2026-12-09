// @ts-check
"use client";

/**
 * Producer "my events" manage list — MEH-1405.
 *
 * Lists the producer's own events (GET /events/mine, includes canceled ones),
 * with edit / cancel-toggle (is_active via PUT) / delete (confirm) actions.
 * Create is reachable from the header CTA.
 */

import { Link, useRouter } from "@/i18n/navigation";
import { useCallback, useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { CalendarPlus, PencilSimple, Copy, Prohibit, ArrowCounterClockwise, Trash } from "@phosphor-icons/react";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { showToast } from "@/lib/toast";
import { formatEventDate } from "@/lib/format-date";
import { detailToMessage } from "@/lib/errors";
// MEH-999: the empty list was a bare <p> — now the shared EmptyState, same as
// the recipes manage list (recipes/page.js:25).
import EmptyState from "@/components/ui/EmptyState";
// MEH-999: shared back link — one owner for target + arrow direction.
import BackLink from "@/components/ui/BackLink";
// MEH-1640: shared status colours across the four tools spokes.
import { STATUS_CLASSES } from "@/lib/dashboard-status-classes";
import useIsraelToday from "@/lib/use-israel-today";
import { SkeletonList } from "@/components/Skeleton";
import RegistrationsList from "@/components/RegistrationsList";
import Pressable from "@/components/ui/Pressable";

// MEH-3753: the not-live note above the events list, per producer status.
const NOT_LIVE_NOTE_KEY = {
  draft: "pending_note",
  pending: "pending_note",
  rejected: "rejected_note",
  inactive: "inactive_note",
};

export default function ManageEventsPage() {
  const t = useTranslations("dashboard.producer.manage_events");
  const today = useIsraelToday(); // MEH-3861: same day in both renders
  const locale = useLocale();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(() => {
    api.get("/events/mine").then((r) => setItems(r.data)).catch(() => setItems([]));
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") {
      router.push("/login");
      return;
    }
    load();
  }, [user, authLoading, router, load]);

  if (authLoading || !user || user.role !== "producer") return null;

  // Cancel/reactivate: optimistic is_active flip, revert on error.
  const toggleActive = async (ev) => {
    const next = !ev.is_active;
    setBusyId(ev.id);
    setItems((list) => list.map((e) => (e.id === ev.id ? { ...e, is_active: next } : e)));
    try {
      await api.put(`/events/${ev.id}`, { is_active: next });
    } catch (err) {
      setItems((list) => list.map((e) => (e.id === ev.id ? { ...e, is_active: ev.is_active } : e)));
      showToast.error(detailToMessage(err.response?.data?.detail) || t("action_error"));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (ev) => {
    if (!window.confirm(t("delete_confirm", { title: ev.title }))) return;
    setBusyId(ev.id);
    try {
      await api.delete(`/events/${ev.id}`);
      setItems((list) => list.filter((e) => e.id !== ev.id));
    } catch (err) {
      showToast.error(detailToMessage(err.response?.data?.detail) || t("action_error"));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-10">
      {/* MEH-999: the list pages had NO back link at all — entered from the
          Tools tab (tools/page.js:72), so back goes to Tools. */}
      <BackLink href="/producer/dashboard/tools" label={t("back_to_tools")} />
      {/* MEH-1655: min-h pins the row at CTA height so the h1 doesn't grow
          when the button unmounts. */}
      <div className="flex items-center justify-between gap-3 mt-1 mb-6 min-h-touch">
        {/* MEH-2460: an organizer's events page carries the organizer
            dashboard heading approved on MEH-2458. */}
        <h1 className="font-headline-lg text-3xl font-bold text-text">
          {user?.producer_kind === "organizer" ? t("organizer_heading") : t("heading")}
        </h1>
        {/* MEH-999: single-CTA pattern (MEH-1097 F14 / MEH-1420) — the header
            CTA hides while the list is empty so the EmptyState's own CTA is the
            only "create" button. MEH-1655: also hidden while loading
            (items === null) — it used to render then jump to the EmptyState
            CTA on an empty result. */}
        {Array.isArray(items) && items.length > 0 && (
          <Link
            href="/producer/dashboard/events/new"
            className="inline-flex items-center gap-1.5 bg-primary text-white px-4 py-2 min-h-touch rounded-full text-sm font-medium hover:bg-primary-dark transition"
          >
            <CalendarPlus size={18} weight="bold" aria-hidden="true" />
            {t("create_cta")}
          </Link>
        )}
      </div>

      {/* MEH-2784: events of an unapproved business are hidden from the public
          (events.py:241), and nothing here said so. */}
      {/* MEH-3753: every status but approved is hidden, each with the note
          that is true for it (a rejected or paused business is not waiting
          for an approval). */}
      {NOT_LIVE_NOTE_KEY[user?.producer_status] && (
        <p data-testid="events-pending-note" role="status" className="text-sm text-warning-800 bg-warning-50 border border-warning-200 rounded-md px-4 py-3 mb-4">
          {t(NOT_LIVE_NOTE_KEY[user.producer_status])}
        </p>
      )}
      {items === null ? (
        <SkeletonList count={4} label={t("loading")} className="py-4" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={CalendarPlus}
          title={t("empty_title")}
          description={t("empty_description")}
          ctaLabel={t("empty_cta")}
          ctaHref="/producer/dashboard/events/new"
        />
      ) : (
        <ul className="space-y-3">
          {items.map((ev) => {
            // MEH-2430: a past event read «פעיל» with a «ביטול» button (staging
            // 27/10: an event from 23/09). Past = before Israel's today, the
            // same calendar the public list filters on (events.py:114).
            const past = ev.event_date < today;
            return (
            <li
              key={ev.id}
              data-testid="manage-event-row"
              className={`bg-surface border rounded-md p-4 ${ev.is_active || past ? "border-border" : "border-warning-300 bg-warning-50/40"}`}
            >
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-semibold text-text truncate">{ev.title}</h2>
                    {past ? (
                      <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS_CLASSES.neutral}`}>
                        {t("badge_past")}
                      </span>
                    ) : (
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full ${ev.is_active ? STATUS_CLASSES.success : STATUS_CLASSES.warning}`}
                      >
                        {ev.is_active ? t("badge_active") : t("badge_inactive")}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-fg-muted mt-1">
                    {formatEventDate(ev.event_date, locale, { day: "numeric", month: "long", year: "numeric" })}
                    {ev.city ? ` · ${ev.city}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Link
                    href={`/producer/dashboard/events/${ev.id}/edit`}
                    aria-label={t("action_edit")}
                    className="inline-flex items-center gap-1 border border-border rounded-sm px-3 py-1.5 min-h-touch text-xs hover:bg-green-50 transition"
                  >
                    <PencilSimple size={16} aria-hidden="true" />
                    {t("action_edit")}
                  </Link>
                  {/* MEH-3438: a repeat starts from this one, date cleared. */}
                  <Link
                    href={`/producer/dashboard/events/new?from=${ev.id}`}
                    aria-label={`${t("action_duplicate")} — ${ev.title}`}
                    data-testid={`duplicate-${ev.id}`}
                    className="inline-flex items-center gap-1 border border-border rounded-sm px-3 py-1.5 min-h-touch text-xs hover:bg-green-50 transition"
                  >
                    <Copy size={16} aria-hidden="true" />
                    {t("action_duplicate")}
                  </Link>
                  {!past && (
                  <Pressable
                    type="button"
                    onClick={() => toggleActive(ev)}
                    disabled={busyId === ev.id}
                    className="inline-flex items-center gap-1 border border-border rounded-sm px-3 py-1.5 min-h-touch text-xs hover:bg-green-50 transition disabled:opacity-50"
                  >
                    {ev.is_active ? (
                      <>
                        <Prohibit size={16} aria-hidden="true" />
                        {t("action_cancel")}
                      </>
                    ) : (
                      <>
                        <ArrowCounterClockwise size={16} aria-hidden="true" />
                        {t("action_activate")}
                      </>
                    )}
                  </Pressable>
                  )}
                  <Pressable
                    type="button"
                    onClick={() => remove(ev)}
                    disabled={busyId === ev.id}
                    aria-label={t("action_delete")}
                    className="inline-flex items-center gap-1 border border-danger-300 text-danger-600 rounded-sm px-3 py-1.5 min-h-touch text-xs hover:bg-danger-50 transition disabled:opacity-50"
                  >
                    <Trash size={16} aria-hidden="true" />
                    {t("action_delete")}
                  </Pressable>
                </div>
              </div>
              {/* MEH-2766: «טופס הרשמה באתר» sign-ups, closed by default. */}
              {(ev.registration_method === "site_form" || (ev.registered_count ?? 0) > 0) && (
                <RegistrationsList kind="events" itemId={ev.id} count={ev.registered_count ?? 0} />
              )}
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
