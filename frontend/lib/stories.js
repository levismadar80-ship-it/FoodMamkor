// @ts-check
/**
 * Module:   stories
 * Purpose:  The registry of «סיפורים» (MEH-3994): one long-form story per real
 *           business, shown at /stories/<slug>, and — when its holiday is up —
 *           as a card on the home page. The copy lives in messages under the
 *           story's namespace; this file holds only which story exists, where
 *           its copy is, which business it ends on, and whether it is live.
 * Touches:  nothing (static data).
 * Does NOT: hold copy (messages/he.json + en.json, `stories.items.<slug>`),
 *           render (app/[locale]/stories/[slug]/page.js,
 *           app/[locale]/home/HomeHolidayStory.jsx).
 * Related:  lib/guide-blocks.js (the block outline format, shared with the
 *           business guides), lib/holidays.js (holiday keys).
 * History:  MEH-3994 (creation). The first story (a press, for חנוכה) is added
 *           here, published, once Sapir's interview copy is approved.
 */

/**
 * @typedef {import("@/lib/guide-blocks").GuideBlockSpec} GuideBlockSpec
 * @typedef {{
 *   slug: string,
 *   namespace: string,
 *   producerSlug: string,
 *   holidayKey?: string,
 *   coverImage: string,
 *   published: boolean,
 *   structure: GuideBlockSpec[],
 * }} Story
 */

/**
 * Every story. A story is live only with `published: true`; until then its
 * route 404s and no home card points at it.
 * @type {Story[]}
 */
export const STORIES = [
  {
    // MEH-3997: the first story. Every line comes from what the farm wrote on
    // its own page; nothing claims a visit or an interview.
    slug: "gindi-farm",
    namespace: "stories.items.gindi_farm",
    producerSlug: "gindi-farm",
    holidayKey: "chanuka",
    coverImage:
      "https://res.cloudinary.com/dfzpscjks/image/upload/v1798180070/mehamakor/u/f4155db149025711b701/3b3e4a878aad47c1b7249a55077ab355c1.jpg",
    published: true,
    structure: [
      { type: "p", key: "b0" },
      { type: "h2", key: "h1" },
      { type: "p", key: "b1" },
      { type: "ul", key: "varieties", count: 5 },
      { type: "h2", key: "h2" },
      { type: "p", key: "b2" },
      { type: "blockquote", key: "q1" },
      { type: "h2", key: "h3" },
      { type: "p", key: "b3" },
      { type: "p", key: "b4" },
    ],
  },
];

/** @param {Story[]} [list] */
export function publishedStories(list = STORIES) {
  return list.filter((s) => s.published === true);
}

/**
 * @param {string} slug
 * @param {Story[]} [list]
 */
export function storyBySlug(slug, list = STORIES) {
  return publishedStories(list).find((s) => s.slug === slug) || null;
}

/**
 * The live story tied to a holiday, if any (the newest wins: last in the list).
 * @param {string | null | undefined} holidayKey
 * @param {Story[]} [list]
 */
export function storyForHoliday(holidayKey, list = STORIES) {
  if (!holidayKey) return null;
  const matches = publishedStories(list).filter((s) => s.holidayKey === holidayKey);
  return matches.length ? matches[matches.length - 1] : null;
}

/** @param {Story} story */
export const storyPath = (story) => `/stories/${story.slug}`;

/**
 * The sitemap rows for the live stories (MEH-3994), in the shape of
 * lib/sitemap-static.js. A draft is never offered to crawlers.
 * @param {Story[]} [list]
 * @returns {Array<{ path: string, priority: number, changeFrequency: "monthly" }>}
 */
export function storySitemapPages(list = STORIES) {
  return publishedStories(list).map((s) => ({ path: storyPath(s), priority: 0.5, changeFrequency: "monthly" }));
}
