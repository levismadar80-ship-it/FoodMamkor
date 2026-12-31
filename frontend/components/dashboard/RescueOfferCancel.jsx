// @ts-check
"use client";
/**
 * Module:   RescueOfferCancel
 * Purpose:  «לבטל את הסל» on one bag's card, and the question it opens. The
 *           server cancels every open reservation with the bag and emails each
 *           buyer, so the question says how many there are (MEH-2738).
 * Does NOT: call the server: RescueTab passes `cancel`.
 * Related:  components/dashboard/RescueTodayCard.jsx · RescueScheduleStrip.jsx
 * History:  MEH-4480 (taken out of RescueTab.jsx; the link now sits on its own
 *           bag's card, so no row has to name the bag again).
 */
import { useTranslations } from "next-intl";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Divided from "@/components/ui/Divided";
import { israelTime } from "@/lib/rescue";

/**
 * MEH-3823: «18:00–20:00» inside Hebrew text reverses to «20:00–18:00»
 * unless it is isolated left-to-right (LRI … PDI).
 * @param {{ pickup_start: string, pickup_end: string }} o
 */
export const pickupWindow = (o) => `\u2066${israelTime(o.pickup_start) || ""}–${israelTime(o.pickup_end) || ""}\u2069`;

/** @typedef {{ asking: string | null, busy: string | null, ask: (id: string | null) => void, confirm: (id: string) => void }} CancelState */

/** @param {{ offer: any, open: number, place?: string, tomorrow?: boolean, cancel: CancelState }} props open: reservations still active; place: named when there are several points */
export default function RescueOfferCancel({ offer, open, place = "", tomorrow = false, cancel }) {
  const t = useTranslations("rescue.dashboard");
  // Two bags with the same hours are told apart by their point.
  const window = [place, pickupWindow(offer)].filter(Boolean).join(", ");
  if (cancel.asking !== offer.id) {
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={() => cancel.ask(offer.id)}
        aria-label={offer.item_name ? t("cancel_item_aria", { name: offer.item_name, window }) : t("cancel_offer_aria", { window })}
        data-testid="rescue-offer-cancel"
        className="-ms-3 underline underline-offset-2"
      >
        {t(offer.item_name ? "cancel_item" : "cancel_offer")}
      </Button>
    );
  }
  const title = offer.item_name
    ? t(tomorrow ? "cancel_item_title_tomorrow" : "cancel_item_title")
    : t(tomorrow ? "cancel_offer_title_tomorrow" : "cancel_offer_title");
  const busy = cancel.busy === offer.id;
  return (
    <Divided role="group" aria-labelledby={`rescue-offer-cancel-title-${offer.id}`} data-testid="rescue-offer-cancel-ask" className="space-y-3">
      <p id={`rescue-offer-cancel-title-${offer.id}`} className="text-base font-bold text-text">{title}</p>
      <p className="text-sm text-text">
        {open === 0 ? t("cancel_offer_none") : open === 1 ? t("cancel_offer_one") : t("cancel_offer_many", { n: open })}
      </p>
      <ActionRow>
        <Button variant="danger" size="sm" loading={busy} onClick={() => cancel.confirm(offer.id)} data-testid="rescue-offer-cancel-yes">
          {t("cancel_offer_yes")}
        </Button>
        <Button variant="outlined" size="sm" disabled={busy} onClick={() => cancel.ask(null)} data-testid="rescue-offer-cancel-no">
          {t("cancel_offer_no")}
        </Button>
      </ActionRow>
    </Divided>
  );
}
