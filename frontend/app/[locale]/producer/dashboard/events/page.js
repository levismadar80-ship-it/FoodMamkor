// @ts-check
"use client";

/**
 * Producer "my events" manage list — MEH-1405.
 *
 * Lists the producer's own events (GET /events/mine, includes canceled ones),
 * with edit / cancel-toggle (is_active via PUT) / delete (confirm) actions.
 * Create is reachable from the header CTA.
 */

import { Link } from "@/i18n/navigation";
import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import CityName from "@/components/i18n/CityName";
import { CalendarPlus } from "@phosphor-icons/react";
import api from "@/lib/api";
import { useOwnerList } from "@/lib/use-owner-list";
import { showToast } from "@/lib/toast";
import { formatEventDate } from "@/lib/format-date";
import { detailToMessage } from "@/lib/errors";
// MEH-999: the empty list was a bare <p> — now the shared EmptyState, same as
// the recipes manage list (recipes/page.js:25).
import EmptyState from "@/components/ui/EmptyState";
import Heading from "@/components/ui/Heading";
import ListLoadError from "@/components/ui/ListLoadError";
// MEH-999: shared back link — one owner for target + arrow direction.
import DashboardPage from "@/components/ui/DashboardPage";
import StatePill from "@/components/ui/StatePill";
// MEH-1640: shared status colours across the four tools spokes.
import useIsraelToday from "@/lib/use-israel-today";
import { SkeletonList } from "@/components/Skeleton";
import RegistrationsList from "@/components/RegistrationsList";
import ItemPreviewLink from "@/components/dashboard/ItemPreviewLink";
import ToolGuideLink from "@/components/join/ToolGuideLink";
import { guidePath } from "@/lib/owner-guides";
import ManageRowActions from "@/components/dashboard/ManageRowActions";
import SignupCountField from "@/components/dashboard/SignupCountField";
import { ENDED_ROW, OwnerSplitList } from "@/components/dashboard/EndedSection";
import { deleteMayMail, eventPast, splitOwnerEvents } from "@/lib/owner-lists";
import useRevealRow from "@/lib/reveal-row";
import { useAskFirst } from "@/components/ui/use-ask-first";
import { useUndoRows } from "@/lib/use-undo-rows";
import { buttonLook } from "@/components/ui/button-look";
import Notice from "@/components/ui/Notice";

// MEH-3753: the not-live note above the events list, per producer status.
const NOT_LIVE_NOTE_KEY = {
  draft: "pending_note",
  pending: "pending_note",
  rejected: "rejected_note",
  inactive: "inactive_note",
};

/**
 * MEH-4800: the row shows «נרשמו מחוץ לאתר» only where the number changes what
 * the site sells: a running event with the on-site form and a set number of
 * places (events.py _outside_in_new_cap reads the same condition).
 * @param {any} ev @param {string} today
 */
function countsOutsideSignups(ev, today) {
  return ev.is_active && !eventPast(ev, today) && ev.registration_method === "site_form" && ev.max_participants != null;
}

