// @ts-check
/**
 * Module:   brand-profiles
 * Purpose:  Mehamakor's own social profiles, ONE list (MEH-2109, 10/12/2026).
 *           Feeds the Organization `sameAs` (lib/seo.js via BRAND_SAME_AS) and
 *           the footer's icon row (components/Footer.jsx, FOOTER_PROFILES).
 * Does NOT: hold business profiles (those are per business, in the DB).
 *           A separate module from lib/constants so the footer tests that mock
 *           constants still render the real row.
 */

// Nothing else spells these URLs.
// MEH-2311 (25/10): Facebook, TikTok and YouTube joined Instagram once each had
// a fixed handle. LinkedIn (10/12) is in sameAs only: the footer row keeps its
// four icons. Threads, Pinterest and the YouTube channel id (10/12, each opened
// and its page title read as «מהמקור») are sameAs only too. Do not add a profile here until its URL is permanent and was
// opened: an unresolvable sameAs is worse than an absent one, because it
// asserts an identity nobody can verify.
const BRAND_PROFILES = Object.freeze([
  { network: "instagram", url: "https://www.instagram.com/mehamakor", footer: true },
  { network: "facebook", url: "https://www.facebook.com/mehamakor", footer: true },
  { network: "tiktok", url: "https://www.tiktok.com/@mehamakor", footer: true },
  { network: "youtube", url: "https://www.youtube.com/@Mehamakor", footer: true },
  { network: "linkedin", url: "https://www.linkedin.com/company/mehamakor", footer: false },
  { network: "threads", url: "https://www.threads.com/@mehamakor", footer: false },
  { network: "pinterest", url: "https://www.pinterest.com/mehamakor/", footer: false },
  { network: "youtube-channel", url: "https://www.youtube.com/channel/UCh8a2GIqOtUprieBd6Fxpgw", footer: false },
  // 11/12: identity profiles agent scanners count (ora.ai «JSON-LD entity
  // linking»: Wikipedia, Wikidata, LinkedIn, Crunchbase, GitHub). The GitHub
  // org holds the public agent skill (mehamakor-il/skills); Wikidata item
  // created 10/12; X handle reserved 10/12. sameAs only.
  { network: "github", url: "https://github.com/mehamakor-il", footer: false },
  { network: "wikidata", url: "https://www.wikidata.org/wiki/Q142448483", footer: false },
  { network: "x", url: "https://x.com/mehamakor", footer: false },
]);

// The @handle a business's ready-made caption tags (Sapir 22/12/2026),
// read from the Instagram URL above so the two cannot drift.
export const INSTAGRAM_HANDLE = `@${new URL(BRAND_PROFILES.find((profile) => profile.network === "instagram")?.url || "https://instagram.com/mehamakor").pathname.replaceAll("/", "")}`;

export const BRAND_SAME_AS = BRAND_PROFILES.map((profile) => profile.url);

export const FOOTER_PROFILES = BRAND_PROFILES.filter((profile) => profile.footer);
