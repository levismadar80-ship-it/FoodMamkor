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
import { Check, Plus, Ticket } from "@phosphor-icons/react";
import api from "@/lib/api";
import { useOwnerList } from "@/lib/use-owner-list";
import { showToast } from "@/lib/toast";
import { formatEventDate } from "@/lib/format-date";
import useIsraelToday from "@/lib/use-israel-today";
import { detailToMessage } from "@/lib/errors";
// MEH-999: the empty list was a bare <p> — now the shared EmptyState, same as
// the recipes manage list (recipes/page.js:25).
import EmptyState from "@/components/ui/EmptyState";
import ListLoadError from "@/components/ui/ListLoadError";
// MEH-999: shared back link — one owner for target + arrow direction.
import DashboardPage from "@/components/ui/DashboardPage";
// MEH-1640: shared status colours across the four tools spokes.
import { STATUS_CLASSES } from "@/lib/dashboard-status-classes";
import { SkeletonList } from "@/components/Skeleton";
import RegistrationsList from "@/components/RegistrationsList";
import Input from "@/components/ui/Input";
import ManageRowActions from "@/components/dashboard/ManageRowActions";
import { ENDED_ROW, OwnerSplitList } from "@/components/dashboard/EndedSection";
import { deleteMayMail, courseStarted, experienceDay, experiencePast, splitOwnerExperiences } from "@/lib/owner-lists";
import useRevealRow from "@/lib/reveal-row";
import { useAskFirst } from "@/lib/use-ask-first";
import { useUndoRows } from "@/lib/use-undo-rows";

