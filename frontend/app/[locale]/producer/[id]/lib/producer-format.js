// @ts-check
/**
 * Display-format helpers for ProducerDetail.
 *
 * Pure functions — no React, no module-level state. Extracted verbatim
 * from ProducerDetail.jsx:176-213. Callers must guarantee a non-null
 * `producer` argument (matches the pre-refactor IIFE behavior, which
 * ran after the null-check at ProducerDetail.jsx:168-174).
 */

import { formatDate } from "@/lib/format-date";
import { isOpeningSoon } from "@/lib/availability";
import { producerPath } from "@/lib/producer-path";

/**
 * MEH-2406: the one target for a business page's category links — the
 * breadcrumb crumb and the header meta line. /producers?category=<id> is the
 * canonical listing (home category cards, MEH-1080; the JSON-LD breadcrumb in
 * lib/seo.js). /?category= stays a home-feed deep-link only.
 */
export function categoryListingHref(categoryId) {
  return `/producers?category=${encodeURIComponent(categoryId)}`;
}

export function buildShareUrl(producer) {
  if (typeof window === "undefined") return "";
  const path = producerPath(producer);
  return `${window.location.origin}${path}`;
}

/**
 * MEH-1121 (MEH-1074 Task D): the renderable image list for the gallery.
 *
 * A producer whose `images` array holds only blank/whitespace entries (`[""]`,
 * `[null]`, `["  "]`) is effectively imageless — but `images.length` counted
 * them as 1, so ImageGallery rendered a broken single-photo banner AND
 * ProducerHeader kept its own gray <h1> (the ZFFS symptom) instead of the
 * MEH-815 Tinted Masthead. Deriving BOTH `hasImages` and the gallery prop from
 * this single filtered list keeps the two in agreement (one owner — no
 * ImageGallery-vs-ProducerDetail "is imageless?" drift, MEH-271 Smell #1) so
 * every genuinely-imageless approved producer gets the masthead.
 */
export function getRenderableImages(images) {
  if (!Array.isArray(images)) return [];
  return images.filter((src) => typeof src === "string" && src.trim() !== "");
}

// MEH-1334 chunk 3: getVacationReturnLabel (the vacation banner's sentence
// builder, MEH-76) was deleted with the banner — it duplicated the return
// date now owned by the meta status ("one home per fact"). The date's single
// source is getVacationReturnDate below.

// MEH-1334: bare return date for the header's 3-state status line
// ("בחופשה · חוזרים ב־{date}"). Local-date parse (not UTC) +
// FSI…PDI isolation so the date never reorders in RTL; null when no
// vacation_until → caller falls back to the date-less status string.
// MEH-4571: «נפתח ב־{date}» — the opening date, formatted and isolated like
// the return date below; null when the business is already open (see
// lib/availability.js isOpeningSoon) or the date cannot be formatted.
export function getOpeningSoonDate(producer, locale, todayIso) {
  if (!isOpeningSoon(producer, todayIso)) return null;
  try {
    const date = formatDate(producer.opening_date, locale, "dayMonth");
    return date ? `\u2068${date}\u2069` : null;
  } catch {
    return null;
  }
}

export function getVacationReturnDate(producer, locale) {
  if (!producer.vacation_until) return null;
  try {
    const date = formatDate(producer.vacation_until, locale, "dayMonth");
    if (!date) return null;
    return `\u2068${date}\u2069`;
  } catch {
    return null;
  }
}

