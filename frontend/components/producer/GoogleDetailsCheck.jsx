// @ts-check
"use client";

/**
 * Module:   GoogleDetailsCheck
 * Purpose:  The Google line under «שאלות שלקוחות שואלים»: whether the name,
 *           phone and website on the business's Google profile match its page
 *           here, checked by itself at most once a day per browser
 *           (Sapir 8-9/12, «בדיקות אוטומטיות»). Not linked → one line and a
 *           link to connect it.
 * Touches:  GET /producers/me/google-profile (availability and current link);
 *           GET /producers/me/google-profile/check (live, 10/hour, one Places
 *           call); localStorage `mehamakor:google-check:<place id>` holds the day
 *           and our three verdicts only (same / different / missing), never a
 *           Google value (Places terms, see routers/producer_google_profile.py).
 * Does NOT: show what Google says or compare hours — the full side-by-side is
 *           the Google tool (dashboard/google-profile/GoogleProfileCheck.jsx).
 *           A failed check (Google off, rate limit) shows only the link and
 *           is tried again an hour later. `quiet` shows only a difference.
 * History:  MEH-4463 upgrades, 15/12/2026.
 */

import { useEffect, useMemo } from "react";
import { useTranslations } from "next-intl";
import { CaretLeft } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import api from "@/lib/api";
import { israelToday } from "@/lib/israel-date";
import useIsraelToday from "@/lib/use-israel-today";
import { notifyClientStore, useStoredValue } from "@/lib/use-client-store";
import { GOOGLE_PROFILE_FIELDS, GOOGLE_PROFILE_VERDICTS } from "@/lib/server-lists";

const TOOL = "/producer/dashboard/google-profile";
/** After a failed check (Google off, rate limit), try again an hour later. */
const RETRY_MS = 60 * 60 * 1000;

/**
 * Keyed by the Google place, so linking another place starts over.
 * @param {string} placeId
 */
export const googleCheckKey = (placeId) => `mehamakor:google-check:${placeId}`;

/**
 * Our three verdicts from a check answer, or null when any field is missing or
 * unknown: a half answer is a failed check, never «הכול זהה».
 * @param {any} data
 * @returns {Record<string, string> | null}
 */
export function verdictsOf(data) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const row of Array.isArray(data?.rows) ? data.rows : []) {
    if (GOOGLE_PROFILE_FIELDS.includes(row?.field) && GOOGLE_PROFILE_VERDICTS.includes(row?.verdict)) out[row.field] = row.verdict;
  }
  return GOOGLE_PROFILE_FIELDS.every((f) => out[f]) ? out : null;
}

/**
 * Store today's result for a place and tell every reader. The full check in
 * the Google tool calls this too, so a run there replaces a stale verdict.
 * @param {string} placeId
 * @param {Record<string, string> | null} verdicts  null = the check failed
 */
export function saveGoogleCheck(placeId, verdicts) {
  // eslint-disable-next-line no-restricted-syntax -- runs when a check answers, never in render
  const day = israelToday();
  const value = verdicts ? { day, verdicts } : { day, failedAt: Date.now() };
  try {
    window.localStorage.setItem(googleCheckKey(placeId), JSON.stringify(value));
  } catch {
    /* private mode: no cache, the next visit checks again */
  }
  notifyClientStore();
}

/**
 * @param {string} raw
 * @returns {{ day: string, verdicts?: Record<string, string>, failedAt?: number } | null}
 */
function parseSavedCheck(raw) {
  try {
    const v = JSON.parse(raw);
    return v && typeof v.day === "string" && (v.verdicts || typeof v.failedAt === "number") ? v : null;
  } catch {
    // garbled record: no saved check
    return null;
  }
}

/** One request per place at a time (React's strict mode runs effects twice). @type {Map<string, Promise<void>>} */
const inFlight = new Map();

