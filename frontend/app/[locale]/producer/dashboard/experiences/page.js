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

import { Link, useRouter } from "@/i18n/navigation";
import { useCallback, useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Sparkle, PencilSimple, Copy, Prohibit, ArrowCounterClockwise, Trash, Check } from "@phosphor-icons/react";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { showToast } from "@/lib/toast";
import { formatEventDate } from "@/lib/format-date";
import useIsraelToday from "@/lib/use-israel-today";
import { detailToMessage } from "@/lib/errors";
// MEH-999: the empty list was a bare <p> — now the shared EmptyState, same as
// the recipes manage list (recipes/page.js:25).
import EmptyState from "@/components/ui/EmptyState";
// MEH-999: shared back link — one owner for target + arrow direction.
import BackLink from "@/components/ui/BackLink";
// MEH-1640: shared status colours across the four tools spokes.
import { STATUS_CLASSES } from "@/lib/dashboard-status-classes";
import { SkeletonList } from "@/components/Skeleton";
import RegistrationsList from "@/components/RegistrationsList";
import Input from "@/components/ui/Input";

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
  const past = ex.status === "approved" && !ex.by_arrangement && ex.event_date < today;
  return ex.status === "approved" && !past && ex.max_participants != null;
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
  const tReg = useTranslations("registration.list");
  const tWhen = useTranslations("experiences.new"); // MEH-4020
  const today = useIsraelToday(); // MEH-3861: same day in both renders
  const locale = useLocale();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(() => {
    api.get("/experiences/mine").then((r) => setItems(r.data)).catch(() => setItems([]));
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

  // MEH-1419: cancel/reactivate — optimistic is_active flip, revert on error.
  // Mirrors dashboard/events/page.js toggleActive. A pure is_active PUT does
  // not re-run moderation server-side, so an approved experience stays approved.
  const toggleActive = async (ex) => {
    const next = !ex.is_active;
    setBusyId(ex.id);
    setItems((list) => list.map((e) => (e.id === ex.id ? { ...e, is_active: next } : e)));
    try {
      await api.put(`/experiences/${ex.id}`, { is_active: next });
    } catch (err) {
      setItems((list) => list.map((e) => (e.id === ex.id ? { ...e, is_active: ex.is_active } : e)));
      showToast.error(detailToMessage(err.response?.data?.detail) || t("action_error"));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (ex) => {
    if (!window.confirm(t("delete_confirm", { title: ex.title }))) return;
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

  const statusLabel = (s) => (KNOWN_STATUSES.includes(s) ? t(`status_${s}`) : s);

  return (
    <div className="max-w-3xl mx-auto px-4 py-10">
      {/* MEH-999: the list pages had NO back link at all — entered from the
          Tools tab (tools/page.js:81), so back goes to Tools. */}
      <BackLink href="/producer/dashboard/tools" label={t("back_to_tools")} />
      {/* MEH-1655: min-h pins the row at CTA height so the h1 doesn't grow
          when the button unmounts. */}
      <div className="flex items-center justify-between gap-3 mt-1 mb-6 min-h-touch">
        <h1 className="font-headline-lg text-3xl font-bold text-text">{t("heading")}</h1>
        {/* MEH-999: single-CTA pattern (MEH-1097 F14 / MEH-1420) — the header
            CTA hides while the list is empty so the EmptyState's own CTA is the
            only "create" button. MEH-1655: also hidden while loading
            (items === null) — it used to render then jump to the EmptyState
            CTA on an empty result. */}
        {Array.isArray(items) && items.length > 0 && (
          <Link
            href="/producer/dashboard/experiences/new"
            className="inline-flex items-center gap-1.5 bg-primary text-white px-4 py-2 min-h-touch rounded-full text-sm font-medium hover:bg-primary-dark transition"
          >
            <Sparkle size={18} weight="bold" aria-hidden="true" />
            {t("create_cta")}
          </Link>
        )}
      </div>

      {items === null ? (
        <SkeletonList count={4} label={t("loading")} className="py-4" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Sparkle}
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
        <ul className="space-y-3">
          {items.map((ex) => {
            // MEH-1419: cancelled = the host toggled it off.
            // MEH-2430: an approved experience whose date has passed read
            // «מאושרת» with a «ביטול» button (staging 27/10, three from 09/2026).
            // MEH-2840: in EVERY status, not only approved — a host who cancelled
            // and then edited (→ pending) saw «ממתינה» and no sign it was off,
            // and an admin approval does not switch it back on.
            // MEH-4020: a by-arrangement workshop's date is a placeholder; it
            // never ends by date.
            const past = ex.status === "approved" && !ex.by_arrangement && ex.event_date < today;
            const cancelled = !past && !ex.is_active;
            const siteForm = ex.registration_method === "site_form";
            return (
            <li
              key={ex.id}
              className={`bg-surface border rounded-md p-4 ${cancelled ? "border-warning-300 bg-warning-50/40" : "border-border"}`}
            >
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-semibold text-text truncate">{ex.title}</h2>
                    {past ? (
                      <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS_CLASSES.neutral}`}>
                        {t("badge_past")}
                      </span>
                    ) : (
                      <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS_STYLE[ex.status] || STATUS_CLASSES.neutral}`}>
                        {statusLabel(ex.status)}
                      </span>
                    )}
                    {cancelled && (
                      <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS_CLASSES.warning}`}>
                        {t("badge_inactive")}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-fg-muted mt-1">
                    {ex.by_arrangement
                      ? tWhen("when_by_arrangement")
                      : formatEventDate(ex.event_date, locale, { day: "numeric", month: "long", year: "numeric" })}
                    {ex.city ? ` · ${ex.city}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Link
                    href={`/producer/dashboard/experiences/${ex.id}/edit`}
                    aria-label={t("action_edit")}
                    className="inline-flex items-center gap-1 border border-border rounded-sm px-3 py-1.5 min-h-touch text-xs hover:bg-green-50 transition"
                  >
                    <PencilSimple size={16} aria-hidden="true" />
                    {t("action_edit")}
                  </Link>
                  {/* MEH-3438: a repeat starts from this one, date cleared. */}
                  <Link
                    href={`/producer/dashboard/experiences/new?from=${ex.id}`}
                    aria-label={`${t("action_duplicate")} — ${ex.title}`}
                    data-testid={`duplicate-${ex.id}`}
                    className="inline-flex items-center gap-1 border border-border rounded-sm px-3 py-1.5 min-h-touch text-xs hover:bg-green-50 transition"
                  >
                    <Copy size={16} aria-hidden="true" />
                    {t("action_duplicate")}
                  </Link>
                  {ex.status === "approved" && !past && (
                    <button
                      type="button"
                      onClick={() => toggleActive(ex)}
                      disabled={busyId === ex.id}
                      className="inline-flex items-center gap-1 border border-border rounded-sm px-3 py-1.5 min-h-touch text-xs hover:bg-green-50 transition disabled:opacity-50"
                    >
                      {ex.is_active ? (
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
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => remove(ex)}
                    disabled={busyId === ex.id}
                    aria-label={t("action_delete")}
                    className="inline-flex items-center gap-1 border border-danger-300 text-danger-600 rounded-sm px-3 py-1.5 min-h-touch text-xs hover:bg-danger-50 transition disabled:opacity-50"
                  >
                    <Trash size={16} aria-hidden="true" />
                    {t("action_delete")}
                  </button>
                </div>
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
          })}
        </ul>
        </>
      )}
    </div>
  );
}
