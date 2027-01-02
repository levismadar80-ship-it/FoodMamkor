// @ts-check
"use client";

import MarkedText from "@/components/ui/MarkedText";
import SeedMark from "@/components/brand/SeedMark";
import { Link } from "@/i18n/navigation";
import ActionRow from "@/components/ui/ActionRow";
import PageTitle from "@/components/ui/PageTitle";
import Pressable from "@/components/ui/Pressable";
import { buttonLook } from "@/components/ui/button-look";
import { uiNames } from "@/components/ui/UiNames";

/**
 * Module:   StatusPage
 * Purpose:  The one layout for "something happened / did not work" pages:
 *           404, an invalid or used claim link, email verification, newsletter
 *           unsubscribe. Before MEH-2567 each had its own icon, card and
 *           alignment (a red X in a white card, a left-aligned title with no
 *           icon, a filled leaf in a card, a bare line leaf). Same rule as
 *           GOV.UK / Shopify Polaris: one status template, the copy varies.
 *
 * Anatomy (the 404's, which was the calmest of the four): line icon in brand
 *           green → optional eyebrow → h1 → one body line → primary action →
 *           optional secondary action. No card: it is a whole page, not a
 *           panel on one.
 *
 * Does NOT: carry copy. Every string arrives from the caller's namespace.
 *
 * Second action (Sapir 1/1/2027, DESIGN.md «Two buttons or a button and a
 *           link»): `secondary` is another answer to the same question, a button
 *           as wide as the first. `exit` is a way out or a side road (home,
 *           contact, another account): a link.
 * Actions:  `primary` / `secondary` / `exit` = { label, href } for a link, or
 *           { label, onClick, disabled?, busy? } for a button (retry, cancel a sign-up; `busy` while its request runs). `testid` passes through.
 *           `danger` on primary: it cancels or stops something, so it is red (button-row rule).
 *           `children` renders between the body and the actions.
 */
const PRIMARY =
  "min-h-touch w-full inline-flex items-center justify-center border border-transparent bg-primary text-white px-6 py-3 rounded-full hover:bg-primary-dark transition font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50";
/** Same box as PRIMARY, in the red of ui/Button «danger». */
const DANGER = `${buttonLook("danger", "lg")} w-full`;
const SECONDARY =
  "min-h-touch w-full inline-flex items-center justify-center border border-transparent quiet-fill text-text px-6 py-3 rounded-full transition font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50";

/** A way out, not a second choice: quiet, so one button leads the page. */
const LINK = "min-h-touch inline-flex items-center justify-center px-4 text-primary font-medium text-link rounded-sm";

function Action({ action, className }) {
  if (!action) return null;
  // The way home leaves the page, so it has the arrow of every other way back.
  const label = action.href === "/" ? <MarkedText mark="back">{action.label}</MarkedText> : action.label;
  if (action.href) {
    return (
      <Link href={action.href} data-testid={action.testid} className={className}>
        {label}
      </Link>
    );
  }
  return (
    <Pressable type="button" onClick={action.onClick} disabled={action.disabled} busy={action.busy} data-testid={action.testid} className={`${className} disabled:opacity-50`}>
      {label}
    </Pressable>
  );
}

// MEH-2833 (seed layer, board 9 v2 option א): pages that used the Leaf as the
// brand mark (404, «not found», a business that left, delivery-waitlist) pass
// icon="seed" and get the whole logo, small — never rotated or recoloured.
const SEED_ICON = "seed";
const SEED_MARK_PX = 76;

/** @param {{ icon?: import("react").ElementType | "seed", eyebrow?: import("react").ReactNode, title?: import("react").ReactNode, body?: import("react").ReactNode, bodyRole?: string, primary?: { label: import("react").ReactNode, href?: string, onClick?: () => void, disabled?: boolean, busy?: boolean, danger?: boolean, testid?: string }, secondary?: { label: import("react").ReactNode, href?: string, onClick?: () => void, busy?: boolean, testid?: string } | null, exit?: { label: import("react").ReactNode, href?: string, onClick?: () => void, busy?: boolean, testid?: string } | null, children?: import("react").ReactNode, testid?: string, stickyActions?: boolean }} props */
export default function StatusPage({
  icon: Icon,
  eyebrow,
  title,
  body,
  bodyRole,
  primary,
  secondary,
  exit,
  children,
  testid,
  stickyActions = false,
}) {
  return (
    // A <div>, not <main>: every caller already sits inside #main-content.
    <div
      className="min-h-[calc(100svh-200px)] flex items-center justify-center px-4 py-16"
      data-testid={testid}
    >
      <div className="text-center max-w-xl w-full" data-testid="status-page">
        {/* The words keep the narrow column; the row of two buttons under them may
            be wider («Find businesses on the map» broke into two lines). */}
        <div className="mx-auto max-w-md">
          {Icon === SEED_ICON ? (
            <SeedMark size={SEED_MARK_PX} className="mx-auto mb-5" />
          ) : (
            Icon && <Icon size={64} className="mx-auto mb-5 text-primary" aria-hidden="true" />
          )}
          {eyebrow && <p className="text-primary font-medium text-sm tracking-widest mb-2">{eyebrow}</p>}
          {title && <PageTitle kind="page" className="mb-3">{title}</PageTitle>}
          {body && title && (
            <p className="text-fg-muted text-lg leading-relaxed text-balance" role={bodyRole}>
              {uiNames(body)}
            </p>
          )}
          {/* MEH-4467: with no title the one sentence is what the page is about,
              so it is the page's heading, and it looks the same as before. */}
          {body && !title && (
            <div role={bodyRole}>
              <p role="heading" aria-level={1} className="text-fg-muted text-lg leading-relaxed">{uiNames(body)}</p>
            </div>
          )}
          {children}
        </div>
        {(primary || secondary) && (
          // MEH-2109: a leftover of the phone's old floating chat button, which
          // stepped aside here (data-chat-hide; there is none since MEH-4821). A status page is short
          // and centred, so its buttons sit where the launcher floats: on the
          // OAuth consent page it covered «לא לאשר» (staging run 13/12).
          // ActionRow: two buttons side by side are one width (button-row rule).
          <ActionRow
            className={`mt-8 gap-3 sm:mx-auto ${
              stickyActions
                ? "max-sm:sticky max-sm:bottom-[calc(var(--bottom-nav-clearance,calc(4.5rem+env(safe-area-inset-bottom,0px)))+var(--cookie-banner-h,0px))] max-sm:bg-background max-sm:py-3"
                : ""
            }`.trim()}
            data-chat-hide=""
          >
            <Action action={primary} className={primary?.danger ? DANGER : PRIMARY} />
            <Action action={secondary} className={SECONDARY} />
          </ActionRow>
        )}
        {exit && (
          <div className={primary || secondary ? "mt-3" : "mt-8"}><Action action={exit} className={LINK} /></div>
        )}
      </div>
    </div>
  );
}
