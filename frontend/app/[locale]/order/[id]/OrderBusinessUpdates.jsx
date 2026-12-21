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

import AlertPrefsPanel from "@/components/AlertPrefsPanel";
import ProducerUpdatesButton from "@/components/ProducerUpdatesButton";

/** @param {{ producer: { id: string, name: string } }} props */
export default function OrderBusinessUpdates({ producer }) {
  // In flow under the row: it opens on a click, so nothing is pushed on load.
  const [alertsOpen, setAlertsOpen] = useState(false);
  return (
    <div className="px-4 pb-3" data-testid="order-business-updates">
      <ProducerUpdatesButton producerId={producer.id} onOpenAlerts={() => setAlertsOpen(true)} />
      {alertsOpen && (
        <div className="pt-3" data-testid="order-alerts-panel">
          <AlertPrefsPanel producerId={producer.id} producerName={producer.name} onClose={() => setAlertsOpen(false)} />
        </div>
      )}
    </div>
  );
}
