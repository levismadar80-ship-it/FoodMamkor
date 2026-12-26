// @ts-check
/**
 * Module:   presence-check
 * Purpose:  The questions, points and scoring of the free business presence
 *           check (/join/check, MEH-4407). A business owner answers up to
 *           fourteen tap questions (lib/presence-flow.js skips some); the score is out of 100 in three parts: «found»
 *           (40), «order» (40), «trust» (20). Every answer below full
 *           points is a gap, and every gap names the Mehamakor tool that
 *           fills it (`fill`, a key under presence_check.fill in messages).
 * Does NOT: fetch anything, store anything or know any business. It runs
 *           in the browser on the owner's own answers (Sapir 7/12: a quiz
 *           now, a website scan joins the same tool later).
 * Related:  components/join/PresenceCheck.jsx (the quiz and the result
 *           screen) · __tests__/presence-check.test.js ·
 *           docs/features/presence-check.md.
 */

/** @typedef {"found" | "order" | "trust"} PresenceCategory */
/**
 * `neutral`: does not apply to her, so neither a gap nor a strength.
 * `unchecked`: she does not know yet. It costs points, but the result says
 * «not checked», never that the thing is wrong, and lists it after what is.
 * @typedef {{ id: string, points: number, neutral?: boolean, unchecked?: boolean }} PresenceAnswer
 */
/**
 * @typedef {{
 *   id: string,
 *   category: PresenceCategory | null,
 *   fill: string | null,
 *   answers: PresenceAnswer[],
 * }} PresenceQuestion
 */

/** The business types of question 1. They only change the AI question's example. */
const BUSINESS_TYPES = ["bakery", "dairy", "cooking", "produce", "shop", "workshop", "other"];

/**
 * The questions, in the order they are asked. `points` of the first answer
 * is the question's full score; a question with `category: null` (the
 * business type) is not scored.
 * @type {PresenceQuestion[]}
 */
export const QUESTIONS = [
  {
    id: "type",
    category: null,
    fill: null,
    answers: BUSINESS_TYPES.map((id) => ({ id, points: 0 })),
  },
  {
    id: "maps",
    category: "found",
    fill: "maps",
    answers: [
      // How many reviews is asked here, so «reviews» is not asked again
      // (lib/presence-flow.js); being listed is worth the same either way.
      { id: "yes_reviews", points: 13 },
      { id: "yes_few_reviews", points: 13 },
      { id: "yes_no_reviews", points: 8 },
      { id: "unsure", points: 3, unchecked: true },
      // Before «no»: both are true for a business that only delivers, and she
      // picks the first true answer (eight owners walked through it, 23/12).
      // Google lists only a business that meets its customers in person
      // (support.google.com/business/answer/13763036). With no fixed place
      // there is nothing she must fix here, so it is neither a gap nor a
      // strength; one that delivers in person and has a profile picks «yes».
      { id: "no_place", points: 13, neutral: true },
      { id: "no", points: 0 },
    ],
  },
  {
    id: "website",
    category: "found",
    fill: "page",
    answers: [
      { id: "yes", points: 10 },
      // Sapir 23/12: a site that is hard to read on a phone loses the visitor.
      { id: "yes_not_mobile", points: 6 },
      { id: "social_only", points: 5 },
      { id: "no", points: 0 },
    ],
  },
  {
    // MEH-4407 v2 (Sapir 13/12): local-SEO audits check that the name, phone,
    // address and hours are the same everywhere (NAP consistency).
    id: "details",
    category: "found",
    fill: "details",
    answers: [
      { id: "yes", points: 6 },
      { id: "unsure", points: 2, unchecked: true },
      { id: "no", points: 0 },
      // Nothing to compare yet; being hard to find is what «maps» and «website» ask.
      { id: "one_place", points: 6, neutral: true },
    ],
  },
  {
    id: "ai",
    category: "found",
    fill: "ai",
    answers: [
      { id: "yes", points: 11 },
      { id: "unknown", points: 2, unchecked: true },
      { id: "no", points: 0 },
    ],
  },
  {
    id: "products",
    category: "order",
    fill: "products",
    answers: [
      { id: "with_prices", points: 10 },
      { id: "no_prices", points: 5 },
      { id: "no", points: 0 },
    ],
  },
  {
    id: "ordering",
    category: "order",
    fill: "orders",
    answers: [
      { id: "online", points: 14 },
      { id: "whatsapp", points: 6 },
      { id: "phone", points: 5 },
      { id: "none", points: 0 },
    ],
  },
  {
    id: "hours",
    category: "order",
    fill: "hours",
    answers: [
      { id: "yes", points: 8 },
      { id: "partly", points: 4 },
      { id: "no", points: 0 },
    ],
  },
  {
    // MEH-4407 (Sapir 23/12): the answers customers ask for again and again
    // (payment, storage, orders for an event). A page here has «שאלות ותשובות»
    // for them (MEH-3506).
    id: "faq",
    category: "order",
    fill: "faq",
    answers: [
      { id: "yes", points: 4 },
      { id: "partly", points: 2 },
      { id: "no", points: 0 },
    ],
  },
  {
    // Sapir 23/12/2026: do customers who already bought hear about something
    // new. In «order» (repeat orders), whose 40 is now ordering 14, products 10,
    // hours 8, and 4 each for «faq» and this one.
    id: "updates",
    category: "order",
    fill: "updates",
    answers: [
      { id: "list", points: 4 },
      { id: "posts_only", points: 2 },
      { id: "no", points: 0 },
    ],
  },
  {
    // Sapir 21/12/2026: photos on the Google profile. Google's own guidance
    // asks for at least 3 photos of what you sell, and local-SEO audits
    // (BrightLocal, SEJ) check them. Points come from the two review questions
    // (14 → 10, 6 → 4), so «trust» stays 20; with «mentions» (MEH-4735) the four
    // trust questions share it 8 / 5 / 4 / 3 (train 19, 21/12).
    id: "photos",
    category: "trust",
    fill: "photos",
    answers: [
      { id: "many", points: 5 },
      { id: "few", points: 2 },
      { id: "none", points: 0 },
      // No Google profile: the «maps» question already took those points, so
      // this one is not counted twice (the same reasoning as replies/none_yet).
      { id: "no_profile", points: 5, neutral: true },
    ],
  },
  {
    id: "reviews",
    category: "trust",
    fill: "reviews",
    answers: [
      // MEH-4735 + MEH-4407 photos (train 19, 21/12): rebalanced so «trust»
      // stays 20 with four questions: reviews 8, photos 5, mentions 4, replies 3.
      // Over 20, 5 to 20, under 5 (Sapir 23/12: a number, not «many»).
      { id: "many", points: 8 },
      { id: "few", points: 4 },
      { id: "almost_none", points: 0 },
    ],
  },
  {
    // MEH-4407 v2: replying to reviews, the other half of «trust» in the audits.
    id: "replies",
    category: "trust",
    fill: "replies",
    answers: [
      { id: "always", points: 3 },
      { id: "sometimes", points: 1 },
      { id: "never", points: 0 },
      // Cold read 13/12: with no reviews there is nothing to answer. Full
      // points, and neither a gap nor a strength («אתם עונים לביקורות» would be untrue).
      { id: "none_yet", points: 3, neutral: true },
    ],
  },
  {
    // MEH-4735 (Sapir 20/12, from the HubSpot AI check): outside mentions
    // (articles, blogs, food groups) make AI engines surer to recommend a business.
    id: "mentions",
    category: "trust",
    fill: "mentions",
    answers: [
      { id: "several", points: 4 },
      { id: "once_twice", points: 2 },
      { id: "none", points: 0 },
    ],
  },
];

