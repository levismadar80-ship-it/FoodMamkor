// @ts-check
/**
 * Module:   global-not-found
 * Purpose:  App Router global 404 boundary (Next 16 experimental.globalNotFound,
 *           enabled in next.config.js). Returns a REAL HTTP 404 for unmatched
 *           routes and notFound() calls under the [locale] dynamic segment —
 *           fixing the soft-404 (200) that app/[locale]/not-found.js streams.
 * Does NOT: render the full locale layout. This file replaces the root layout
 *           (app/[locale]/layout.js), so it builds its own <html>/<body> and
 *           provider stack — the minimum the site header and footer need
 *           (intl, auth, language). Cursor and analytics stay out, and the
 *           cookie banner opens only from the footer's own button: an
 *           error page asks for one decision, not five.
 * Related:  app/[locale]/not-found.js (the message + two links, reused here),
 *           app/global-error.js (sibling top-level boundary).
 * History:  MEH-918 (creation — soft-404 → real HTTP 404 for SEO).
 *           MEH-2422 — the page was a bare standalone document: no header or
 *           footer, its own font and background, and an English line under
 *           the Hebrew. It now wears the site chrome, in the locale of the
 *           path (next-intl's middleware resolves it before this renders).
 */

import { PREHYDRATION_FLAGS_SCRIPT } from "@/lib/prehydration-flags-inline";
import { PREHYDRATION_TAP_SCRIPT } from "@/lib/prehydration-tap-inline";
import "./globals.css";
import { Suspense } from "react";
import { FONT_VARIABLES } from "./fonts";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { buildEntityTitle } from "@/lib/i18n-seo";
import { rootClientMessages } from "@/lib/client-messages";
import { AuthProvider } from "@/lib/auth-context";
import Header from "@/components/Header";
import FooterSlot from "@/components/FooterSlot";
import BottomNav from "@/components/BottomNav";
import ChatWidgetLazy from "@/components/ChatWidgetLazy";
import CookieBanner from "@/components/CookieBanner";
import NotFound from "./[locale]/not-found";
import { languageOf, LANGUAGES, PREFIXED_LOCALES } from "@/i18n/languages";

// Next injects noindex on the global 404 automatically; declare it explicitly
// so crawlers never index this error document even if that behavior changes.
// MEH-4605: the tab and the result title were a bare «404» — no words, no
// brand, the same in both languages. Now the page's own heading in the
// path's locale, in the site's «{title} | מהמקור» pattern. This file replaces
// the root layout, so the layout's `%s | brand` template never reaches it and
// the brand is added here (buildEntityTitle, the entity pages' helper).
// Reading the locale defers the metadata to request time, like the content
// below, which already reads it inside <Suspense> (MEH-3987).
export async function generateMetadata() {
  const locale = await getLocale();
  const t = await getTranslations({ locale, namespace: "errors.not_found" });
  return {
    title: buildEntityTitle(t("heading"), locale),
    robots: { index: false, follow: false },
  };
}

// MEH-3987: with cacheComponents the document shell must not wait for request
// data, so <html> cannot read the locale on the server. The shell is static
// (Hebrew, the default locale) and an inline script in <head> sets `lang` and
// `dir` from the path before the first paint: the pattern Next's own guide
// gives for an <html> attribute that depends on the request («Migrating to
// Cache Components», «Preventing flash before hydration»), and the one the
// locale layout already uses for its pre-hydration flags. The content reads
// the locale inside <Suspense> and streams in the same response; its wrapper
// carries `lang`/`dir` too, for a reader without JavaScript.
const DIRECTIONS = JSON.stringify(Object.fromEntries(PREFIXED_LOCALES.map((l) => [l, LANGUAGES[l].dir])));
const HTML_LOCALE_SCRIPT =
  '(function(){var l=location.pathname.split("/")[1],m=JSON.parse(document.currentScript.dataset.directions);if(Object.hasOwn(m,l)){var d=document.documentElement;d.lang=l;d.dir=m[l]}})()';

/**
 * Something to paint while the content streams in. React shows a streamed part
 * in a requestAnimationFrame, and Safari gives an empty page no frame until all
 * its scripts have loaded, so an iPhone showed a blank 404 (MEH-4467, 25/12).
 * Safari counts a drawing of 32x32 px or more, also a transparent one; a short
 * text does not count. Guard: e2e/flows/87-finger-tap-main-buttons.spec.ts.
 */
function FirstPaint() {
  return <svg aria-hidden="true" width="40" height="40" className="pointer-events-none absolute opacity-0" />;
}

export default function GlobalNotFound() {
  return (
    <html lang="he" dir="rtl" className={FONT_VARIABLES} suppressHydrationWarning>
      <head>
        <script data-directions={DIRECTIONS} dangerouslySetInnerHTML={{ __html: HTML_LOCALE_SCRIPT }} />
        {/* MEH-4353: the same pre-paint flags as the locale layout, so a
            visitor who chose dark gets a dark 404 from the first frame. */}
        <script dangerouslySetInnerHTML={{ __html: PREHYDRATION_FLAGS_SCRIPT }} />
        {/* MEH-4467: the header's buttons keep an early tap here too. */}
        <script dangerouslySetInnerHTML={{ __html: PREHYDRATION_TAP_SCRIPT }} />
      </head>
      <body className="font-body-md bg-background text-text min-h-svh flex flex-col pb-[var(--bottom-inset)]">
        <Suspense fallback={<FirstPaint />}>
          <GlobalNotFoundContent />
        </Suspense>
      </body>
    </html>
  );
}

async function GlobalNotFoundContent() {
  const locale = await getLocale();
  const messages = await getMessages({ locale });
  const dir = languageOf(locale).dir;

  return (
    <div lang={locale} dir={dir} className="contents">
      <NextIntlClientProvider locale={locale} messages={rootClientMessages(messages)}>
        <AuthProvider>
          <Header />
          <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
            <NotFound />
          </main>
          <FooterSlot />
          <BottomNav />
          <CookieBanner onRequestOnly />
          {/* The header, the search and the account menu open it (MEH-4821). */}
          <Suspense fallback={null}><ChatWidgetLazy /></Suspense>
        </AuthProvider>
      </NextIntlClientProvider>
    </div>
  );
}
