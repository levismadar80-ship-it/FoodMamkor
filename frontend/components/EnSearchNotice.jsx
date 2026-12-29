// @ts-check
"use client";

import { useLocale, useTranslations } from "next-intl";
import LanguageToggle from "@/components/LanguageToggle";
import { DEFAULT_LOCALE, isDefaultLocale } from "@/i18n/languages";

/**
 * Module:   EnSearchNotice
 * Purpose:  Tells an /en visitor, BEFORE they type, that business and product
 *           names are Hebrew-only and what English does find (a town, common
 *           food words), with a one-click way back to /he on the same page.
 * Does NOT: change search behaviour. The words English finds are read by
 *           backend/app/services/natural_search.py (ENGLISH_WORDS, and town
 *           names from app/data/english_places.py, MEH-3637). A business name
 *           is not transliterated.
 * Related:  components/LanguageToggle.jsx (the CTA's mechanism),
 *           components/HeroSearch.jsx + components/ProducersClient.jsx
 *           (the two consumer surfaces that mount it; /search is gone, MEH-819).
 * History:  MEH-1812 (creation; copy locked by Sapir 02/08, recorded in
 *           docs/COPY_BANK.md Section 13 before this component existed) ·
 *           MEH-3637 (English towns are found, so the sentence changed).
 */
export default function EnSearchNotice({ className = "" }) {
  // Hooks first, unconditionally — the locale gate below is a render decision,
  // not a hook decision.
  const locale = useLocale();
  const t = useTranslations("search.en_notice");

  // The gate. Returning null here is what keeps `t()` from ever running on /he,
  // which matters: these two keys live in en.json ONLY. That is deliberate and
  // it is safe in both directions —
  //   · the ticket forbids touching he.json (zero Hebrew-copy change), and
  //   · en-parity-guard.test.js asserts the OPPOSITE direction (a he.json key
  //     missing from en.json), so an en-only key does not trip it. Verified
  //     against the guard rather than assumed.
  // Because JSX below is only evaluated after this return, `t()` is never
  // called in a locale where its namespace is absent.
  if (isDefaultLocale(locale)) return null;

  return (
    <div
      data-testid="en-search-notice"
      role="note"
      // dir="ltr" is required, not cosmetic. The document root is dir="rtl"
      // (globals.css `html { direction: rtl }`), so an English sentence inside
      // it has its trailing punctuation reordered by the bidi algorithm — the
      // self-QA capture at 375 showed this string wrapping as
      // «.returns no results», with the full stop moved to the head of the line.
      // This component renders English copy ONLY (it returns null on every other
      // locale, a few lines up), so scoping direction to it is unconditionally
      // correct and cannot affect Hebrew anywhere.
      // NOTE: the same bidi flaw is visible on OTHER /en strings in that capture
      // (the hero subtitle renders «.we've already vetted for you», the chips
      // prefix «:Popular now»). Those are pre-existing and site-wide, NOT fixed
      // here — out of this ticket's scope, and worth their own card.
      dir="ltr"
      // NO text colour here on purpose — the caller owns it. The two mount
      // points sit on opposite backgrounds: the hero pill rides the photo scrim
      // (where HomeHero.jsx:285 records that `text-fg-muted` fails AA, so the
      // on-scrim tone is `text-green-50`), while /producers is on cream. Baking a
      // default in and letting callers "override" it would put two Tailwind
      // colour classes in one attribute, where the winner is decided by
      // stylesheet order rather than by the caller — a coin flip, not an override.
      className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-sm ${className}`}
    >
      <span>{t("body")}</span>
      {/* The CTA REUSES LanguageToggle rather than calling router.replace
          itself: it preserves query + hash, so a deep /en path returns to its
          /he twin rather than the homepage — which is the acceptance criterion. */}
      <LanguageToggle
        to={DEFAULT_LOCALE}
        variant="bare"
        className="inline-flex min-h-11 items-center gap-1 font-medium text-primary underline underline-offset-2 hover:text-primary-dark"
      >
        {t("cta")}
      </LanguageToggle>
    </div>
  );
}
