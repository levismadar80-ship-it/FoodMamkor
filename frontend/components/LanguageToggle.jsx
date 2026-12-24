// @ts-check
"use client";

import { Suspense } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Globe } from "@phosphor-icons/react";
import { useRouter, usePathname } from "@/i18n/navigation";
import Pressable from "@/components/ui/Pressable";

/**
 * Module:   LanguageToggle
 * Purpose:  Globe icon button that flips between HE ⇄ EN while preserving
 *           the current pathname AND query params. Replaces the legacy
 *           text-only toggle that lived in Header.jsx mobile drawer
 *           (which dropped query params via `router.replace(pathname)`).
 * Touches:  next-intl router (locale prefix; no locale cookie since
 *           MEH-4280), URL search params (preserved as-is).
 * Does NOT: Remember the choice outside the URL. `localeDetection` is off
 *           (i18n/routing.js), so the `/en` prefix is the locale; an
 *           un-prefixed URL is always Hebrew.
 * Related:  frontend/i18n/routing.js (locales + as-needed prefix),
 *           frontend/i18n/navigation.js (router/pathname exports),
 *           frontend/components/Header.jsx UserMenu (desktop account-menu
 *           row — `variant="bare"`, a menu item, MEH-4315; it left the pill),
 *           frontend/components/Footer.jsx (utility row, every visitor —
 *           `variant="text"`, MEH-4317),
 *           frontend/components/AccountSheet.jsx (mobile menu row —
 *           `variant="bare"`). `variant="default"` (the round chip) has no
 *           caller since MEH-4315.
 * History:  MEH-475 (creation, 2026-05-19; closes the language toggle
 *           UI deliverable of Wave 5);
 *           MEH-1279 (variant="bare" — drops the 36px circle so the toggle
 *           sits flush inside a menu row next to size-19 sibling icons);
 *           MEH-1698 (desktop mount restored — MEH-896 removed it 21/06
 *           "until the EN i18n wave (MEH-472)" and MEH-472 never did, so
 *           /en was a one-way door on desktop for five weeks. This block
 *           also carried two claims that had gone false: robots.txt was
 *           said to hold `Disallow: /en/` — it does not and did not
 *           (frontend/public/robots.txt; flagged stale in
 *           docs/audits/2026-06-13-seo-meta.md:223) — and AccountSheet was
 *           called the sole consumer, which the restore ended);
 *           MEH-3139 (the `localStorage.lang` write left with the old
 *           LanguageProvider shim that was its only reader. That shim
 *           redirected on mount to the saved locale, which also bounced a
 *           visitor off a shared link in the other language).
 *
 * MEH-4315: `role` + `tabIndex` let the desktop account menu make the toggle
 * one of its menu items (APG roving tab stop); `onAfterToggle` closes it.
 *
 * @param {{ variant?: string, className?: string, children?: import("react").ReactNode, role?: string, tabIndex?: number, onAfterToggle?: () => void }} props
 */
function LanguageToggleInner({ variant = "default", className = "", children, role, tabIndex, onAfterToggle }) {
  const t = useTranslations("nav");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();

  const nextLocale = locale === "he" ? "en" : "he";
  const ariaLabel = locale === "he" ? t("lang_switch_to_en") : t("lang_switch_to_he");

  const onToggle = () => {
    // Preserve query params + hash on locale flip. Reading window.location
    // here (event handler) rather than useSearchParams() avoids forcing
    // every page that mounts Header into CSR bailout — the hook variant
    // breaks static prerender for /privacy, /admin/producers, and any
    // other statically generated page that includes the global Header.
    // Suspense-wrapping LanguageToggle at the layout level would also
    // work but is overkill for a value that's only needed at click-time.
    const search = typeof window !== "undefined" ? window.location.search : "";
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    const href = `${pathname}${search}${hash}`;
    router.replace(href, { locale: nextLocale });
    onAfterToggle?.();
  };

  // MEH-1279: `variant="bare"` strips the standalone 36px circle chip so the
  // toggle can live inside a menu row flush with sibling bare icons (size 19),
  // with the caller owning the row layout via `className`. `children` render
  // after the Globe (e.g. AccountSheet's "עב / EN" affordance label), making
  // the whole row a single tap target. The default circular chip is unchanged.
  // MEH-4317 footer row: the target language named in its own script, no
  // glyph — the link reads to the visitor who needs it (W3C / NN/g: name the
  // language, not an icon). The word is the accessible name, and its `lang`
  // lets a screen reader say it in that language's voice.
  const text = variant === "text";
  const bare = variant === "bare";
  const shellCls = bare || text
    ? ""
    : "flex items-center justify-center w-9 h-9 rounded-full hover:bg-black/10 transition focus-visible:ring-2 focus-visible:ring-primary";

  return (
    <Pressable
      type="button"
      role={role}
      tabIndex={tabIndex}
      onClick={onToggle}
      // MEH-4317: the text variant is named by its visible word (WCAG 2.5.3
      // label-in-name — a voice user says «English»), so no aria-label there.
      // The menu rows show their own words (`children`), so the same holds there.
      aria-label={text || children ? undefined : ariaLabel}
      data-testid="language-toggle"
      data-current-locale={locale}
      className={`${shellCls} ${className}`.trim()}
    >
      {text ? (
        <span lang={nextLocale}>
          {t("lang_switch_target_name")}
        </span>
      ) : (
        <Globe size={20} weight="regular" aria-hidden="true" />
      )}
      {children}
    </Pressable>
  );
}


/**
 * The row label both account menus show beside the globe (MEH-4315): each
 * language named in its own script (MEH-1542). These words are the button's
 * name, so a voice user can say what they see (WCAG 2.5.3). One home, so the
 * phone sheet and the desktop menu cannot drift.
 */
export function LanguageNames() {
  return (
    <span className="font-english" dir="ltr">
      <span lang="he">עברית</span> / <span lang="en">English</span>
    </span>
  );
}

// MEH-3987: `useSearchParams` needs a Suspense boundary under cacheComponents.
// Since MEH-4315 the desktop header renders it only inside the open account
// menu, so most pages no longer stream this boundary (spec 52 INLINE_PAGES).
export default function LanguageToggle(props) {
  return (
    <Suspense fallback={null}>
      <LanguageToggleInner {...props} />
    </Suspense>
  );
}
