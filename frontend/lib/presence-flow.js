// @ts-check
/**
 * Module:   presence-flow
 * Purpose:  Which questions of the presence check a business is asked
 *           (MEH-4407, Sapir 23/12: one check that fits a business with a
 *           website and one without). The opening question «איפה לקוחות
 *           מוצאים אתכם היום?» answers «website» and marks others in advance;
 *           a business that is not on Google Maps is not asked about the
 *           photos there.
 * Does NOT: score (lib/presence-check.js) or draw (components/join/). A step
 *           is always an index in QUESTIONS, also when some are skipped, so a
 *           history entry means the same question whatever was picked.
 * Related:  lib/presence-prefill.js (a link or a scan → suggestions) ·
 *           __tests__/presence-flow.test.js.
 */

import { QUESTIONS } from "./presence-check";

/** The places of the opening question, in the order they are shown. */
export const PLACES = ["site", "social", "whatsapp", "maps", "ordering", "none"];

/**
 * Tap a place on or off. «Not online yet» and any other place exclude each other.
 * @param {string[]} places @param {string} place
 * @returns {string[]}
 */
export function togglePlace(places, place) {
  if (places.includes(place)) return places.filter((p) => p !== place);
  if (place === "none") return ["none"];
  return [...places.filter((p) => p !== "none"), place];
}

/**
 * What the picked places say about the questions: marked in advance, and she
 * confirms or changes each on its own screen. A place she did not pick says
 * nothing: a business can be on Google Maps without customers coming from there.
 * @param {string[]} places
 * @returns {Record<string, string>}
 */
export function suggestFromPlaces(places) {
  if (places.includes("none")) return { website: "no", maps: "no", details: "one_place", products: "no", faq: "no" };
  /** @type {Record<string, string>} */
  const out = {};
  if (places.includes("site")) out.website = "yes";
  else if (places.includes("social")) out.website = "social_only";
  if (places.includes("ordering")) out.ordering = "online";
  else if (places.includes("whatsapp")) out.ordering = "whatsapp";
  return out;
}

/**
 * Answers that need no question of their own: the website, when she said she
 * has one (and gave no link that says otherwise) or is not online, and the photos on a Google profile she says is not there
 * (or has no fixed place, so none is asked of her).
 * @param {{ places: string[], suggested: Record<string, string> }} start
 * @param {Record<string, string>} answers
 * @returns {Record<string, string>}
 */
export function settledAnswers({ places, suggested }, answers) {
  /** @type {Record<string, string>} */
  const out = {};
  if (places.includes("none")) out.website = "no";
  else if (places.includes("site") && suggested.website === "yes") out.website = "yes";
  if (answers.maps === "no" || answers.maps === "no_place") out.photos = "no_profile";
  return out;
}

/**
 * The next question to ask from `from` in direction `by`; QUESTIONS.length
 * after the last one, -1 (the opening screen) before the first.
 * @param {number} from @param {1 | -1} by @param {Record<string, string>} settled
 */
export function stepFrom(from, by, settled) {
  let i = from + by;
  while (i >= 0 && i < QUESTIONS.length && settled[QUESTIONS[i].id]) i += by;
  return i;
}

/**
 * Where the question stands among those asked: «question 3 of 11».
 * @param {number} step @param {Record<string, string>} settled
 */
export function stepPosition(step, settled) {
  const asked = QUESTIONS.filter((q) => !settled[q.id]);
  return { current: asked.indexOf(QUESTIONS[step]) + 1, total: asked.length };
}

/**
 * The first question with no answer yet, or -1 when every one has an answer.
 * @param {Record<string, string>} answers
 */
export const firstUnanswered = (answers) => QUESTIONS.findIndex((q) => !answers[q.id]);
