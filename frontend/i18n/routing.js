import { defineRouting } from "next-intl/routing";
import { DEFAULT_LOCALE, LOCALES } from "./languages.js";

export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: "as-needed",
  // MEH-1045: without this, next-intl's default (true) Accept-Language
  // negotiation 307-redirects cookie-less clients (i.e. most bots) from
  // "/" to "/en" — every root hit costs ×2 edge requests. SEO stays
  // intact: hreflang alternates are emitted per page (MEH-476) and /en
  // stays directly reachable via its prefix.
  localeDetection: false,
  // MEH-4280: no NEXT_LOCALE cookie. With detection off, next-intl never reads
  // it (middleware/resolveLocale.js reads the cookie only under
  // `localeDetection`), so it remembered nothing. It was still sent, without
  // `Secure`, which cost the Mozilla Observatory cookie test.
  localeCookie: false,
});