const STATUS_STYLE = {
  approved: STATUS_CLASSES.success,
  pending: STATUS_CLASSES.warning,
  changes_requested: STATUS_CLASSES.warning,
  rejected: STATUS_CLASSES.error,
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
// MEH-4451: the rule behind the field («מופיע בדף החוויה כשנשארו 3 מקומות או
// פחות») is the same for every row, so it is rendered ONCE above the list
// (SIGNUP_HINT_ID) and every field points at it with aria-describedby.
const SIGNUP_HINT_ID = "experience-signup-hint";

/** An experience row shows the sign-up count field. */
function showsSignupField(ex, today) {
  return ex.status === "approved" && ex.is_active && !experiencePast(ex, today) && ex.max_participants != null;
}

function SignupCountField({ ex, t, onSaved, label, max }) {
  const [value, setValue] = useState(String(ex.participants_count ?? 0));
  const [state, setState] = useState("idle"); // idle | saving | saved
  const id = `signed-up-${ex.id}`;
  const hintId = SIGNUP_HINT_ID;

  const save = async () => {
    const n = Number(value);
    const current = ex.participants_count ?? 0;
    // Focus + leave without typing is not an edit — never let the clamp below
    // lower a stored tally that is above today's ceiling.
    if (value === String(current)) return;
    if (value.trim() === "" || !Number.isInteger(n) || n < 0) {
      setValue(String(current));
      return;
    }
    const clamped = Math.min(n, max);
    if (clamped === current) {
      setValue(String(current));
      return;
    }
    setState("saving");
    try {
      const r = await api.put(`/experiences/${ex.id}`, { participants_count: clamped });
      setValue(String(r.data.participants_count ?? clamped));
      onSaved(r.data);
      setState("saved");
    } catch (err) {
      setValue(String(current));
      setState("idle");
      showToast.error(detailToMessage(err.response?.data?.detail) || t("action_error"));
    }
  };

  return (
    <div className="mt-3 pt-3 border-t border-border flex items-center gap-3 flex-wrap" data-testid="experience-signup-count">
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <Input inline size="md"
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          max={max}
          value={value}
          aria-describedby={hintId}
          disabled={state === "saving"}
          onChange={(e) => {
            setValue(e.target.value);
            setState("idle");
          }}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          className="w-20 text-center numeric"
        />
        <span className="text-sm text-fg-muted numeric" aria-hidden="true">/ {ex.max_participants}</span>
        {state === "saved" && <Check size={18} weight="bold" className="text-primary" aria-hidden="true" />}
      </div>
    </div>
  );
}

export default function ManageExperiencesPage() {
  const t = useTranslations("dashboard.producer.manage_experiences");
  const tAsk = useTranslations("ask_first");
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
    ask({ title: tAsk("experience.cancel_title", { title: ex.title }), body: tAsk("event.cancel_body"), confirm: tAsk("experience.cancel_confirm"), cancels: true, run: () => toggleActive(ex) });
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
      className={ended ? ENDED_ROW : `bg-surface border rounded-md p-4 focus-ring scroll-mt-40 ${cancelled ? "border-warning-300 bg-warning-50/40" : "border-border"}`}
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-semibold text-text truncate">{ex.title}</h2>
            {past ? (
              <span className={`text-compact px-2 py-0.5 rounded-full ${STATUS_CLASSES.neutral}`}>
                {t("badge_past")}
              </span>
            ) : cancelled ? null : (
              // MEH-4467: cancelled shows one badge, «מבוטלת», below —
              // «מאושרת» beside it read as two answers to one question.
              <span className={`text-compact px-2 py-0.5 rounded-full ${STATUS_STYLE[ex.status] || STATUS_CLASSES.neutral}`}>
                {statusLabel(ex.status)}
              </span>
            )}
            {cancelled && (
              <span className={`text-compact px-2 py-0.5 rounded-full ${STATUS_CLASSES.warning}`}>
                {t("badge_inactive")}
              </span>
            )}
          </div>
          <p className="text-xs text-fg-muted mt-1">
            {ex.by_arrangement
              ? tWhen("when_by_arrangement")
              : (!day && ex.recurring_schedule?.trim()) ||
                formatEventDate(day || ex.event_date, locale, { day: "numeric", month: "long", year: "numeric" })}
            {ex.city ? ` · ${ex.city}` : ""}
          </p>
        </div>
        <ManageRowActions
          t={t}
          title={ex.title}
          editHref={`/producer/dashboard/experiences/${ex.id}/edit`}
          duplicateHref={`/producer/dashboard/experiences/new?from=${ex.id}`}
          duplicateTestId={`duplicate-${ex.id}`}
          toggle={ex.status === "approved" && !past && !courseStarted(ex, today) ? { active: ex.is_active, onSelect: () => askToToggle(ex) } : null}
          onDelete={() => askOrRemove(ex)}
          busy={busyId === ex.id}
        />
      </div>
      {showsSignupField(ex, today) && (
        <SignupCountField
          ex={ex}
          t={t}
          label={siteForm || (ex.registered_count ?? 0) > 0 ? tReg("offline_label") : t("signed_up_label")}
          max={Math.max(0, ex.max_participants - (ex.registered_count ?? 0))}
          onSaved={(saved) =>
            setItems((list) => list.map((e) => (e.id === ex.id ? { ...e, ...saved } : e)))
          }
        />
      )}
      {/* MEH-2766: «טופס הרשמה באתר» sign-ups, closed by default. */}
      {/* Shown after a switch away too: earlier sign-ups still hold
          seats, and the owner still needs their details. */}
      {(siteForm || (ex.registered_count ?? 0) > 0) && (
        <RegistrationsList kind="experiences" itemId={ex.id} count={ex.registered_count ?? 0} />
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
            className="inline-flex items-center gap-1.5 bg-primary text-white px-4 py-2 min-h-touch rounded-full text-sm font-medium hover:bg-primary-dark transition"
          >
            <Plus size={18} weight="bold" aria-hidden="true" />
            {t("create_cta")}
          </Link>
        ) : null
      }
    >
      {/* MEH-999: the list pages had NO back link at all — entered from the
          Tools tab (tools/page.js:81), so back goes to Tools. */}

      {loadFailed ? (
        <ListLoadError message={tReg("load_error")} onRetry={retry} testId="manage-experiences-error" />
      ) : items === null ? (
        <SkeletonList count={4} label={t("loading")} className="py-4" />
      ) : items.length === 0 ? (
        <EmptyState headingLevel={2}
          icon={Ticket}
          title={t("empty_title")}
          description={t("empty_description")}
          ctaLabel={t("empty_cta")}
          ctaHref="/producer/dashboard/experiences/new"
        />
      ) : (
        <>
          {items.some((ex) => showsSignupField(ex, today)) && (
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
