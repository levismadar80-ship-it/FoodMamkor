// @ts-check
"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowUp } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useMediaQuery } from "@/lib/use-client-store";
import FloatingShape, { FLOATING_ICON } from "@/components/ui/FloatingShadow";
import IconButton from "@/components/ui/IconButton";
import { scrollBehavior } from "@/lib/reduced-motion";

/**
 * Module:   BackToTop
 * Purpose:  Floating "back to top" button for long scrolling pages (home +
 *           /producers). Hidden on load; appears once the user has scrolled
 *           past two viewport heights and is scrolling back up (hidden while
 *           she reads on downward, so it never sits on the text she reads);
 *           a tap smooth-scrolls back to the top.
 * Touches:  window scroll position only — no API, no storage, no analytics.
 * Does NOT: mount globally. It is opted in per-page (page.js, ProducersClient)
 *           so it never appears on /map or short routes. There is no "scroll
 *           down" / "show less" twin — top-ward only (MEH-1309 scope).
 * Related:  frontend/components/ChatWidget.jsx (the bottom-END chat FAB this
 *           button stacks ABOVE — same `--cookie-banner-h` clearance pattern,
 *           MEH-850); .claude/rules/rtl.md "Floating-elements corner ownership".
 * History:  MEH-1309 (creation); 22/12/2026 (shown on the way up only, Sapir's
 *           decision card on the home «היכרות» band, where it covered a line).
 */

// Appear only after the user has scrolled past this many viewport heights — deep
// enough that a jump-to-top is genuinely useful, not on a casual first scroll.
const REVEAL_VIEWPORTS = 2;
// 22/12/2026: scrolling down hides it, scrolling up shows it (Chrome's and
// Safari's own toolbars on a phone do the same). A move smaller than this is
// jitter and changes nothing. A jump of a whole screen or more in one frame
// is the browser restoring a page on Back (MEH-3983), not a reader moving
// down, so it does not hide the button.
const DIRECTION_SLOP_PX = 6;

// Vertical clearance so the button stacks ABOVE the chat FAB rather than
// contending for the same bottom-END corner (rtl.md corner-ownership rule).
// Mobile mirrors ChatWidget's own calc — safe-area + pill-clearance(88px) +
// the live cookie-banner height — then adds the FAB's own height + a gap (60px)
// to sit just above it. Desktop mirrors the FAB's 24px bottom + 60px, and
// both ride above the cookie banner while it is up (MEH-4282).
// MEH-2148: derived, mirroring ChatWidget's own calc term for term. The +60px
// (the FAB's height plus a gap) is this component's own and stays literal --
// it is a stacking offset above the FAB, not a copy of the nav geometry.
// MEH-4821: a phone has no floating chat button any more, so that var is
// always absent and the button takes the corner itself. What follows is why the
// term exists; it goes away with the var.
// MEH-2835: the +60px applies only while the chat launcher is on screen —
// ChatWidget publishes --chat-fab-clearance (64px = its 48px + 16px gap) then.
// When the launcher is away (desktop-only pages, an open panel, a form page),
// the var is absent → 0, and this button takes the launcher's own slot instead
// of floating 60px above nothing. max(... − 4px, 0px) turns 64 → 60, 0 → 0.
// MEH-4697: the home page's «הזמנה פעילה» bar publishes
// --active-order-bar-clearance (its height + 12px) while shown; on a phone the
// button stacks above it rather than covering its «לפרטים». Absent → 0.
const BOTTOM_MOBILE =
  `calc(var(--bottom-nav-clearance, calc(4.5rem + env(safe-area-inset-bottom, 0px))) + 16px + var(--cookie-banner-h, 0px) + max(var(--chat-fab-clearance, 0px) - 4px, 0px) + var(--active-order-bar-clearance, 0px))`;
const BOTTOM_DESKTOP = "calc(84px + var(--cookie-banner-h, 0px))";

export default function BackToTop() {
  const t = useTranslations("a11y");
  const [visible, setVisible] = useState(false);
  // MEH-4467: a store read, not an effect that sets state after mount.
  const isDesktop = useMediaQuery("(min-width: 768px)") === true;

  // Desktop vs mobile — drives the bottom offset (same md breakpoint as
  // ChatWidget so the two FABs share a clearance model): isDesktop above.

  // rAF-throttled scroll listener — one state write per frame at most.
  // MEH-3983: a change is committed inside the frame that read the scroll
  // (flushSync), not a React render later. The button is mounted per page
  // (home, /producers) and kept in an <Activity> while hidden, so this effect
  // re-runs when the list is shown again: on Back the browser restores the
  // list mid-page and the button appeared one or more frames after it.
  // The mount read always writes state: the kept state may be stale from the
  // last time the page was shown.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let ticking = false;
    let frame = 0;
    let shown = false;
    let lastY = window.scrollY;
    let goingUp = true;
    const readDirection = () => {
      const y = window.scrollY;
      const delta = y - lastY;
      // Measured from the last place a direction was decided, not the last
      // frame: a slow scroll moves under the slop every frame (PR 7174 review).
      if (Math.abs(delta) <= DIRECTION_SLOP_PX) return;
      lastY = y;
      if (delta < -DIRECTION_SLOP_PX) goingUp = true;
      else if (delta > DIRECTION_SLOP_PX && delta < window.innerHeight) goingUp = false;
    };
    // `inFrame`: flushSync only from the animation frame, never inside this effect.
    const apply = (inFrame) => {
      if (inFrame) readDirection();
      const next = goingUp && window.scrollY > window.innerHeight * REVEAL_VIEWPORTS;
      if (inFrame && next === shown) return;
      shown = next;
      if (inFrame) flushSync(() => setVisible(next));
      else setVisible(next);
    };
    const update = () => {
      ticking = false;
      apply(true);
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        frame = window.requestAnimationFrame(update);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    apply(false); // initial state on mount
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  // MEH-2417: step aside while the page footer is on screen. At the very end
  // of the page the fixed button sat on top of the footer's utility links
  // ("צרו קשר" was untappable at 375) — and a reader who has reached the
  // footer is already at the end, where the jump is least needed.
  const [footerInView, setFooterInView] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.IntersectionObserver === "undefined") return;
    // The SITE footer, not the first <footer> in the document: article and
    // guide pages render their own <footer> earlier in DOM order.
    const footer = document.querySelector("footer[data-site-footer]");
    if (!footer) return;
    const io = new window.IntersectionObserver((entries) => setFooterInView(Boolean(entries.at(-1)?.isIntersecting)));
    io.observe(footer);
    return () => {
      io.disconnect();
      setFooterInView(false);
    };
  }, []);

  if (!visible || footerInView) return null;

  const handleClick = () => {
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  };

  return (
    <FloatingShape as={IconButton} position="fixed"
      type="button"
      look="floating"
      onClick={handleClick}
      label={t("back_to_top")}
      data-testid="back-to-top"
      className="group vv-pin end-4 z-back-to-top flex items-center justify-center w-12 h-12 text-primary max-md:text-fg-muted md:bg-background md:border md:border-border md:shadow-lg md:hover:bg-green-50 md:transition-colors focus-ring"
      style={{ bottom: isDesktop ? BOTTOM_DESKTOP : BOTTOM_MOBILE }}
    >
      <ArrowUp size={24} weight="bold" aria-hidden="true" className={FLOATING_ICON} />
    </FloatingShape>
  );
}
