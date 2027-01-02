// @ts-check
"use client";
/**
 * Module:   EntityTicket
 * Purpose:  The rest of the white card that EntityHead opens (an event, a
 *           workshop, a surprise bag, a group buy): short facts, and after a
 *           dashed line, like a ticket's stub, the price beside the one green
 *           button and a row of small actions. On a phone it continues the head
 *           as one card; from lg it is the side card.
 * Does NOT: decide whether there is something to press (the page does), or
 *           draw the title and the business row (EntityHead).
 * Related:  components/business/EntityHead.jsx (`joined`) ·
 *           components/RegistrationCta.jsx (fills the stub of an event and a
 *           workshop) · docs/DESIGN.md «The card of one thing»
 * History:  MEH-4821 (Sapir 1/1/2027: one card, like a business card).
 */
import ExternalLink from "@/components/ui/ExternalLink";
import { LABEL, surfaceLook } from "@/components/ui/surface-look";
import Pressable from "@/components/ui/Pressable";
import { SIDE_CARD_STICKY } from "@/components/ui/side-card";
import WindowButton from "@/components/WindowButton";

/**
 * The box. `className` places it in the page's own grid.
 * @param {{ testId: string, className?: string, children: import("react").ReactNode }} props
 */
export default function EntityTicket({ testId, className = "", children }) {
  return (
    <aside className={`lg:col-start-2 lg:row-start-1 ${SIDE_CARD_STICKY} ${className}`.trim()}>
      <div
        data-testid={testId}
        data-entity-ticket=""
        className="border border-border bg-surface max-lg:rounded-b-xl max-lg:border-t-0 max-lg:shadow-sm lg:rounded-lg lg:shadow-lg"
      >
        {children}
      </div>
    </aside>
  );
}

/** What comes before every fact: cancelled, over, your reservation was released. */
export function TicketNotices({ children }) {
  return <div className="grid gap-3 px-4 pb-4 lg:pb-0 lg:pt-4">{children}</div>;
}

/** The fact lines, in the order a visitor asks: when, where, what else. */
export function TicketFacts({ children }) {
  return <div className="grid gap-1 px-4 pb-4 lg:pt-4">{children}</div>;
}

/**
 * One fact with its icon. The icon stays beside the first line when it wraps.
 * @param {{ icon: any, testId?: string, children: import("react").ReactNode }} props
 */
export function TicketFact({ icon: Icon, testId, children }) {
  return (
    <div className="flex items-start gap-2.5 py-0.5 text-base text-text" data-testid={testId}>
      <span className="flex h-[1lh] shrink-0 items-center"><Icon size={20} className="text-accent" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

/** The day in the card's first line: «יום חמישי, 7 בינואר». @type {Intl.DateTimeFormatOptions} */
export const TICKET_DATE_OPTIONS = { weekday: "long", day: "numeric", month: "long" };

/** «היום» / «מחר» beside the date. */
export function TicketWhen({ testId, children }) {
  return <span data-testid={testId} className={`${surfaceLook("white", "round", "none")} ${LABEL.sm} ms-2 text-accent`}>{children}</span>;
}

// The half circle cut from each side: the page's own colour, over the card's edge.
const NOTCH = "absolute -top-[13px] h-6 w-3 border border-accent/35 bg-background";

/**
 * Everything after the dashed line.
 * @param {{ price?: import("react").ReactNode, priceIsText?: boolean, note?: import("react").ReactNode, status?: import("react").ReactNode,
 *   action?: import("react").ReactNode, under?: import("react").ReactNode, actions?: import("react").ReactNode[], priceTestId?: string }} props
 *   priceIsText  words («כניסה חופשית») are smaller than a number
 *   status       why there is no button, or what kind of button it is
 *   under        what belongs to the button: a line, the open form, the answer
 */
export function TicketStub({ price = null, priceIsText = false, note = null, status = null, action = null, under = null, actions = [], priceTestId }) {
  const shown = actions.filter(Boolean);
  return (
    <div className="relative border-t-2 border-dashed border-accent/50" data-testid="ticket-stub" data-chat-hide={action ? "" : undefined}>
      <span aria-hidden="true" className={`${NOTCH} -start-px rounded-e-full border-s-0`} />
      <span aria-hidden="true" className={`${NOTCH} -end-px rounded-s-full border-e-0`} />
      {/* The price takes the free room; a button too wide for the row goes under it, at full width. */}
      <div className="flex flex-wrap items-center gap-3 px-4 py-4">
        <div className="min-w-0 flex-[999_1_6rem]">
          {price && (
            <p className={`font-bold leading-tight text-text ${priceIsText ? "text-lg" : "text-2xl numeric"}`} data-testid={priceTestId}>{price}</p>
          )}
          {note && <div className="mt-0.5 text-sm text-fg-muted">{note}</div>}
          {status && <div className="mt-0.5 text-sm font-semibold text-text">{status}</div>}
        </div>
        {action && <div className="flex-[1_0_auto] max-w-full">{action}</div>}
      </div>
      {under && <div className="space-y-3 px-4 pb-4">{under}</div>}
      {shown.length > 0 && (
        <div className="flex border-t border-border px-2 py-1.5" data-testid="ticket-actions">{shown}</div>
      )}
    </div>
  );
}

const ACTION = "flex min-h-[48px] flex-1 flex-col items-center justify-center gap-1 rounded-md text-xs font-medium text-primary transition hover:bg-green-50 focus-ring";

/**
 * A small action: an icon over one word, in equal columns. A link with `href`.
 * @param {{ icon: any, label: string, href?: string, newTab?: boolean, onClick?: (e?: any) => void, testId?: string, [key: string]: any }} props
 */
export function TicketAction({ icon: Icon, label, href, newTab = false, testId, ...rest }) {
  const body = <><Icon size={24} aria-hidden="true" /><span>{label}</span></>;
  if (href) return <ExternalLink href={href} newTab={newTab} className={ACTION} data-testid={testId} {...rest}>{body}</ExternalLink>;
  return <Pressable className={ACTION} data-testid={testId} {...rest}>{body}</Pressable>;
}

/**
 * A small action that opens a short window.
 * @param {{ icon: any, label: string, title?: string, onOpen?: () => void, testId: string, children: import("react").ReactNode }} props
 */
export function TicketWindowAction({ icon, label, title = label, onOpen, testId, children }) {
  return (
    <WindowButton
      title={title}
      testId={testId}
      onOpen={onOpen}
      trigger={({ "data-testid": id, ...press }) => <TicketAction icon={icon} label={label} testId={id} {...press} />}
    >
      {children}
    </WindowButton>
  );
}
