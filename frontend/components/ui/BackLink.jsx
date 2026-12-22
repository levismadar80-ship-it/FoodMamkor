// @ts-check
"use client";

// MEH-2728: a client component so a SERVER page can render it too
// (rescue/page.js). Phosphor icons read React context, which a server
// component has no access to — the build failed with "createContext is not a
// function" before this line.
import { Link } from "@/i18n/navigation";
import { ArrowRight } from "@phosphor-icons/react";
import { OVERLAY_ICON_BUTTON, OVERLAY_ICON_FACE, OVERLAY_ICON_SIZE } from "@/components/ui/overlay-icon-button";

/**
 * Module:   BackLink
 * Purpose:  One owner for every "back to X" link in the producer dashboard, so
 *           the arrow direction, icon and spacing can't drift per page.
 * Does NOT: decide the back target or own the label copy — both are the
 *           caller's (`href` / `label`), because the correct target depends on
 *           the page's entry point (see the MEH-999 Phase-0 mapping).
 * Related:  components/ui/index.js (barrel export);
 *           app/[locale]/producer/dashboard/tools/page.js (the hub most
 *           sub-pages return to).
 * History:  MEH-999 (creation) — before this, six pages hand-rolled the link
 *           with three different targets, two different labels, and a text
 *           arrow baked into the translation string that pointed the wrong way
 *           in one locale or the other.
 *
 * Arrow direction: the glyph must point "back" in BOTH directions. ArrowRight
 * points at the physical right unrotated, which IS "back" in he/RTL (the
 * inline start). In en/LTR back is the physical left, so `ltr:rotate-180`
 * flips it there and only there. This is the mirror of the MEH-990 / MEH-938
 * `rtl:rotate-180` FORWARD-indicator convention (EventsClient.jsx:318) — same
 * one-icon idiom, opposite direction, because this link goes backwards.
 *
 * The arrow lives here as an icon, never as a "←"/"→" character inside a
 * translation value: a text arrow is a fixed glyph that cannot flip per locale,
 * which is exactly how the pre-MEH-999 keys ended up pointing the wrong way.
 */
// MEH-3060: every back link on the site is this component (BackLinkGuard
// test). `className` carries layout only. MEH-4318 removed `tone="onDark"`:
// its one caller, the admin sidebar, is light now.
const TONES = {
  default: "text-primary hover:underline focus-visible:ring-primary",
};

/**
 * @param {{ href: string, label: import("react").ReactNode, tone?: "default", variant?: "text" | "overlay", className?: string, "data-testid"?: string }} props
 *   variant "overlay" (Sapir 22/12): the arrow alone in the round white
 *   face of `overlay-icon-button.js` (the business page's heart and share are
 *   bare icons there; the way back keeps the face, as Airbnb's does);
 *   `label` becomes its accessible name, so it must be a string there. The
 *   business page's «חזרה למפה» sits on the photo's start corner this way
 *   instead of taking a row of its own.
 */
export default function BackLink({ href, label, tone = "default", variant = "text", className = "", "data-testid": testId }) {
  if (variant === "overlay") {
    return (
      <Link
        href={href}
        data-testid={testId}
        aria-label={typeof label === "string" ? label : undefined}
        className={`${OVERLAY_ICON_BUTTON} ${className}`}
      >
        <span className={`${OVERLAY_ICON_FACE} text-text`}>
          <ArrowRight size={OVERLAY_ICON_SIZE} weight="bold" aria-hidden="true" className="ltr:rotate-180" />
        </span>
      </Link>
    );
  }
  return (
    <Link
      href={href}
      data-testid={testId}
      className={`tap-area inline-flex items-center gap-1 text-sm rounded-sm focus-visible:outline-none focus-visible:ring-2 ${TONES[tone] ?? TONES.default} ${className}`}
    >
      <ArrowRight size={16} weight="bold" aria-hidden="true" className="ltr:rotate-180" />
      {label}
    </Link>
  );
}
