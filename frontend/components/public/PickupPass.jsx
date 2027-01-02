// @ts-check

/**
 * Module:   PickupPass
 * Purpose:  «ההזמנה שלך», the one card a buyer gets after an order, a surprise
 *           bag or a group buy: what happened, when and where, the way there,
 *           the code to say at the counter, and one row of buttons. What only
 *           that kind of order has (price, terms, cancelling) goes in `children`,
 *           under a line.
 * Does NOT: know what was ordered. Each page passes its own words and buttons,
 *           so the card depends on no page. An event or a workshop has no code:
 *           its ticket card (business/EntityTicket.jsx) already holds the
 *           confirmation, the date, the place and the same two buttons.
 * Related:  rescue/RescueConfirmation.jsx · group-buy/GroupBuyMemberPanel.jsx
 * Guard:    scripts/checks/one-owner-per-job.json «pickup-code».
 * History:  MEH-4821 (Sapir 1/1/2027: one card, the large code everywhere).
 */
import { useTranslations } from "next-intl";
import Card from "@/components/ui/Card";

/**
 * @param {{
 *   title?: import("react").ReactNode, when?: import("react").ReactNode, address?: import("react").ReactNode,
 *   nav?: import("react").ReactNode, code?: string | null, codeRef?: import("react").Ref<HTMLParagraphElement>,
 *   actions?: import("react").ReactNode, children?: import("react").ReactNode, boxed?: boolean, testId: string,
 * }} props
 *   boxed   false where the page already stands inside a card
 *   testId  the code is `<testId>-code`
 */
export default function PickupPass({ title, when, address, nav, code, codeRef, actions, children, boxed = true, testId }) {
  const t = useTranslations("order_status");
  const Frame = boxed ? Card : "div";
  return (
    <Frame className="space-y-3" data-testid={testId}>
      {title}
      {(when || address) && (
        <div className="text-text">
          {when}
          {address && <p data-testid={`${testId}-address`}>{address}</p>}
        </div>
      )}
      {nav}
      {code && (
        <div className="border-t border-border pt-3 text-center">
          {/* Digits, so never reversed; read aloud across a counter, so the largest thing on the screen; with large text, never wider than it. */}
          <p
            dir="ltr"
            ref={codeRef}
            data-testid={`${testId}-code`}
            className="font-headline-md text-[min(3.75rem,20vw)] font-bold leading-[1.1] tracking-[0.2em] text-text"
          >
            {code}
          </p>
          <p className="text-sm text-fg-muted" data-testid={`${testId}-say`}>{t("code")}</p>
        </div>
      )}
      {/* By the card's own width, not the screen's: on a computer it is a narrow side card. Two only where both stay on one line. */}
      <div data-action-row="" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-2 empty:hidden">{actions}</div>
      {children && <div className="space-y-2 border-t border-border pt-3 text-sm empty:hidden">{children}</div>}
    </Frame>
  );
}

/** What happened, in the card's first line. @param {{ children: import("react").ReactNode, [key: string]: any }} props */
export function PassTitle({ children, ...rest }) {
  return <p className="font-semibold text-primary" {...rest}>{children}</p>;
}
