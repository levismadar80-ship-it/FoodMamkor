// @ts-check
"use client";

/**
 * Module:   global-error
 * Purpose:  App Router global-error boundary — catches errors thrown in the
 *           root [locale] layout itself, which app/[locale]/error.js cannot.
 *           Renders a branded recovery screen, in the language of the address,
 *           instead of a white screen.
 * Does NOT: handle in-page route errors — that's app/[locale]/error.js. This
 *           boundary replaces the root layout entirely, so it owns <html>/<body>
 *           and cannot use next-intl (provider lives in the layout it replaces).
 * Related:  frontend/app/[locale]/error.js (sibling, route-level boundary).
 * History:  MEH-873 (creation).
 */

import { useEffect, useSyncExternalStore } from "react";
import * as Sentry from "@/lib/sentry-capture";
import { COLOR } from "@/lib/color-tokens";
import { brandNameFor } from "@/lib/constants";
import { languageOf, localePrefix, splitLocale } from "@/i18n/languages";
import { useAgainWhenOnline } from "@/lib/lost-connection";
import Pressable from "@/components/ui/Pressable";

// Typed here: next-intl is unavailable at this boundary (it replaces the root
// layout, so no NextIntlClientProvider), and importing messages/<code>.json
// would put the whole site's texts in this screen. One entry per language, held
// equal to errors.boundary by __tests__/GlobalErrorMirrorsError.test.jsx.
const COPY = {
  he: {
    heading: "משהו השתבש, נסו שוב",
    message: "הדף לא הצליח להיטען הפעם. לרוב זה עובד בפעם השנייה.",
    retry: "נסו שוב",
    home: "חזרה לדף הבית",
  },
  en: {
    heading: "Something went wrong. Please try again",
    message: "The page didn't load this time. It usually works on the second try.",
    retry: "Try again",
    home: "Back to home",
  },
};
const PRIMARY = COLOR.primary; // brand primary token
const PRIMARY_DARK = "#234f3f";

// A full reload, as Next's own last-resort screen does: `reset` draws the same
// broken data again and asks for nothing (MEH-4467).
const again = () => window.location.reload();

// The address is the only thing left that knows the visitor's language. It can't
// change under this screen: every way out of it is a full load.
const neverChanges = () => () => {};
const localeOfAddress = () => splitLocale(window.location.pathname).locale;
const localeOnServer = () => splitLocale("/").locale;

/** @param {{ error: Error }} props */
export default function GlobalError({ error }) {
  const locale = useSyncExternalStore(neverChanges, localeOfAddress, localeOnServer);
  const copy = COPY[locale];
  useAgainWhenOnline(error, again);
  useEffect(() => {
    Sentry.captureException(error);
    if (process.env.NODE_ENV === "development") {
      console.error("[global error]", error);
    }
  }, [error]);

  return (
    <html lang={locale} dir={languageOf(locale).dir}>
      {/* The layout that names the tab is gone: without this the tab is blank. */}
      <title>{`${copy.heading} | ${brandNameFor(locale)}`}</title>
      <body
        style={{
          margin: 0,
          minHeight: "100svh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "2rem 1rem",
          background: COLOR.background,
          color: "#1f2a24",
          fontFamily:
            "'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          textAlign: "center",
        }}
      >
        <div style={{ maxWidth: "28rem" }}>
          <h1
            style={{
              fontSize: "2rem",
              fontWeight: 700,
              margin: "0 0 0.75rem",
            }}
          >
            {copy.heading}
          </h1>
          <p
            style={{
              fontSize: "1.125rem",
              lineHeight: 1.6,
              margin: "0 0 2rem",
              color: "#4a554e",
            }}
          >
            {copy.message}
          </p>
          <div
            style={{
              // One column, one width: side by side the two labels drew two
              // widths, and on a phone they wrapped (Sapir's button rules).
              display: "grid",
              gap: "0.75rem",
              maxWidth: "16rem",
              margin: "0 auto",
            }}
          >
            <Pressable
              type="button"
              onClick={again}
              style={{
                background: PRIMARY,
                color: "#fff",
                // The same border and line height as the link under it, so both
                // are one height, 44px or more.
                border: `1px solid ${PRIMARY}`,
                lineHeight: 1.5,
                padding: "0.75rem 1.5rem",
                borderRadius: "9999px",
                fontSize: "1rem",
                fontWeight: 500,
                cursor: "pointer",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = PRIMARY_DARK;
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = PRIMARY;
              }}
            >
              {copy.retry}
            </Pressable>
            {/* Plain <a>, not next/link: the App Router context is gone at the
                global-error boundary, and a full document reload is the correct
                full-recovery path. */}
            {/* eslint-disable-next-line design-system/no-html-anchor -- renders outside the locale provider and the router; a plain reload to the home page is the recovery path */}
            <a
              href={localePrefix(locale) || "/"}
              style={{
                border: `1px solid ${PRIMARY}`,
                color: PRIMARY,
                lineHeight: 1.5,
                padding: "0.75rem 1.5rem",
                borderRadius: "9999px",
                fontSize: "1rem",
                fontWeight: 500,
                textDecoration: "none",
              }}
            >
              {copy.home}
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
