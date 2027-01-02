// @ts-check
/**
 * Module:   site-pages
 * Purpose:  The paths the chat assistants may link to, and the function that
 *           splits an answer into text and links to exactly those paths.
 * Touches:  nothing — pure data + a pure function.
 * Does NOT: hold the list's names for the model (backend/app/site_pages.py)
 *           or the link labels (messages: sitePageLabel says which key).
 * Related:  backend/app/site_pages.py (the owner of the paths, read here
 *           from the generated server-constants.json) ·
 *           components/ChatMessageText.jsx (renders the parts).
 * History:  20/11 — the assistant named «מחירון» with no link.
 *
 * A path the model made up is not in this map, so it stays plain text: the
 * widget never renders a link that can 404.
 */

import SHARED from "@/lib/server-constants.json";

/** @type {Readonly<Record<string, string>>} path → label key, the server's list
 * (backend/app/site_pages.py SITE_PAGES + RESCUE_PAGES) via server-constants.json */
export const SITE_PAGES = Object.freeze(SHARED.site_pages);

// Names another surface already owns: read from there, not copied
// (messages-hygiene-guard, MEH-3657). The rest live in chat.pages.
// A guide is named there by its title and «guide for businesses», because
// `guides` never reaches the browser (client-messages.js SERVER_ONLY);
// ChatSiteLinks.test.jsx holds the two titles equal.
const SHARED_LABELS = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({
  producers: "nav.footer.producers",
  categories: "producers.filters.category_all",
  season: "home.seasonal.heading",
  surprise: "surprise.title",
  my_orders: "my_orders.title",
  cart: "cart.title",
  help: "nav.footer.help",
  cancel_deal: "nav.footer.cancel_deal",
  badges: "nav.footer.badges",
  join_tools: "nav.footer.tools",
}));

/**
 * The message key that names a listed page.
 * @param {string} key a value of SITE_PAGES
 */
export function sitePageLabel(key) {
  return SHARED_LABELS[key] ?? `chat.pages.${key}`;
}

// A site path: "/" then lowercase segments. Not preceded by a letter, digit,
// "/" or ":" so "https://x.com/map" and "a/map" are left alone. One flat
// character class, no nested quantifier (security/detect-unsafe-regex); a
// trailing "/" or "-" is trimmed off below and stays text.
const PATH_RE = /(?<![A-Za-z0-9/:.])\/[a-z][a-z0-9/-]*/g;

/**
 * @param {string} text
 * @returns {Array<{ type: "text", value: string } | { type: "link", href: string, key: string }>}
 */
export function splitSiteLinks(text) {
  /** @type {Array<{ type: "text", value: string } | { type: "link", href: string, key: string }>} */
  const parts = [];
  let last = 0;
  for (const match of String(text ?? "").matchAll(PATH_RE)) {
    let href = match[0];
    while (href.endsWith("/") || href.endsWith("-")) href = href.slice(0, -1);
    const key = SITE_PAGES[href];
    if (!key) continue;
    const start = match.index ?? 0;
    if (start > last) parts.push({ type: "text", value: text.slice(last, start) });
    parts.push({ type: "link", href, key });
    last = start + href.length;
  }
  if (last < String(text ?? "").length) parts.push({ type: "text", value: text.slice(last) });
  return parts;
}

const LETTER = /[\u0590-\u05FFA-Za-z0-9]/;

/**
 * Where `name` stands as a whole name, from `from` on; -1 when it does not. A
 * Hebrew prefix may come before a name of two words or more («במשק כהן»). One
 * word must stand alone: a workshop called «לחם» is not the «לחם» of «הלחם».
 * @param {string} text
 * @param {string} name
 * @param {number} from
 */
function nameAt(text, name, from) {
  for (let at = text.indexOf(name, from); at !== -1; at = text.indexOf(name, at + 1)) {
    if (LETTER.test(text[at + name.length] ?? "")) continue;
    let start = at;
    while (start > 0 && LETTER.test(text[start - 1])) start -= 1;
    const prefix = text.slice(start, at);
    if (!prefix || (name.includes(" ") && /^[והבלכמש]{1,3}$/.test(prefix))) return at;
  }
  return -1;
}

/**
 * The names the server found for an answer, each as a link to its page. The
 * longest name wins where two start together («משק כהן ובניו» over «משק כהן»).
 * An address that is not a path of ours is dropped.
 * @param {string} text
 * @param {Array<{ text: string, href: string }>} links
 * @returns {Array<{ type: "text", value: string } | { type: "link", href: string, label: string }>}
 */
export function splitNamedLinks(text, links) {
  const named = links.filter((l) => l.text && /^\/(?!\/)/.test(l.href)).sort((a, b) => b.text.length - a.text.length);
  /** @type {Array<{ type: "text", value: string } | { type: "link", href: string, label: string }>} */
  const parts = [];
  let from = 0;
  while (from < text.length) {
    let at = text.length;
    /** @type {{ text: string, href: string } | null} */
    let next = null;
    for (const link of named) {
      const found = nameAt(text, link.text, from);
      if (found !== -1 && found < at) [at, next] = [found, link];
    }
    if (at > from) parts.push({ type: "text", value: text.slice(from, at) });
    if (!next) break;
    parts.push({ type: "link", href: next.href, label: next.text });
    from = at + next.text.length;
  }
  return parts;
}
