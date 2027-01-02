// @ts-check
/**
 * Module:   event-categories
 * Purpose:  Single source of truth for the /events (4) and /experiences (7)
 *           category sets — previously duplicated across 5 call-sites in 4
 *           files (EventsClient, the /experiences client, the two create-forms).
 *           MEH-2248: the old /experiences client was deleted with the
 *           route-as-tab merge; /experiences renders through EventsClient.
 * Touches:  nothing — pure data. Labels resolve via next-intl
 *           `events.categories.*` / `experiences.categories.*`.
 * Does NOT: cover PRODUCER categories (that's lib/category-registry.js +
 *           components/icons/CategoryIcons.jsx — the MEH-472 lib/categories.js
 *           slug map was unused and deleted in MEH-1567) nor own the
 *           category icon map (EventsClient.jsx CATEGORY_ICON).
 * Related:  frontend/app/[locale]/events/EventsClient.jsx (both filter sets),
 *           frontend/app/[locale]/producer/dashboard/experiences/new/page.js (form),
 *           frontend/app/[locale]/producer/dashboard/events/new/page.js (form).
 * History:  MEH-869 (creation, 2026-06-19 — DRY the duplicated arrays).
 */

import SHARED from "@/lib/server-constants.json";
import { isDefaultLocale } from "../i18n/languages.js";

// API filter/wire values are Hebrew strings (server-side enum). Keep `key`
// as the wire format; localize via the labelKey at render time. Base sets
// carry NO "all" entry — filters add it via withAll(); forms map key→value.
//
// MEH-869: DO NOT translate the `key` values — they're the backend's Hebrew
// enum wire format (Event.category / Experience.category String columns); the
// labelKey, not the key, is the i18n surface. If the server enum ever migrates
// to English keys, this is the single file to update.

// MEH-869: Object.freeze is shallow — it seals the array (no push/splice on the
// by-reference alias in page.js); the {key,labelKey} items stay mutable, but no
// consumer mutates them.
// MEH-1657: locked axis — an Event happens ONCE on a date; a guided activity
// people sign up for is an Experience. The workshop + tour entries were removed
// from THIS set only (6 -> 4); EXPERIENCE_CATEGORIES below still carries both,
// deliberately — those words describe experiences, which is the whole point.
// Wire values and label keys are the server's (app/constants.py
// EVENT_CATEGORIES), read from the generated server-constants.json.
export const EVENT_CATEGORIES = Object.freeze(
  SHARED.event_categories.map(([key, labelKey]) => ({ key, labelKey })),
);

// MEH-2989: the catch-all key — the event and experience pages show no chip
// for it. Read off the list, not re-typed (HebrewLiteralRatchet).
export const OTHER_CATEGORY = EVENT_CATEGORIES.find((c) => c.labelKey === "other").key;

// Narrower set for community experiences — different vocabulary than the
// producer-farm events above.
// Server-owned too (schemas/experiences.py), same generated file.
export const EXPERIENCE_CATEGORIES = Object.freeze(
  SHARED.experience_categories.map(([key, labelKey]) => ({ key, labelKey })),
);

// Filter chip rows prepend an "all" option; create-form selects do not.
export function withAll(categories) {
  return [{ key: "", labelKey: "all" }, ...categories];
}

// an experience's stored category is the Hebrew value, but older
// rows carry the English wire key («workshop»). Resolve either to its
// registry entry ({key, labelKey}) so the page never prints a raw key; null
// for an empty or unknown value.
export function findExperienceCategory(value) {
  if (!value) return null;
  return EXPERIENCE_CATEGORIES.find((c) => c.key === value || c.labelKey === value) ?? null;
}

// MEH-4467: the tag a visitor reads. On /en an event row and the event page
// printed the stored Hebrew value («שוק»). A value outside the list is shown
// as it is stored, never as a missing key. /he keeps the stored word: its label
// for «בישול» is the longer filter name, and nothing there was to change.
const TAG_LISTS = {
  event: { list: EVENT_CATEGORIES, namespace: "categories" },
  experience: { list: EXPERIENCE_CATEGORIES, namespace: "experience_categories" },
};

/**
 * @template {string | null | undefined} T
 * @param {(key: string) => string} tEvents translator of the `events` namespace
 * @param {T} value the stored category
 * @param {"event" | "experience"} type
 * @param {string} locale
 * @returns {T | string}
 */
export function eventCategoryLabel(tEvents, value, type, locale) {
  if (isDefaultLocale(locale)) return value;
  const { list, namespace } = TAG_LISTS[type];
  const found = value ? list.find((c) => c.key === value || c.labelKey === value) : null;
  return found ? tEvents(`${namespace}.${found.labelKey}`) : value;
}
