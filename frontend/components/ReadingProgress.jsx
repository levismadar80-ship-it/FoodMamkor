// @ts-check
/**
 * Module:   ReadingProgress
 * Purpose:  A thin green line at the top of the screen that grows as the
 *           reader moves through an article (stories, guides, «למה מקומי»).
 * Does NOT: run any JavaScript or listen to scroll. The line is drawn by CSS
 *           scroll-driven animation (`.reading-progress` in app/globals.css),
 *           measured against the <article> it sits in, so it ends where the
 *           article ends and not at the footer. A browser without
 *           `animation-timeline` support or with reduced motion shows nothing.
 *           Not the navigation bar
 *           (components/NavigationProgress.jsx), which sits one layer above it.
 * Related:  app/globals.css «Reading progress» · e2e/flows/67-reading-progress.spec.ts
 * History:  Sapir 07/12/2026, thread «Add small delightful touches to the site».
 */

/** Place as a direct child of the <article> it measures. */
export default function ReadingProgress() {
  return (
    <div
      className="reading-progress fixed top-0 start-0 h-[3px] bg-primary z-reading-progress pointer-events-none"
      aria-hidden="true"
      data-testid="reading-progress"
    />
  );
}
