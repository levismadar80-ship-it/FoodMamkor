// @ts-check
"use client";

/**
 * Module:   OrderBusinessUpdates
 * Purpose:  MEH-2526 (21/12) — on the buyer's order page, under the business
 *           row: the business page's own «קבלת עדכונים», and its channel panel
 *           when updates were turned on with no channel yet. The buyer asks
 *           for the business's news at the moment she bought, in place of a
 *           45-day win-back email (Sapir's decision card, 21/12).
 * Touches:  POST /users/me/favorites/{id}, GET/PUT …/alerts — through
 *           ProducerUpdatesButton and AlertPrefsPanel, unchanged.
 * Does NOT: decide whether updates are on, or which channel (the two
 *           components above own that), or read the business (the order page
 *           hands it in via OrderBusinessLinks' `updates` slot). A file of its
 *           own so the cart, which imports useOrderBusiness, does not carry
 *           the favorites messages.
 * Related:  app/[locale]/producer/[id]/components/ProducerHeader.jsx (the same
 *           button and panel on the business page).
 * History:  MEH-2526 (creation on the order page).
 */

import { useState } from "react";
import { useLocale } from "next-intl";

import { getPathname } from "@/i18n/navigation";
import { producerPath } from "@/lib/producer-path";
import AlertPrefsPanel from "@/components/AlertPrefsPanel";
import ProducerUpdatesButton from "@/components/ProducerUpdatesButton";

/** @param {{ producer: { id: string, name: string, slug?: string | null } }} props */
export default function OrderBusinessUpdates({ producer }) {
  const locale = useLocale();
  // In flow under the row: it opens on a click, so nothing is pushed on load.
  const [alertsOpen, setAlertsOpen] = useState(false);
  // REUSES: ProducerHeader.jsx — a write by the button re-mounts an open panel
  // (else its Save puts the old values back), and closing the panel re-reads
  // the button's prefs (else a channel chosen in it is lost on the next tap).
  const [panelKey, setPanelKey] = useState(0);
  // After sign-in, back to the business page, not to this order: a guest's
  // order page opens only with its #t= token (REUSES: OrderAccountOffer.jsx);
  // the business page's own button finishes the saved «updates» intent.
  const back = getPathname({ href: producerPath(producer) ?? "/", locale });
  return (
    <div data-testid="order-business-updates">
      <ProducerUpdatesButton
        producerId={producer.id}
        variant="quiet"
        onOpenAlerts={() => setAlertsOpen(true)}
        onChanged={() => setPanelKey((k) => k + 1)}
        refreshSignal={alertsOpen}
        returnPath={back}
      />
      {alertsOpen && (
        <div className="pt-3" data-testid="order-alerts-panel">
          <AlertPrefsPanel key={panelKey} producerId={producer.id} producerName={producer.name} onClose={() => setAlertsOpen(false)} />
        </div>
      )}
    </div>
  );
}
