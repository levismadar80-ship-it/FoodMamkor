// @ts-check
/**
 * Module:   presence-flow
 * Purpose:  Which questions of the presence check a business is asked
 *           (MEH-4407, Sapir 23/12: one check that fits a business with a
 *           website and one without). The opening question «איפה לקוחות
 *           מוצאים אתכם היום?» answers some questions and marks others in
 *           advance, and a question that cannot apply (photos on a Google
 *           profile that does not exist) is not asked.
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
  if (places.includes("none")) return { website: "no", maps: "no", products: "no" };
  /** @type {Record<string, string>} */
  const out = {};
  // «Our website» marks nothing: whether it reads well on a phone is hers to say.
  if (places.includes("social") && !places.includes("site")) out.website = "social_only";
  if (places.includes("ordering")) out.ordering = "online";
  else if (places.includes("whatsapp")) out.ordering = "whatsapp";
  return out;
}

/** The picked places that show a business's details, so two of them can disagree. Maps has its own question. */
const LISTINGS = ["site", "social", "ordering"];

/**
 * Answers that need no question of their own (Sapir 23/12: a shorter check for
 * each business): what she already said, or what cannot apply to her.
 * Until she answers the maps question, what the opening screen marked there
 * stands in, so the number of questions does not change under her.
 * @param {{ places: string[], suggested: Record<string, string> }} start
 * @param {Record<string, string>} answers
 * @returns {Record<string, string>}
 */
export function settledAnswers({ places, suggested }, answers) {
  /** @type {Record<string, string>} */
  const out = {};
  const offline = places.includes("none");
  const maps = answers.maps ?? suggested.maps;
  // Not there, or no fixed place to list: either way she has no card on Google Maps.
  const noCard = maps === "no" || maps === "no_place";
  if (offline) Object.assign(out, { website: "no", ai: "no", products: "no", faq: "no", updates: "no" });
  // A business with a website is asked how it reads on a phone, so it is not settled.
  else if (places.includes("social") && !places.includes("site")) out.website = "social_only";
  // Wolt or another ordering site: customers already order online.
  if (places.includes("ordering")) out.ordering = "online";
  // A website or a page she tells us about only now is a place too; until she
  // answers, it may be one, so the number of questions can shrink but not grow.
  const toldLater = !places.includes("site") && !places.includes("social") && (out.website ?? answers.website) !== "no";
  const picked = LISTINGS.filter((p) => places.includes(p)).length;
  const listed = picked + (noCard ? 0 : 1) + (toldLater ? 1 : 0);
  if (places.length > 0 && listed < 2) out.details = "one_place";
  if (noCard) out.photos = "no_profile";
  // The maps answer says how many reviews there are. «Under 20» counts as «5 to
  // 20»: a shorter check, and either way the result says there are too few.
  if (maps === "yes_reviews") out.reviews = "many";
  else if (maps === "yes_few_reviews") out.reviews = "few";
  else if (noCard && offline) out.reviews = "almost_none";
  if ((out.reviews ?? answers.reviews) === "almost_none") out.replies = "none_yet";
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
