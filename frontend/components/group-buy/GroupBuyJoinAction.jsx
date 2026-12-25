// @ts-check
"use client";

/**
 * Module:   GroupBuyJoinAction
 * Purpose:  The join button of a group buy, and on a phone the same button in
 *           a bar above the bottom nav while the card's own is off screen
 *           (MEH-4821: at 375x812 the card's button started at y 940).
 *           The bar shows the quantity and the sum, since a tap there joins
 *           and the field is off screen.
 * Does NOT: decide who may join or send the join. GroupBuyDetailClient.jsx
 *           renders it only when there is something to join, and owns both.
 * Related:  components/RegistrationOverlays.jsx (the bar and useInView),
 *           app/[locale]/rescue/[offerId]/RescueOfferAction.jsx and
 *           components/RegistrationCta.jsx (the same bar).
 * History:  MEH-4821 (creation).
 */

import { useRef } from "react";
import Button from "@/components/ui/Button";
import { StickyRegistrationBar, useInView } from "@/components/RegistrationOverlays";
import { useHydrated } from "@/lib/use-client-store";

/**
 * @param {{ label: string, disabled: boolean, note: import("react").ReactNode }} props
 */
export default function GroupBuyJoinAction({ label, disabled, note }) {
  const buttonRef = useRef(null);
  const inView = useInView(buttonRef);
  const hydrated = useHydrated();
  // In the server HTML and until the observer's first answer the bar shows:
  // on a phone the button is below the first screen. A browser with no
  // observer never answers, so there the card's button stands alone.
  const measuring = inView === undefined && (!hydrated || typeof IntersectionObserver !== "undefined");
  return (
    <>
      <div ref={buttonRef}>
        <Button type="submit" disabled={disabled} variant="primary" size="lg" className="w-full">
          {label}
        </Button>
      </div>
      {(inView === false || measuring) && (
        <StickyRegistrationBar note={note}>
          <Button
            // It sits inside the card's form, so the quantity field's own
            // min / max check runs before the join, as with the card's button.
            type="submit"
            disabled={disabled}
            variant="primary"
            size="lg"
            className="w-full"
            data-from-bar=""
            data-testid="group-buy-bar-join"
          >
            {label}
          </Button>
        </StickyRegistrationBar>
      )}
    </>
  );
}
