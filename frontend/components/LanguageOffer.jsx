// @ts-check
"use client";
/**
 * Module:   LanguageOffer
 * Purpose:  One line at the top, «View this page in English», for a reader
 *           whose device does not read the page's language, and the same back to
 *           Hebrew. The switch in the account menu and in the footer needs
 *           Hebrew to be found (Sapir 2/1/2027).
 * How:      it is in every page's HTML, hidden. The script in <head>
 *           (lib/prehydration-flags-inline.js, data-offer-language) decides
 *           before the first paint and app/globals.css shows it, so nothing
 *           moves and a page kept in a cache is right for everyone.
 * Does NOT: send anyone to the other language by itself: Google asks sites not
 *           to, and a shared link must open as it was sent.
 * Related:  components/LanguageToggle.jsx (the switch it presses),
 *           i18n/languages.js (its words, each in its own language).
 * History:  MEH-4821 (creation)
 */
import { useLocale } from "next-intl";
import { X } from "@phosphor-icons/react/ssr";
import { LANGUAGES, LOCALES } from "@/i18n/languages";
import LanguageToggle from "@/components/LanguageToggle";
import IconButton from "@/components/ui/IconButton";

const KEY = "meh_language_offer";

function hideOffer() {
  document.documentElement.removeAttribute("data-offer-language");
  // /map fits its height to what is above it, and measures again on a resize.
  window.dispatchEvent(new Event("resize"));
  try {
    window.localStorage.setItem(KEY, "closed");
  } catch {
    // Storage is off: closed for this visit.
  }
}

export default function LanguageOffer() {
  const locale = useLocale();
  return LOCALES.filter((code) => code !== locale).map((code) => (
    <div
      key={code}
      data-language-offer={code}
      data-nosnippet=""
      data-testid="language-offer"
      lang={code}
      dir={LANGUAGES[code].dir}
      className="items-center justify-between gap-2 border-b border-border bg-surface ps-4 pe-1 text-text print:hidden"
    >
      <LanguageToggle to={code} variant="bare" className="flex min-h-touch min-w-0 flex-1 items-center gap-2.5 text-start text-base font-medium focus-ring [&>svg]:shrink-0">
        <span className="underline underline-offset-4">{LANGUAGES[code].readHere}</span>
      </LanguageToggle>
      <IconButton label={LANGUAGES[code].hide} onClick={hideOffer} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-background">
        <X size={18} aria-hidden="true" />
      </IconButton>
    </div>
  ));
}
