// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
// MEH-2578: locale-aware Link — the banner shows on every page for a first
// visit, and next/link dropped the /en prefix on its /privacy link.
import { Link } from "@/i18n/navigation";
import Button from "@/components/ui/Button";
// MEH-2850: every Link element in the site chrome carries prefetch={false}. The
// chrome is on screen on EVERY page, and since #4260 its targets (/, /about,
// /privacy, /login, /register) are static, so Next prefetches them IN FULL —
// their page JS plus the shared [locale] layout payload (~56 KB gz, mostly the
// messages the page already has). Measured 10/11: +121 KB JS on /map and
// +137 KB on /events after load, gone when only those prefetches are blocked.
// Navigation still works; it fetches on tap. Guarded by ChromePrefetchGuard.test.js.
import { useTranslations } from "next-intl";
import {
  COOKIE_SETTINGS_EVENT,
  hasCookieConsent,
  hasFullCookieConsent,
  setCookieConsent,
} from "@/lib/cookie-consent";
import { COOKIE_BANNER_HEIGHT_SCRIPT } from "@/lib/cookie-banner-height-inline";
import { useHydrated, useStoredValue } from "@/lib/use-client-store";
import { currentOpener } from "@/lib/opener";

/**
 * Cookie consent — compact bottom bar.
 * Mobile: sits ABOVE the floating BottomNav pill — bottom offset is DERIVED
 *   from the `--bottom-nav-clearance` CSS var BottomNav publishes (MEH-1950;
 *   live pill clearance incl. safe-area) + an 8px gap, falling back to the
 *   static expanded geometry (safe-area + 72px) where no pill renders. Never
 *   hardcode the pill height here — that magic-number twin is what MEH-1950
 *   removed. MEH-3080 (Sapir 23/12): text and answers share one row at every
 *   width, so the notice covers less (390px: 93px tall → 61px); below ~350px,
 *   with longer words or large text, the answers wrap, never clip.
 * Desktop: bottom-0. localStorage key: "cookieConsent" ("all" | "essential").
 * MEH-4308: light surface-card band (it was bg-primary-dark, a dark strip over
 *   the light site, like the old account sheet); both answers keep equal weight.
 * MEH-850: publishes its live rendered height to the `--cookie-banner-h` CSS var
 *   on <html> (ResizeObserver) so the chat FAB self-clears it via calc(); the var
 *   is removed on dismiss/unmount (FAB then falls back to clearing just the pill).
 *   The chat FAB reads that var instead of the old fixed-px guess. NOTE the
 *   "cookie-consent" CustomEvent still fires on accept — ClarityScript.jsx
 *   depends on it to activate analytics on consent.
 * MEH-4821: `onRequestOnly` (the 404 page) keeps the bar away until the footer's
 *   «הגדרות עוגיות» asks for it; without the bar that button did nothing there.
 *
 * @param {{ onRequestOnly?: boolean }} props
 */
