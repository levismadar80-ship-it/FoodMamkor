// @ts-check
"use client";

/**
 * Module:   GroupBuyJoinAction
 * Purpose:  The join button of a group buy, and on a phone a bar above the
 *           bottom nav while the join form is off screen (MEH-4821: at 375x812
 *           it started at y 940). A tap on the bar brings the card's form into
 *           view and does not join: the quantity and when she pays are written
 *           there, and joining is a commitment (review, 25/12).
 * Does NOT: decide who may join or send the join. GroupBuyDetailClient.jsx
 *           renders it only when there is something to join, and owns both.
 * Related:  components/RegistrationOverlays.jsx (the bar and useInView),
 *           app/[locale]/rescue/[offerId]/RescueOfferAction.jsx and
 *           components/RegistrationCta.jsx (the same bar).
 * History:  MEH-4821 (creation).
 */

import { useMemo, useRef } from "react";
import Button from "@/components/ui/Button";
import { StickyRegistrationBar, useInView } from "@/components/RegistrationOverlays";

/**
 * @param {{ label: string, barLabel: string, disabled: boolean, note: import("react").ReactNode, topRef: import("react").RefObject<HTMLElement | null> }} props topRef: the button of the card at the top of the phone's page
 */
export default function GroupBuyJoinAction({ label, barLabel, disabled, note, topRef }) {
  const buttonRef = useRef(null);
  // The whole form, not the button alone: while its quantity, its total or
  // its terms are on screen the bar would lie on top of them, a second
  // primary action over the first (visual review on #8046, 27/12). Read
  // when the observer attaches, after the form is in the DOM.
  const formRef = useMemo(() => ({
    get current() {
      const el = /** @type {HTMLElement | null} */ (buttonRef.current);
      return el?.closest("form") ?? el;
    },
  }), []);
  const inView = useInView(formRef);
  // One join button on the screen at a time: the bar waits for both answers.
  const topInView = useInView(topRef);
  const showForm = () => {
    // The bar goes once the card's button is on screen, so focus moves there with it.
    const button = buttonRef.current?.querySelector("button");
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: "center" });
  };
  return (
    <>
      <div ref={buttonRef}>
        <Button type="submit" disabled={disabled} variant="primary" size="lg" className="w-full">
          {label}
        </Button>
      </div>
      {inView === false && topInView === false && (
        <StickyRegistrationBar note={note}>
          <Button
            type="button"
            onClick={showForm}
            variant="primary"
            size="lg"
            className="w-full"
            data-testid="group-buy-bar-join"
          >
            {barLabel}
          </Button>
        </StickyRegistrationBar>
      )}
    </>
  );
}
