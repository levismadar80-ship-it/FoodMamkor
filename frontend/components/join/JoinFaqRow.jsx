// @ts-check
/**
 * Module:   JoinFaqRow
 * Purpose:  One closed question of the FAQ lists on /join and /join/instagram.
 * Touches:  nothing: a native <details>.
 * Does NOT: own any words, or the FAQ on /about/for-businesses.
 * Related:  app/[locale]/join/page.js · app/[locale]/join/instagram/page.js
 * History:  MEH-4574 (moved here from join/page.js on its second use, 24/12/2026).
 */
import { CaretDown } from "@phosphor-icons/react/ssr";

/**
 * One closed row of the FAQ list. Native <details>: keyboard, screen reader and
 * no-JS for free. REUSES: app/[locale]/about/for-businesses/page.js:183
 * @param {{ title: string, testId: string, open?: boolean, children: import("react").ReactNode }} props
 */
export default function JoinFaqRow({ title, testId, open = false, children }) {
  return (
    <details data-testid={testId} open={open || undefined} className="group rounded-lg border border-border bg-surface-card">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-4 rounded-lg px-5 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        <h3 className="font-headline-md text-lg font-bold text-text">{title}</h3>
        <CaretDown
          aria-hidden="true"
          size={20}
          className="mt-1 shrink-0 text-primary transition-transform motion-reduce:transition-none group-open:rotate-180"
        />
      </summary>
      <div className="px-5 pb-5">{children}</div>
    </details>
  );
}
