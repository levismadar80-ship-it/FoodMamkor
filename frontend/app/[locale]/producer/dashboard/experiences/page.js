// @ts-check
"use client";

/**
 * Producer "my experiences" manage list — MEH-1405 / MEH-1419.
 *
 * Lists the producer's own experiences (GET /experiences/mine — all statuses,
 * includes cancelled), with edit / cancel-toggle (is_active via PUT) / delete
 * (confirm) actions. The cancel/reactivate toggle mirrors the events manage
 * list (dashboard/events/page.js) and is offered only on APPROVED experiences —
 * is_active only has a public effect there (a cancelled experience drops from
 * the public feed but stays here to reactivate). A pure toggle does not
 * re-trigger moderation (experiences.py update guard).
 */

import { Link } from "@/i18n/navigation";
import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import CityName from "@/components/i18n/CityName";
import { Plus, Ticket } from "@phosphor-icons/react";
import api from "@/lib/api";
import { useOwnerList } from "@/lib/use-owner-list";
import { showToast } from "@/lib/toast";
import { formatEventDate } from "@/lib/format-date";
import useIsraelToday from "@/lib/use-israel-today";
import { detailToMessage } from "@/lib/errors";
// MEH-999: the empty list was a bare <p> — now the shared EmptyState, same as
// the recipes manage list (recipes/page.js:25).
import EmptyState from "@/components/ui/EmptyState";
import Heading from "@/components/ui/Heading";
import ListLoadError from "@/components/ui/ListLoadError";
// MEH-999: shared back link — one owner for target + arrow direction.
import DashboardPage from "@/components/ui/DashboardPage";
// MEH-1640: shared status colours across the four tools spokes.
import { SkeletonList } from "@/components/Skeleton";
import RegistrationsList from "@/components/RegistrationsList";
import StatePill from "@/components/ui/StatePill";
import TeamNote from "@/components/dashboard/TeamNote";
import SignupCountField from "@/components/dashboard/SignupCountField";
import WorkshopDateCounts, { COUNT_MAX, countMatters, countsPerDate } from "@/components/dashboard/WorkshopDateCounts";
import ItemPreviewLink from "@/components/dashboard/ItemPreviewLink";
import ToolGuideLink from "@/components/join/ToolGuideLink";
import { guidePath } from "@/lib/owner-guides";
import ManageRowActions from "@/components/dashboard/ManageRowActions";
import { ENDED_ROW, OwnerSplitList } from "@/components/dashboard/EndedSection";
import { deleteMayMail, courseStarted, experienceDay, experiencePast, splitOwnerExperiences } from "@/lib/owner-lists";
import useRevealRow from "@/lib/reveal-row";
import { useAskFirst } from "@/components/ui/use-ask-first";
import { useUndoRows } from "@/lib/use-undo-rows";
import { buttonLook } from "@/components/ui/button-look";

const STATUS_TONE = {
  approved: "success",
  pending: "warning",
  changes_requested: "warning",
  rejected: "error",
};
// Experience.status enum (models.py) — labels have he/en twins under
// manage_experiences.status_*. Any unknown value falls back to the raw string.
const KNOWN_STATUSES = ["pending", "approved", "rejected", "changes_requested"];

// Sign-up happens on WhatsApp, so the host types how many signed up. Saved on
// blur / Enter as a bare {participants_count} PUT, which the backend keeps out
// of moderation (experiences.py _NON_CONTENT_FIELDS). The page then shows
// «נשארו N מקומות» at 3 or fewer and «הסדנה מלאה» + a waitlist at 0.
// MEH-2766: with «טופס הרשמה באתר» the site counts its own sign-ups, so this
// field becomes the OTHER ones only («נרשמו מחוץ לאתר») and its ceiling is
// what the site sign-ups leave.
// MEH-4451: the rule behind the field («כשנשארים 3 מקומות או פחות, באתר כתוב
// כמה נשארו») is the same for every row, so it is rendered ONCE above the list
// (SIGNUP_HINT_ID) and every field points at it with aria-describedby.
// MEH-4799: a workshop with dates has places per date, so it has a number per
// date (WorkshopDateCounts) and never this one: nothing would count it. With
// dates and sign-up off the site, nothing reads a number at all: no field.
const SIGNUP_HINT_ID = "experience-signup-hint";

const takesSignups = (ex, today) => ex.status === "approved" && ex.is_active && !experiencePast(ex, today);

// MEH-4467: people who signed up keep their place while an edit is in review,
// so the business can still call the workshop off and have them told, and
// switch it back on.
const canCallOff = (ex) =>
  ex.status === "approved" || (ex.status !== "rejected" && (!ex.is_active || (ex.registered_count ?? 0) > 0));

/** An experience row shows the one sign-up count field. */
function showsSignupField(ex, today) {
  return takesSignups(ex, today) && countMatters(ex) && !(ex.sessions ?? []).length;
}

