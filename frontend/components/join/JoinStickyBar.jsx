// @ts-check
"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import BusinessCtaLink from "@/components/BusinessCtaLink";
import { buttonLook } from "@/components/ui/Button";
import { useAuth } from "@/lib/auth-context";
import { INERT_PRESENT } from "@/lib/inert-attr";
import { watchInReach } from "@/lib/watch-in-reach";

/**
 * Module:   JoinStickyBar
 * Purpose:  The /join sticky «פותחים חנות» bar (MEH-2799). It appears only after the
 *           hero CTA has gone under the header and hides again before the closing
 *           band arrives, so exactly one «פותחים חנות» is ever on screen — phone
 *           and desktop.
 * Does NOT: share code with StickyContactBar. That bar is bound to a producer
 *           (per-channel icon + href, WhatsApp beacon, review count, vacation
 *           dimming); this one has a fixed target. The PATTERN is mirrored —
 *           fixed full-width bar, hairline top border, inert while hidden,
 *           safe-area padding, no blur — which #4118's Phase 0 judged the
 *           smaller diff over an extraction.
 * Related:  app/[locale]/producer/[id]/components/StickyContactBar.jsx (the
 *           pattern); lib/inert-attr.js (MEH-2253: the one `inert` value right
 *           in both React runtimes); app/[locale]/join/page.js (the two
 *           markers this observes: [data-join-hero-cta], [data-join-closing]).
 * History:  MEH-2799 (creation) · MEH-4821 27/12 (the line no longer says «החנות
 *           בחינם»: the hero and the benefits say it on the same screen).
 *
 * WHERE IT SITS: on phones the BottomNav pill owns the bottom edge
 * (BottomNav.jsx publishes its height as --bottom-nav-clearance), so the bar
 * rides directly above it; the fallback is the pill's expanded height, as every
 * other consumer of that var uses. From md the pill is hidden and the bar is
 * flush. The z-index is a bare class (z-40), below the pill (1000), the cookie
 * banner (1100) and the chat launcher, and above page content.
 */

// The closing band's own CTA takes over ~90px before the band reaches the viewport.
const CLOSING_LEAD_PX = 90;

// How far above the viewport the closing band still counts as reached. The
// observer reports only a CHANGE: a jump from above the band to below it (End
// key, a footer link) never crosses it, and the bar stayed up over the footer.
const PASSED_REACH_PX = 100000;

// Roles that already have what this bar offers: a producer has a page, an
// admin registers businesses from elsewhere (BusinessCtaLink.jsx swaps or hides
// the CTA for exactly these two).
const NO_BAR_ROLES = new Set(["producer", "admin"]);

export default function JoinStickyBar() {
  const t = useTranslations("join");
  const { user, loading } = useAuth();
  const [heroPassed, setHeroPassed] = useState(false);
  const [closingNear, setClosingNear] = useState(false);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const hero = document.querySelector("[data-join-hero-cta]");
    const closing = document.querySelector("[data-join-closing]");
    /** @type {(() => void)[]} */
    const stops = [];
    if (hero) {
      // Under the header counts as passed (MEH-4821): it can't be pressed there.
      stops.push(
        watchInReach(hero, (inReach, entry, topInset) => setHeroPassed(!inReach && entry.boundingClientRect.top < topInset)),
      );
    }
    if (closing) {
      const io = new IntersectionObserver(
        // Intersecting the viewport grown 90px downward = the band is close;
        // grown upward too, a band already scrolled past still counts.
        (entries) => {
          const entry = entries[entries.length - 1];
          setClosingNear(entry.isIntersecting || entry.boundingClientRect.top < 0);
        },
        { rootMargin: `${PASSED_REACH_PX}px 0px ${CLOSING_LEAD_PX}px 0px`, threshold: 0 },
      );
      io.observe(closing);
      stops.push(() => io.disconnect());
    }
    return () => stops.forEach((stop) => stop());
  }, []);

  const visible = heroPassed && !closingNear;

  // MEH-2799 (Sapir, 07/11, logged in as a business): the bar showed
  // «לוח הבקרה שלי» beside the signup meta line. A join prompt has nothing to
  // say to an owner or an admin, so it is not rendered. After the hooks, so the
  // hook order never changes between renders.
  if (!loading && NO_BAR_ROLES.has(user?.role)) return null;

  return (
    <div
      // Stands on the cookie banner while it is up (the banner floats 8px above
      // the phone navigation bar); without it the button was under the banner.
      data-testid="join-sticky-bar"
      data-visible={visible ? "true" : "false"}
      // MEH-3080: the phone chat launcher steps aside while the bar is shown.
      data-chat-hide={visible ? "" : undefined}
      data-bottom-bar=""
      className={`vv-pin fixed inset-x-0 z-40 border-t border-border bg-background bottom-[calc(var(--bottom-nav-clearance,calc(4.5rem+env(safe-area-inset-bottom,0px)))+var(--cookie-banner-h,0px)+min(8px,var(--cookie-banner-h,0px)))] md:bottom-[var(--cookie-banner-h,0px)] md:pb-[env(safe-area-inset-bottom,0px)] transition-[opacity,transform,visibility] duration-fast ease-quart motion-reduce:transition-none ${
        visible ? "visible translate-y-0 opacity-100" : "invisible pointer-events-none translate-y-4 opacity-0"
      }`}
      // MEH-1333 / MEH-2253: hidden = out of the tab order and the a11y tree.
      inert={!visible ? INERT_PRESENT : undefined}
    >
      {/* From md up the group sits at the START and stops well short of the
          bottom-END corner, which the back-to-top button uses. */}
      <div
        data-testid="join-sticky-content"
        className="mx-auto flex max-w-5xl flex-wrap items-center justify-start gap-3 px-4 py-3 sm:px-6 md:gap-5"
      >
        <BusinessCtaLink
          href="/register/producer"
          trackPlacement="join-sticky"
          data-testid="join-sticky-cta"
          className={`${buttonLook("primary", "md")} shrink-0`}
        >
          {t("cta")}
        </BusinessCtaLink>
        {/* Beside large text the button leaves no room for a word: the line goes under it. */}
        <p className="min-w-0 grow basis-28 text-sm text-fg-muted">{t("sticky_line")}</p>
      </div>
    </div>
  );
}