export default function CookieBanner({ onRequestOnly = false }) {
  const t = useTranslations("modals.cookie_banner");
  // MEH-2233: rendered in the server HTML (visible until the effect below
  // reads localStorage), so its text paints with the page instead of after
  // hydration, where it was the /map LCP at 6.4s. A visitor who already
  // answered never sees it: lib/prehydration-flags-inline.js marks <html>
  // before the first paint and app/globals.css hides the pre-mount copy.
  // MEH-4467: the stored answer and "mounted" are store reads (server and
  // hydration: no answer, not mounted). `shown` is the visitor's own action
  // on this page (answered → false, footer link → true); null follows storage.
  const answered = useStoredValue(hasCookieConsent, false);
  const mounted = useHydrated();
  const [shown, setVisible] = useState(/** @type {boolean | null} */ (null));
  const visible = shown ?? (!onRequestOnly && !answered);
  const bannerRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const openerRef = useRef(/** @type {Element | null} */ (null));

  useEffect(() => {
    // MEH-3196: the footer's «הגדרות עוגיות» re-opens the banner.
    const reopen = () => {
      // The bar opens far from the footer link that asked for it, so focus
      // goes to it, and back to that link once she has answered.
      openerRef.current = currentOpener();
      setVisible(true);
      requestAnimationFrame(() => bannerRef.current?.focus({ preventScroll: true }));
    };
    window.addEventListener(COOKIE_SETTINGS_EVENT, reopen);
    return () => window.removeEventListener(COOKIE_SETTINGS_EVENT, reopen);
  }, []);

  // MEH-850: publish the banner's live height to a CSS var so the chat FAB's
  // calc() self-clears it; remove the var when hidden/unmounted so the FAB falls
  // back to clearing just the pill. ResizeObserver covers wrap/height changes.
  useEffect(() => {
    const root = document.documentElement;
    const el = bannerRef.current;
    if (!visible || !el) {
      root.style.removeProperty("--cookie-banner-h");
      return;
    }
    const publish = () =>
      root.style.setProperty("--cookie-banner-h", `${el.offsetHeight}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--cookie-banner-h");
    };
  }, [visible]);

  const accept = (mode) => {
    // setCookieConsent also fires the "cookie-consent" event. Still required:
    // ClarityScript.jsx listens for it to activate analytics on consent (the
    // home location banner did too until MEH-3080 removed it). MEH-850 only moved
    // the chat-FAB *positioning* off this event onto the --cookie-banner-h var.
    // MEH-3196: analytics, Clarity and session replay attach once and cannot
    // be detached in place. Withdrawing "all" therefore reloads the page, so
    // the next load starts with only the essential cookies.
    const withdrawing = mode === "essential" && hasFullCookieConsent();
    setCookieConsent(mode);
    setVisible(false);
    if (openerRef.current instanceof HTMLElement) openerRef.current.focus({ preventScroll: true });
    openerRef.current = null;
    if (withdrawing) window.location.reload();
  };

  if (!visible) return null;

  return (
    <>
    <div
      ref={bannerRef}
      className="cookie-banner vv-pin print:hidden fixed bottom-[calc(var(--bottom-nav-clearance,calc(env(safe-area-inset-bottom)+72px))+8px)] md:bottom-0 inset-x-0 z-cookie-banner bg-surface-card text-text border-t border-border shadow-[0_-2px_12px_rgba(0,0,0,0.15)]"
      role="region"
      tabIndex={-1}
      data-testid="cookie-banner"
      // MEH-3076: while the banner is up, the phone chat launcher steps aside
      // (the MEH-2835 mechanism) instead of stacking over the page above it.
      data-chat-hide=""
      data-prehydration={mounted ? undefined : ""}
      // Not drawn until its last child is parsed (globals.css [data-parse-whole]).
      data-parse-whole=""
      aria-label={t("aria_label")}
    >
      <div data-testid="cookie-row" className="max-w-7xl mx-auto px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <p data-testid="cookie-text" className="flex-1 min-w-[8.5rem] text-xs md:text-sm text-text">
          {t.rich("message", {
            link: (chunks) => (
              <Link prefetch={false} href="/privacy" className="text-link text-primary hover:text-primary-dark focus-ring rounded-sm">
                {chunks}
              </Link>
            ),
          })}
        </p>
        <div data-testid="cookie-answers" className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
          {/* One look for both: a filled «accept» pushes to it (Sapir 30/12/2026, MEH-4467). */}
          <Button
            variant="outlined"
            size="sm"
            onClick={() => accept("all")}
            data-testid="cookie-accept-all"
            className="!text-xs whitespace-nowrap"
          >
            {t("accept_all")}
          </Button>
          <Button
            variant="outlined"
            size="sm"
            onClick={() => accept("essential")}
            data-testid="cookie-essential-only"
            className="!text-xs whitespace-nowrap"
          >
            {t("essential_only")}
          </Button>
        </div>
      </div>
      <span data-parse-end="" hidden />
    </div>
    {/* MEH-3820: the server-HTML copy publishes its own height before the first
        paint, so /map reserves the banner's strip from the start instead of
        shrinking the map ~5 s in on a slow phone, when the effect above runs.
        Rendered only until mount (server + hydration render alike). */}
    {!mounted && <script dangerouslySetInnerHTML={{ __html: COOKIE_BANNER_HEIGHT_SCRIPT }} />}
    </>
  );
}