/** @type {PresenceCategory[]} */
export const CATEGORIES = ["found", "order", "trust"];

/** Each category's full score, derived from the questions (40 / 40 / 20). */
export const CATEGORY_MAX = Object.fromEntries(
  CATEGORIES.map((c) => [
    c,
    QUESTIONS.filter((q) => q.category === c).reduce((sum, q) => sum + Math.max(...q.answers.map((a) => a.points)), 0),
  ]),
);

/**
 * A part's band, from its share of the part's full score (MEH-4407 v2: one
 * verdict line under each bar).
 * @param {{ score: number, max: number }} part
 */
export function partBand({ score, max }) {
  return scoreBand(Math.round((score / max) * 100));
}

/** The band a score falls in, for its colour and its one-line verdict. */
export function scoreBand(score) {
  if (score >= 80) return "strong";
  if (score >= 50) return "partial";
  return "weak";
}

/**
 * Score a full set of answers.
 * @param {Record<string, string>} answers question id → answer id
 * @returns {{
 *   score: number,
 *   band: string,
 *   categories: Record<PresenceCategory, { score: number, max: number }>,
 *   gaps: { question: string, answer: string, fill: string, lost: number, unchecked: boolean }[],
 *   strengths: { question: string, answer: string }[],
 * }}
 *   `gaps`: what is missing first, then what she has not checked; in each, by
 *   points lost, so the result screen leads with what costs the business most.
 */
export function scorePresence(answers) {
  /** @type {Record<string, { score: number, max: number }>} */
  const categories = Object.fromEntries(CATEGORIES.map((c) => [c, { score: 0, max: CATEGORY_MAX[c] }]));
  const gaps = [];
  const strengths = [];
  for (const q of QUESTIONS) {
    if (!q.category || !q.fill) continue;
    const answer = q.answers.find((a) => a.id === answers[q.id]);
    if (!answer) throw new Error(`presence-check: no valid answer for "${q.id}"`);
    const full = Math.max(...q.answers.map((a) => a.points));
    categories[q.category].score += answer.points;
    if (answer.neutral) continue;
    if (answer.points < full) gaps.push({ question: q.id, answer: answer.id, fill: q.fill, lost: full - answer.points, unchecked: Boolean(answer.unchecked) });
    else strengths.push({ question: q.id, answer: answer.id });
  }
  gaps.sort((a, b) => Number(a.unchecked) - Number(b.unchecked) || b.lost - a.lost);
  const score = CATEGORIES.reduce((sum, c) => sum + categories[c].score, 0);
  return {
    score,
    band: scoreBand(score),
    categories: /** @type {Record<PresenceCategory, { score: number, max: number }>} */ (categories),
    gaps,
    strengths,
  };
}

/**
 * The score in a shared link (/join/check/s/<score>), or null: only a whole
 * number 0–100 written plainly («07», «1e2», «50.0» are refused).
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parseShareScore(raw) {
  const s = String(raw ?? "");
  if (!/^(0|[1-9]\d?|100)$/.test(s)) return null;
  return Number(s);
}