/** @param {string} placeId */
function runCheck(placeId) {
  if (inFlight.has(placeId)) return;
  // No «unmounted» guard: a Places call was spent, so its answer is kept even
  // when the owner has already left the page.
  const done = api.get("/producers/me/google-profile")
    .then(async ({ data: status }) => {
      // Like the full Google tool, do not call Places when the server says it
      // is unavailable. Also reject a stale place ID at preflight.
      if (status?.available !== true || status.google_place_id !== placeId) return null;
      const { data } = await api.get("/producers/me/google-profile/check");
      return verdictsOf(data);
    })
    .then(
      (verdicts) => saveGoogleCheck(placeId, verdicts),
      () => saveGoogleCheck(placeId, null),
    );
  inFlight.set(placeId, done.finally(() => inFlight.delete(placeId)));
}

/**
 * @param {{ producer: any, quiet?: boolean, exceptDifference?: boolean, className?: string }} props
 *   quiet: show only a difference (used where no question is open, so a
 *   complete business is not handed a block that says nothing).
 *   exceptDifference: the opposite, for inside a closed row whose card already
 *   shows the difference above it (MEH-4467).
 */
export default function GoogleDetailsCheck({ producer, quiet = false, exceptDifference = false, className = "mt-5" }) {
  const t = useTranslations("dashboard.producer.questions.google");
  const tG = useTranslations("google_profile");
  const placeId = producer?.google_place_id || "";
  const key = googleCheckKey(placeId);
  // eslint-disable-next-line no-restricted-syntax -- owner dashboard, behind sign-in and drawn only in the browser; the quiet form adds a block only after a check
  const raw = useStoredValue(() => window.localStorage.getItem(key) || "", "");
  const today = useIsraelToday();
  const saved = useMemo(() => parseSavedCheck(raw), [raw]);
  const fresh = saved?.day === today && saved.verdicts ? saved : null;
  const waiting = saved?.day === today && typeof saved.failedAt === "number";

  // At most one Places call a day per place and browser (one an hour after a
  // failure); the answer lands in storage and the store announces it.
  useEffect(() => {
    if (!placeId || fresh) return;
    if (waiting && Date.now() - Number(saved?.failedAt) < RETRY_MS) return;
    runCheck(placeId);
  }, [placeId, fresh, waiting, saved]);

  const link = (/** @type {string} */ label) => (
    <Link
      href={TOOL}
      className="inline-flex w-fit items-center gap-1 min-h-touch text-sm text-primary font-medium focus-ring rounded"
    >
      {label}
      <CaretLeft size={14} aria-hidden="true" className="ltr:rotate-180" />
    </Link>
  );

  const off = fresh ? GOOGLE_PROFILE_FIELDS.filter((f) => fresh.verdicts?.[f] !== "same") : [];
  if (quiet && off.length === 0) return null;
  if (exceptDifference && off.length > 0) return null;
  if (!placeId) {
    return (
      <div className={className} data-testid="google-details" data-state="not-linked">
        <p className="text-sm font-semibold text-text">{tG("title")}</p>
        <p className="text-xs text-fg-muted mt-1">{t("not_linked")}</p>
        {link(t("connect"))}
      </div>
    );
  }
  return (
    <div className={className} data-testid="google-details" data-state={!fresh ? "pending" : off.length ? "different" : "same"}>
      <p className="text-sm font-semibold text-text">{tG("title")}</p>
      {fresh && off.length === 0 && <p className="text-xs text-fg-muted mt-1">{t("all_same")}</p>}
      {off.length > 0 && (
        <>
          <ul className="mt-1 text-sm text-text">
            {off.map((f) => (
              <li key={f} data-testid={`google-details-${f}`}>
                {tG(`field_${f}`)}: {tG(`verdict_${fresh?.verdicts?.[f]}`)}
              </li>
            ))}
          </ul>
          <p className="text-xs text-fg-muted mt-1">{tG("fix_hint")}</p>
        </>
      )}
      {link(t("open_check"))}
    </div>
  );
}