export default function ManageEventsPage() {
  const t = useTranslations("dashboard.producer.manage_events");
  const tAsk = useTranslations("ask_first");
  const tGuides = useTranslations("dashboard.producer.guides");
  const tPosts = useTranslations("producer.posts"); // one text for a delete that failed
  const { ask, question } = useAskFirst();
  const tList = useTranslations("registration.list");
  const today = useIsraelToday(); // MEH-3861: same day in both renders
  const locale = useLocale();
  const { user, allowed, items: all, setItems, loadFailed, retry } = useOwnerList("/events/mine");
  const undoable = useUndoRows(all);
  const items = undoable.shown;
  const [busyId, setBusyId] = useState(null);
  const reveal = useRevealRow();

  if (!allowed) return null;

  // Cancel/reactivate: optimistic is_active flip, revert on error.
  const toggleActive = async (ev) => {
    const next = !ev.is_active;
    setBusyId(ev.id);
    setItems((list) => list.map((e) => (e.id === ev.id ? { ...e, is_active: next } : e)));
    reveal(ev.id); // it moves between the running rows and the closed section
    try {
      await api.put(`/events/${ev.id}`, { is_active: next });
    } catch (err) {
      setItems((list) => list.map((e) => (e.id === ev.id ? { ...e, is_active: ev.is_active } : e)));
      reveal(ev.id);
      showToast.error(detailToMessage(err.response?.data?.detail) || t("action_error"));
    } finally {
      setBusyId(null);
    }
  };

  // MEH-4800: a bare {participants_count} PUT, so the save touches nothing else.
  const saveOutsideCount = async (ev, n) => {
    try {
      const { data } = await api.put(`/events/${ev.id}`, { participants_count: n });
      setItems((list) => list.map((e) => (e.id === ev.id ? { ...e, ...data } : e)));
      return data.participants_count ?? n;
    } catch (err) {
      showToast.error(detailToMessage(err.response?.data?.detail) || t("action_error"));
      throw err;
    }
  };

  const remove = async (ev) => {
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

  // Switching off cancels every sign-up and mails them; switching on harms no one.
  const askToToggle = (ev) => {
    if (!ev.is_active) { toggleActive(ev); return; }
    ask({ title: tAsk("event.cancel_title", { title: ev.title }), body: tAsk("event.cancel_body"), confirm: tAsk("event.cancel_confirm"), run: () => toggleActive(ev) });
  };

  // People may have signed up: deleting mails them, so it asks. Otherwise
  // «ביטול המחיקה» in the toast is enough.
  const askOrRemove = (ev) => {
    if (deleteMayMail(ev, eventPast(ev, today))) {
      ask({ title: tAsk("event.title", { title: ev.title }), body: tAsk("event.body"), confirm: tAsk("event.confirm"), run: () => remove(ev) });
      return;
    }
    undoable.remove({
      id: ev.id,
      url: `/events/${ev.id}`,
      message: t("toast_deleted"),
      failed: tPosts("delete_error"),
      after: () => setItems((list) => list.filter((other) => other.id !== ev.id)),
    });
  };

  const split = splitOwnerEvents(items ?? [], today);

  /** @param {any} ev @param {boolean} ended a plain row inside the closed section */
  const renderRow = (ev, ended) => {
    // MEH-2430: a past event read «פעיל» with a «ביטול» button (staging
    // 27/10: an event from 23/09). Past = before Israel's today, the
    // same calendar the public list filters on (events.py:114).
    const past = eventPast(ev, today);
    return (
    <li
      key={ev.id}
      data-owner-row={ev.id}
      tabIndex={-1}
      data-testid="manage-event-row"
      className={ended ? ENDED_ROW : "bg-surface border border-border rounded-md p-4 focus-ring scroll-mt-40"}
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Heading level={2} size={4} className="line-clamp-2 break-words">{ev.title}</Heading>
            {past ? (
              <StatePill tone="neutral">{t("badge_past")}</StatePill>
            ) : (
              <StatePill tone={ev.is_active ? "success" : "neutral"}>
                {ev.is_active ? t("badge_active") : t("badge_inactive")}
              </StatePill>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-4">
            <p className="text-xs text-fg-muted">
              {formatEventDate(ev.event_date, locale, { day: "numeric", month: "long", year: "numeric" })}
              {ev.city ? <> · <CityName city={ev.city} /></> : ""}
            </p>
            {!past && ev.is_active && <ItemPreviewLink kind="events" id={ev.id} title={ev.title} />}
          </div>
        </div>
        <ManageRowActions
          t={t}
          title={ev.title}
          editHref={`/producer/dashboard/events/${ev.id}/edit`}
          duplicateHref={`/producer/dashboard/events/new?from=${ev.id}`}
          duplicateTestId={`duplicate-${ev.id}`}
          toggle={!past ? { active: ev.is_active, onSelect: () => askToToggle(ev) } : null}
          onDelete={() => askOrRemove(ev)}
          busy={busyId === ev.id}
        />
      </div>
      {countsOutsideSignups(ev, today) && (
        <SignupCountField
          id={`signed-up-${ev.id}`}
          label={tList("offline_label")}
          value={ev.participants_count ?? 0}
          max={Math.max(0, ev.max_participants - (ev.registered_count ?? 0))}
          cap={ev.max_participants}
          onSave={(n) => saveOutsideCount(ev, n)}
          className="mt-3 pt-3 border-t border-border flex-wrap"
          labelClassName="font-medium"
          data-testid="event-signup-count"
        />
      )}
      {/* MEH-2766: «טופס הרשמה באתר» sign-ups, closed by default. */}
      {(ev.registration_method === "site_form" || (ev.registered_count ?? 0) > 0) && (
        <RegistrationsList kind="events" itemId={ev.id} count={ev.registered_count ?? 0} waiting={ev.waiting_count} rowCount={ev.signup_rows} />
      )}
    </li>
    );
  };

  return (
    <DashboardPage
      template="list"
      back={{ href: "/producer/dashboard/tools", label: t("back_to_tools") }}
      title={user?.producer_kind === "organizer" ? t("organizer_heading") : t("heading")}
      action={
        /* MEH-999 / MEH-1655: the create button hides while the list is
           empty (the EmptyState carries it) or loading; PageHeader keeps the
           row's height so the h1 does not move. */
        Array.isArray(items) && items.length > 0 ? (
          <Link
            href="/producer/dashboard/events/new"
            className={buttonLook("primary", "sm")}
          >
            <CalendarPlus size={18} weight="bold" aria-hidden="true" />
            {t("create_cta")}
          </Link>
        ) : null
      }
    >
      {/* MEH-999: the list pages had NO back link at all — entered from the
          Tools tab (tools/page.js:72), so back goes to Tools. */}

      {/* MEH-2784: events of an unapproved business are hidden from the public
          (events.py:241), and nothing here said so. */}
      {/* MEH-3753: every status but approved is hidden, each with the note
          that is true for it (a rejected or paused business is not waiting
          for an approval). */}
      {NOT_LIVE_NOTE_KEY[user?.producer_status] && (
        <Notice as="p" tone="warning" data-testid="events-pending-note" role="status" className="mb-4">
          {t.rich(NOT_LIVE_NOTE_KEY[user.producer_status], {
            contact: (/** @type {import("react").ReactNode} */ chunks) => <Link href="/contact?topic=business" className="font-semibold">{chunks}</Link>,
          })}
        </Notice>
      )}
      <ToolGuideLink href={guidePath("events-workshops")} label={tGuides("rows.events_workshops")} testId="events-guide-link" className="mb-3" />
      {loadFailed ? (
        <ListLoadError message={tList("load_error")} onRetry={retry} testId="manage-events-error" />
      ) : items === null ? (
        <SkeletonList count={4} label={t("loading")} className="py-4" />
      ) : items.length === 0 ? (
        <EmptyState headingLevel={2}
          icon={CalendarPlus}
          title={t("empty_title")}
          description={t("empty_description")}
          ctaLabel={t("empty_cta")}
          ctaHref="/producer/dashboard/events/new"
        />
      ) : (
        <OwnerSplitList split={split} renderRow={renderRow} noneActive={t("none_active")} />
      )}
      {question}
    </DashboardPage>
  );
}
