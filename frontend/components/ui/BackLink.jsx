// @ts-check
"use client";

// MEH-2728: a client component so a SERVER page can render it too
// (rescue/page.js). Phosphor icons read React context, which a server
// component has no access to — the build failed with "createContext is not a
// function" before this line.
import { Link } from "@/i18n/navigation";
import { ArrowRight } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";
import { OVERLAY_ICON_BUTTON, OVERLAY_ICON_FACE, OVERLAY_ICON_SIZE } from "@/components/ui/overlay-icon-button";

/**
 * Module:   BackLink
 * Purpose:  One owner for every "back to X" link of the site, so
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

// Below lg the arrow shares its line with the bare heart, share and bell, so it
// drops the face too: a white circle beside them read as the gallery's «next»
// (visual review, 22/12). White on a photo (its top is darkened below lg), the
// text ink on the masthead with no photo. From lg up nothing sits beside it and
// the photo is not darkened, so the face stays.
const BARE_BELOW_LG =
  "max-lg:bg-transparent max-lg:shadow-none max-lg:ring-0 max-lg:group-hover/ovl:bg-transparent max-lg:group-focus-visible/ovl:ring-2 max-lg:[[data-business-actions=photo]_&]:text-white max-lg:[[data-business-actions=photo]_&]:group-focus-visible/ovl:ring-gold-on-dark";

/**
 * @param {{ href?: string, onClick?: () => void, disabled?: boolean, label: import("react").ReactNode, tone?: "default", variant?: "text" | "overlay", className?: string, "data-testid"?: string }} props
 *   `onClick` instead of `href`: the step back stays on the page (the edit
 *   hub, which keeps unsaved work mounted), so it is a button, and looks the same.
 *   variant "overlay" (Sapir 22/12): the arrow alone, bare like the heart
 *   and share beside it on a phone, in the round white face of
 *   `overlay-icon-button.js` from lg up;
 *   `label` becomes its accessible name, so it must be a string there. The
 *   business page's «חזרה למפה» sits on the photo's start corner this way
 *   instead of taking a row of its own.
 */
export default function BackLink({ href, onClick, disabled, label, tone = "default", variant = "text", className = "", "data-testid": testId }) {
  if (variant === "overlay" && href) {
    return (
      <Link
        href={href}
        data-testid={testId}
        aria-label={typeof label === "string" ? label : undefined}
        className={`${OVERLAY_ICON_BUTTON} ${className}`}
      >
        <span className={`${OVERLAY_ICON_FACE} text-text ${BARE_BELOW_LG}`}>
          <ArrowRight size={OVERLAY_ICON_SIZE} weight="bold" aria-hidden="true" className="ltr:rotate-180 max-lg:size-[22px]" />
        </span>
      </Link>
    );
  }
  const look = `tap-area inline-flex items-center gap-1 text-sm rounded-sm focus-visible:outline-none focus-visible:ring-2 ${TONES[tone] ?? TONES.default} ${className}`;
  const inside = (
    <>
      <ArrowRight size={16} weight="bold" aria-hidden="true" className="ltr:rotate-180" />
      {label}
    </>
  );
  if (!href) return <Pressable onClick={onClick} disabled={disabled} data-testid={testId} className={look}>{inside}</Pressable>;
  return <Link href={href} data-testid={testId} className={look}>{inside}</Link>;
}
