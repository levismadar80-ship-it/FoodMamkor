// @ts-check
"use client";

/**
 * Module:   PickupGroupLink
 * Purpose:  «קבוצת וואטסאפ» (or «ערוץ וואטסאפ» for a channel) under one pickup point: the point's own WhatsApp
 *           group (`location.pickup_group_url`, read by the API from the
 *           point's «הוראות איסוף»).
 * Touches:  contact-tracking — one contact-click beacon, method
 *           "whatsapp_group" (same method as WhatsAppUpdatesPill).
 * Does NOT: find the invite (backend pickup_group_url) or decide where it shows
 *           (DeliveryBlock PickupRow, MapPickupPointPanel).
 * Related:  components/DeliveryBlock.jsx PickupRow — the tap-to-call link
 *           whose anatomy this copies.
 * History:  MEH-4195 (creation).
 */

import { WhatsappLogo } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { trackContactClick } from "@/lib/contact-tracking";

/** @param {{ href?: string | null, producerId?: string | null }} props */
export default function PickupGroupLink({ href, producerId = null }) {
  const tr = useTranslations("producer.detail.contact_card.aria");
  if (!href) return null;
  return (
    // REUSES: frontend/components/DeliveryBlock.jsx PickupRow tel link classes.
    // eslint-disable-next-line design-system/no-html-anchor -- an outside WhatsApp invite in a new tab; ui/Link is the locale router's Link
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="pickup-group-link"
      onClick={() => {
        if (producerId) trackContactClick(producerId, "whatsapp_group");
      }}
      className="inline-flex items-center gap-1 min-h-touch text-sm font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-primary rounded"
    >
      <WhatsappLogo size={14} weight="fill" className="text-whatsapp shrink-0" aria-hidden="true" />
      {tr(href.includes("/channel/") ? "whatsapp_channel" : "whatsapp_group_chat")}
    </a>
  );
}
