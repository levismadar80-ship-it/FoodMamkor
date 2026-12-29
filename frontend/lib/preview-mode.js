// @ts-check
"use client";

/**
 * Module:   preview-mode
 * Purpose:  Tell the business-page tree that it is being rendered as the
 *           OWNER'S PREVIEW rather than as the live public page.
 * Does NOT: decide what any surface does about it — each consumer owns its own
 *           behaviour. The three that care are listed under Related.
 * Related:  providers: app/[locale]/producer/dashboard/preview/PreviewClient.jsx,
 *           draft-preview/[token]/DraftPreviewClient.jsx (MEH-3377, no login),
 *           producer/dashboard/orders/preview/OrderPreviewClient.jsx (the only
 *           one with `ownerOrderMenu`, MEH-3746), and the event / workshop
 *           detail pages through lib/item-preview.js (MEH-4316). Consumers:
 *           producer/[id]/components/ProducerHeader.jsx (hides
 *           favourite + share), components/ImageGallery.jsx (hides the hero
 *           heart), components/SaveButton.jsx (hides the event / experience /
 *           recipe heart, MEH-2969), producer/[id]/components/StickyContactBar.jsx and
 *           ContactCard.jsx (contact stays visible, stops acting),
 *           components/RegistrationCta.jsx (no sign-up, no link out, MEH-4316),
 *           components/public/OrderSheet.jsx + OrderSheetPhone.jsx (no quote,
 *           no send, no code; under `practiceOrder` a quote and a practice send), lib/use-order-cart.js (reads useOwnerOrderMenu).
 * History:  MEH-2916 (C4 — the A4 regression; Sapir's ruling 11/11);
 *           MEH-3746 (ownerOrderMenu: an explicit opt-in, because the
 *           draft-preview page has no owner session to read the menu with);
 *           MEH-4882 (practiceOrder: her preview can send a practice order).
 */

import { createContext, useContext } from "react";

/**
 * MEH-2916: a context rather than a prop threaded through ProducerDetail.
 *
 * The three surfaces that change sit at three different depths — the header,
 * the gallery (a SHARED component used on other pages too) and the contact
 * bar — and none of them is a direct child. Prop-drilling would change four
 * component signatures to carry a flag only one caller ever sets, and
 * ImageGallery's signature is shared with surfaces that have nothing to do
 * with this.
 *
 * Defaults to `false`, so every existing render — the public page included —
 * is untouched and needs no provider.
 */
const PreviewModeContext = createContext(false);
// MEH-3746: true only where the signed-in owner previews her own order form.
// Not implied by preview mode: the draft-preview page is opened without a
// login, and the dashboard preview of a pending business has no menu yet.
const OwnerOrderMenuContext = createContext(false);
// MEH-4200: the owner adds an order she took by phone or WhatsApp. Implies
// ownerOrderMenu; the order sheet then quotes and sends on her own routes.
const ManualOrderContext = createContext(false);
// MEH-4882: the owner's order preview, where the form can be sent as a
// practice order (lib/practice-order.js): nothing is kept and nothing is sent.
const PracticeOrderContext = createContext(false);
// MEH-4181: false on the draft-preview page. A draft's event has no public
// page until the business is published (/events/<id> answers 404 to anyone
// but the admin), so its row there is not a link.
const EventLinksContext = createContext(true);

/** `active={false}` keeps the tree mounted as an ordinary page (MEH-4316: a page
 * that learns only after the account loads whether this is its owner).
 * @param {{ children: import("react").ReactNode, active?: boolean, ownerOrderMenu?: boolean, manualOrder?: boolean, practiceOrder?: boolean, eventLinks?: boolean }} props */
export function PreviewModeProvider({ children, active = true, ownerOrderMenu = false, manualOrder = false, practiceOrder = false, eventLinks = true }) {
  return (
    <PreviewModeContext.Provider value={active}>
      <OwnerOrderMenuContext.Provider value={ownerOrderMenu || manualOrder}>
        <ManualOrderContext.Provider value={manualOrder}>
          <PracticeOrderContext.Provider value={practiceOrder}>
            <EventLinksContext.Provider value={eventLinks}>{children}</EventLinksContext.Provider>
          </PracticeOrderContext.Provider>
        </ManualOrderContext.Provider>
      </OwnerOrderMenuContext.Provider>
    </PreviewModeContext.Provider>
  );
}

/** @returns {boolean} true only where the owner adds an order herself (MEH-4200). */
export function useManualOrder() {
  return useContext(ManualOrderContext);
}

/** @returns {boolean} true only where the order form sends a practice order (MEH-4882). */
export function usePracticeOrder() {
  return useContext(PracticeOrderContext);
}

/** @returns {boolean} true only inside the owner's dashboard preview. */
export function usePreviewMode() {
  return useContext(PreviewModeContext);
}

/** @returns {boolean} false only on the draft-preview page (MEH-4181). */
export function useEventLinks() {
  return useContext(EventLinksContext);
}

/** @returns {boolean} true only in the owner's order preview (MEH-3746). */
export function useOwnerOrderMenu() {
  return useContext(OwnerOrderMenuContext);
}
