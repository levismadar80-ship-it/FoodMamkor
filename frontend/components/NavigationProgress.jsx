// @ts-check
"use client";

/**
 * Module:   NavigationProgress
 * Purpose:  A thin bar along the top of the window from the moment a
 *           navigation to another page starts until that page is on screen.
 * Why:      MEH-2109 removed the route loading.js files, so the page itself is
 *           in the server HTML (assistants and readers without JavaScript saw
 *           only the loader). Without a loader, Next keeps the old page on
 *           screen until the new one arrives, and a slow connection would get
 *           no sign that the tap worked. A top bar is what GitHub, YouTube and
 *           Medium show in the same case.
 * Does NOT: decide what counts as a navigation — lib/nav-progress.js does,
 *           fed by Next's `onRouterTransitionStart` (instrumentation-client.js),
 *           so a Link, router.push and router.replace all start it, and a
 *           click that a handler cancelled (useUnsavedGuard) never does.
 * Related:  app/[locale]/layout.js (mounted once) · app/globals.css
 *           (`.nav-progress`, the growth and the reduced-motion form).
 * History:  MEH-2109; MEH-4467 (focus moves to the new page on arrival).
 */
import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useSlowLoading } from "@/lib/slow-loading"; // MEH-4316
import { focusNewPage } from "@/lib/focus-new-page";
import { navigationSettled, pendingTarget, serverPendingTarget, subscribeNavProgress } from "@/lib/nav-progress";

// A navigation that never commits (a server error, a redirect elsewhere) must
// not leave the bar on screen.
const GIVE_UP_MS = 10000;

export default function NavigationProgress() {
  const t = useTranslations("a11y");
  const pathname = usePathname();
  const target = useSyncExternalStore(subscribeNavProgress, pendingTarget, serverPendingTarget);
  const active = target !== null && target !== pathname;
  const ref = useSlowLoading(active);

  // Arrived (or the router ended up elsewhere and the page changed anyway):
  // forget the target, so Back to the old page does not show the bar again.
  // A pending target here means a link or a push brought her (never Back, never
  // the first load), so the new page also gets the focus.
  useEffect(() => {
    if (pendingTarget() !== null) focusNewPage();
    navigationSettled();
  }, [pathname]);

  useEffect(() => {
    if (!active) return undefined;
    const timer = setTimeout(navigationSettled, GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [active]);

  if (!active) return null;
  return (
    <div
      ref={ref}
      className="nav-progress fixed top-0 start-0 h-[3px] bg-primary z-nav-progress pointer-events-none"
      role="progressbar"
      aria-label={t("loading")}
      data-testid="nav-progress"
    />
  );
}