export default function ManageExperiencesPage() {
  const t = useTranslations("dashboard.producer.manage_experiences");
  const tAsk = useTranslations("ask_first");
  const tGuides = useTranslations("dashboard.producer.guides");
  const tPosts = useTranslations("producer.posts"); // one text for a delete that failed
  const { ask, question } = useAskFirst();
  const tReg = useTranslations("registration.list");
  const tWhen = useTranslations("experiences.new"); // MEH-4020
  const reveal = useRevealRow();
  const today = useIsraelToday(); // MEH-3861: same day in both renders
  const locale = useLocale();
  const { allowed, items: all, setItems, loadFailed, retry } = useOwnerList("/experiences/mine");
  const undoable = useUndoRows(all);
  const items = undoable.shown;
  const [busyId, setBusyId] = useState(null);

  if (!allowed) return null;

  // MEH-1419: cancel/reactivate — optimistic is_active flip, revert on error.
  // Mirrors dashboard/events/page.js toggleActive. A pure is_active PUT does
  // not re-run moderation server-side, so an approved experience stays approved.
  const toggleActive = async (ex) => {
    const next = !ex.is_active;
    setBusyId(ex.id);
    setItems((list) => list.map((e) => (e.id === ex.id ? { ...e, is_active: next } : e)));
    reveal(ex.id); // it moves between the running rows and the closed section
    try {
      await api.put(`/experiences/${ex.id}`, { is_active: next });
    } catch (err) {
      setItems((list) => list.map((e) => (e.id === ex.id ? { ...e, is_active: ex.is_active } : e)));
      reveal(ex.id);
      showToast.error(detailToMessage(err.response?.data?.detail) || t("action_error"));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (ex) => {
    setBusyId(ex.id);
    try {
      await api.delete(`/experiences/${ex.id}`);
      setItems((list) => list.filter((e) => e.id !== ex.id));
    } catch (err) {
      showToast.error(detailToMessage(err.response?.data?.detail) || t("action_error"));
    } finally {
      setBusyId(null);
    }
  };

  // Switching off cancels every sign-up and mails them; switching on harms no one.
  const askToToggle = (ex) => {
    if (!ex.is_active) { toggleActive(ex); return; }
    ask({ title: tAsk("experience.cancel_title", { title: ex.title }), body: tAsk("event.cancel_body"), confirm: tAsk("experience.cancel_confirm"), run: () => toggleActive(ex) });
  };

  const statusLabel = (s) => (KNOWN_STATUSES.includes(s) ? t(`status_${s}`) : s);

  // People may have signed up: deleting mails them, so it asks. Otherwise
  // «ביטול המחיקה» in the toast is enough.
  const askOrRemove = (ex) => {
    if (deleteMayMail(ex, experiencePast(ex, today))) {
      ask({ title: tAsk("experience.title", { title: ex.title }), body: tAsk("experience.body"), confirm: tAsk("experience.confirm"), run: () => remove(ex) });
      return;
    }
    undoable.remove({
      id: ex.id,
      url: `/experiences/${ex.id}`,
      message: t("toast_deleted"),
      failed: tPosts("delete_error"),
      after: () => setItems((list) => list.filter((other) => other.id !== ex.id)),
    });
  };

  const split = splitOwnerExperiences(items ?? [], today);

  const keep = (id, saved) => setItems((list) => list.map((e) => (e.id === id ? { ...e, ...saved } : e)));

  // MEH-2663: a bare count, which the server keeps out of moderation.
  const saveCount = async (ex, n) => {
    try {
      const { data } = await api.put(`/experiences/${ex.id}`, { participants_count: n });
      keep(ex.id, data);
    } catch (err) {
      showToast.error(detailToMessage(err.response?.data?.detail) || t("action_error"));
      throw err;
    }
  };

  /** @param {any} ex @param {boolean} ended a plain row inside the closed section */
  const renderRow = (ex, ended) => {
    // MEH-1419: cancelled = the host toggled it off.
    // MEH-2430: an approved experience whose date has passed read
    // «מאושרת» with a «ביטול» button (staging 27/10, three from 09/2026).
    // MEH-2840: in EVERY status, not only approved — a host who cancelled
    // and then edited (→ pending) saw «ממתינה» and no sign it was off,
    // and an admin approval does not switch it back on.
    // MEH-4020: a by-arrangement workshop's date is a placeholder; it
    // never ends by date.
    const past = experiencePast(ex, today);
    // The day the row is sorted by: the next meeting, not the first.
    const day = experienceDay(ex, today);
    const cancelled = !past && !ex.is_active;
    const siteForm = ex.registration_method === "site_form";
    return (
    <li
      key={ex.id}
      data-owner-row={ex.id}
      tabIndex={-1}
      className={ended ? ENDED_ROW : "bg-surface border border-border rounded-md p-4 focus-ring scroll-mt-40"}
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Heading level={2} size={4} className="line-clamp-2 break-words">{ex.title}</Heading>
            {past ? (
              <StatePill tone="neutral">{t("badge_past")}</StatePill>
            ) : cancelled ? null : (
              // MEH-4467: cancelled shows one badge, «מבוטלת», below —
              // «מאושרת» beside it read as two answers to one question.
              <StatePill tone={STATUS_TONE[ex.status]}>{statusLabel(ex.status)}</StatePill>
            )}
            {cancelled && (
              <StatePill tone="neutral">{t("badge_inactive")}</StatePill>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-4">
            <p className="text-xs text-fg-muted">
              {ex.by_arrangement
                ? tWhen("when_by_arrangement")
                : (!day && ex.recurring_schedule?.trim()) ||
                  formatEventDate(day || ex.event_date, locale, { day: "numeric", month: "long", year: "numeric" })}
              {ex.city ? <> · <CityName city={ex.city} /></> : ""}
            </p>
            {!past && !cancelled && <ItemPreviewLink kind="experiences" id={ex.id} title={ex.title} />}
          </div>
        </div>
        {/* What the team wrote back, above the buttons as in «מתכונים»: the
            badge alone said «נדרשים תיקונים» and not which. */}
        {ex.status === "changes_requested" && ex.admin_feedback && (
          <TeamNote kind="changes" text={ex.admin_feedback} className="basis-full" />
        )}
        {ex.status === "rejected" && ex.rejection_reason && (
          <TeamNote kind="rejected" text={ex.rejection_reason} className="basis-full" />
        )}
        <ManageRowActions
          t={t}
          title={ex.title}
          editHref={`/producer/dashboard/experiences/${ex.id}/edit`}
          duplicateHref={`/producer/dashboard/experiences/new?from=${ex.id}`}
          duplicateTestId={`duplicate-${ex.id}`}
          toggle={canCallOff(ex) && !past && !courseStarted(ex, today) ? { active: ex.is_active, onSelect: () => askToToggle(ex) } : null}
          onDelete={() => askOrRemove(ex)}
          busy={busyId === ex.id}
        />
      </div>
      {showsSignupField(ex, today) && (
        <SignupCountField
          id={`signed-up-${ex.id}`}
          label={siteForm || (ex.registered_count ?? 0) > 0 ? tReg("offline_label") : t("signed_up_label")}
          value={ex.participants_count ?? 0}
          max={ex.max_participants == null ? COUNT_MAX : Math.max(0, ex.max_participants - (ex.registered_count ?? 0))}
          cap={ex.max_participants ?? undefined}
          onSave={(n) => saveCount(ex, n)}
          describedBy={ex.max_participants == null ? undefined : SIGNUP_HINT_ID}
          className="mt-3 pt-3 border-t border-border flex-wrap"
          labelClassName="font-medium"
          data-testid="experience-signup-count"
        />
      )}
      {takesSignups(ex, today) && countsPerDate(ex) && (
        <WorkshopDateCounts ex={ex} onSaved={(saved) => keep(ex.id, saved)} />
      )}
      {/* MEH-2766: «טופס הרשמה באתר» sign-ups, closed by default. */}
      {/* Shown after a switch away too: earlier sign-ups still hold
          seats, and the owner still needs their details. So does whoever
          waits for a date (MEH-4821). */}
      {(siteForm || (ex.registered_count ?? 0) > 0 || (ex.waiting_count ?? 0) > 0) && (
        <RegistrationsList kind="experiences" itemId={ex.id} count={ex.registered_count ?? 0} waiting={ex.waiting_count} rowCount={ex.signup_rows} />
      )}
    </li>
    );
  };

  return (
    <DashboardPage
      template="list"
      back={{ href: "/producer/dashboard/tools", label: t("back_to_tools") }}
      title={t("heading")}
      action={
        /* MEH-999 / MEH-1655: the create button hides while the list is
           empty (the EmptyState carries it) or loading; PageHeader keeps the
           row's height so the h1 does not move. */
        Array.isArray(items) && items.length > 0 ? (
          <Link
            href="/producer/dashboard/experiences/new"
            className={buttonLook("primary", "sm")}
          >
            <Plus size={18} weight="bold" aria-hidden="true" />
            {t("create_cta")}
          </Link>
        ) : null
      }
    >
      {/* MEH-999: the list pages had NO back link at all — entered from the
          Tools tab (tools/page.js:81), so back goes to Tools. */}

      <ToolGuideLink href={guidePath("events-workshops")} label={tGuides("rows.events_workshops")} testId="experiences-guide-link" className="mb-3" />
      {loadFailed ? (
        <ListLoadError message={tReg("load_error")} onRetry={retry} testId="manage-experiences-error" />
      ) : items === null ? (
        <SkeletonList count={4} label={t("loading")} className="py-4" />
      ) : items.length === 0 ? (
        <EmptyState headingLevel={2}
          icon={Ticket}
          title={t("empty_title")}
          description={t("empty_description")}
          ctaLabel={t("create_cta")}
          ctaHref="/producer/dashboard/experiences/new"
        />
      ) : (
        <>
          {items.some((ex) => ex.max_participants != null && showsSignupField(ex, today)) && (
            <p id={SIGNUP_HINT_ID} data-testid="experience-signup-hint" className="text-xs text-fg-muted mb-2">
              {t("signed_up_hint")}
            </p>
          )}
          <OwnerSplitList split={split} renderRow={renderRow} noneActive={t("none_active")} />
        </>
      )}
      {question}
    </DashboardPage>
  );
}
