// @ts-check
/**
 * Module:   presence-saved
 * Purpose:  What the presence check keeps on this device (MEH-4407, Sapir
 *           23/12): an unfinished check, so a closed tab can be continued,
 *           the last score, so the next check can say what changed, and what
 *           that check found missing, so the owner's dashboard can mark it
 *           after signup.
 * Touches:  localStorage `mehamakor.presence_check` (answers, the step and the
 *           opening screen's picks and link, 14 days, gone once the check is
 *           finished or started over) and `mehamakor.presence_score` (one
 *           number, a year, and the ids of the questions that lost points,
 *           which count for 90 days).
 * Does NOT: send anything to the server, or keep a name or a phone.
 *           Storage that is off or full only means nothing is kept.
 * Related:  components/join/PresenceCheck.jsx · components/producer/PresenceGaps.jsx ·
 *           components/ProfileCompletenessCard.jsx · docs/SYSTEM_MAP.md.
 */

import { useMemo } from "react";
import { QUESTIONS } from "@/lib/presence-check";
import { notifyClientStore, useStoredValue } from "@/lib/use-client-store";
import { useNow } from "@/lib/use-israel-today";

export const PROGRESS_KEY = "mehamakor.presence_check";
export const SCORE_KEY = "mehamakor.presence_score";
const DAY_MS = 24 * 60 * 60 * 1000;
const PROGRESS_DAYS = 14;
const SCORE_DAYS = 365;
const GAPS_DAYS = 90;
const MAX_SCORE = 100;
// Up when an answer changes its meaning: an unfinished check from before is
// then dropped, not read wrongly. 2 (23/12): the maps answer says how many reviews.
// 3 and 4 (23/12): a question was added, so a saved step would open another question.
const PROGRESS_VERSION = 4;

/** The gaps the dashboard marks: the setup checklist's rows and PresenceGaps'
 * rows. A website, AI, mentions, answers to reviews and photos on Google Maps
 * have no row there, so the result promises nothing about them. */
export const DASHBOARD_GAPS = ["products", "hours", "ordering", "maps", "details", "reviews", "faq"];

/** @typedef {import("@/components/join/PresenceOpening").Start} Start */
/** @typedef {{ step: number, answers: Record<string, string>, start: Start | null }} Progress */

/** @param {string} key @param {object} value */
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or off: nothing is kept, the check goes on
  }
  notifyClientStore();
}

/** @param {string} key */
function drop(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // storage off: there is nothing to remove
  }
  notifyClientStore();
}

/** @param {string | null} raw @param {number} days @param {number} now */
function parseFresh(raw, days, now) {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    return typeof data?.at === "number" && now - data.at < days * DAY_MS ? data : null;
  } catch {
    // garbled record: no saved check
    return null;
  }
}

/** Only answers the check still knows: a question may change between visits.
 * @param {any} saved @returns {Record<string, string>} */
function knownAnswers(saved) {
  return Object.fromEntries(
    QUESTIONS.filter((q) => q.answers.some((a) => a.id === saved?.[q.id])).map((q) => [q.id, saved[q.id]]),
  );
}

/** @param {any} raw @returns {Start | null} */
function knownStart(raw) {
  if (!raw || !Array.isArray(raw.places)) return null;
  return {
    places: raw.places, url: String(raw.url ?? ""), owner: Boolean(raw.owner), name: "",
    failed: raw.failed === "site" ? "site" : null,
    suggested: knownAnswers(raw.suggested), origin: raw.origin && typeof raw.origin === "object" ? raw.origin : {},
  };
}

/** @param {Progress} progress @param {number} [now] */
export function saveProgress({ step, answers, start }, now = Date.now()) {
  // The business name the site gave stays in memory only.
  const kept = start && { places: start.places, url: start.url, owner: start.owner, suggested: start.suggested, origin: start.origin, failed: start.failed };
  write(PROGRESS_KEY, { v: PROGRESS_VERSION, at: now, step, answers, start: kept });
}

export const clearProgress = () => drop(PROGRESS_KEY);

/**
 * @param {string | null} raw @param {number} now
 * @returns {Progress | null}
 */
export function parseProgress(raw, now) {
  const data = parseFresh(raw, PROGRESS_DAYS, now);
  if (data?.v !== PROGRESS_VERSION) return null;
  const answers = knownAnswers(data.answers);
  const step = Number.isInteger(data.step) && data.step > 0 && data.step < QUESTIONS.length ? data.step : null;
  if (step === null || Object.keys(answers).length === 0) return null;
  return { step, answers, start: knownStart(data.start) };
}

/**
 * @param {number} score
 * @param {string[]} [gaps] ids of the questions that lost points, in the result's order
 * @param {number} [now]
 */
export const saveScore = (score, gaps = [], now = Date.now()) => write(SCORE_KEY, { at: now, score, gaps });

/** The last finished check's score on this device, or null. @param {number} [now] */
export function readScore(now = Date.now()) {
  let raw = null;
  try {
    // eslint-disable-next-line no-restricted-syntax -- read when a check is finished (a tap), never while a page is drawn
    raw = localStorage.getItem(SCORE_KEY);
  } catch {
    // cannot read: no saved score
    return null;
  }
  const score = parseFresh(raw, SCORE_DAYS, now)?.score;
  return Number.isInteger(score) && score >= 0 && score <= MAX_SCORE ? score : null;
}

// eslint-disable-next-line no-restricted-syntax -- draws one box below everything else on the opening screen, so nothing moves
const readSavedCheck = () => window.localStorage.getItem(PROGRESS_KEY);

/** The unfinished check on this device, null on the server and while hydrating. */
export function useSavedProgress() {
  const raw = useStoredValue(readSavedCheck, null);
  const now = useNow().getTime();
  return useMemo(() => (raw ? parseProgress(raw, now) : null), [raw, now]);
}

const readSavedScore = () => window.localStorage.getItem(SCORE_KEY); // eslint-disable-line no-restricted-syntax -- useStoredValue's reader: the server and the hydration use null

/** @param {string | null} raw @param {number} now @returns {string[]} */
export function parseGaps(raw, now) {
  const gaps = parseFresh(raw, GAPS_DAYS, now)?.gaps;
  return Array.isArray(gaps) ? QUESTIONS.map((q) => q.id).filter((id) => gaps.includes(id)) : [];
}

/** What the last check on this device found missing: question ids, none while hydrating. */
export function useSavedGaps() {
  const raw = useStoredValue(readSavedScore, null);
  const now = useNow().getTime();
  return useMemo(() => parseGaps(raw, now), [raw, now]);
}

/** «להסתיר את הרשימה»: the score stays for the next check, its list goes. */
export function forgetGaps() {
  let raw = null;
  try {
    // eslint-disable-next-line no-restricted-syntax -- on a tap, never while a page is drawn
    raw = localStorage.getItem(SCORE_KEY);
  } catch {
    // cannot read: nothing to update
    return;
  }
  const saved = parseFresh(raw, SCORE_DAYS, Date.now());
  if (saved) write(SCORE_KEY, { at: saved.at, score: saved.score, gaps: [] });
}
