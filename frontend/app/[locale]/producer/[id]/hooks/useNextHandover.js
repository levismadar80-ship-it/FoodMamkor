// @ts-check
/**
 * Module:   useNextHandover
 * Purpose:  The clock line of the business card on a phone: «איסוף מחר,
 *           מ-08:00», the first free slot of a business that takes orders on
 *           the site. Pickup first; a business that only delivers says
 *           «המשלוח הבא: …», the words of its delivery rows.
 * Touches:  nothing. It reads the order menu the page already loaded.
 * Does NOT: promise an hour a business did not set (`time_mode: "day"` has a
 *           day and no hour), or show a slot that is full (the menu keeps
 *           those in `full_slots`).
 * Related:  ProducerDetail.jsx, ContactCard.jsx (draws it), lib/product-orders.js.
 * History:  MEH-4467 (the business card over the photo, 27/12/2026).
 */
import { useLocale, useTranslations } from "next-intl";

import { dayLabel, dayTile, hhmm } from "@/lib/product-orders";
import { israelToday } from "@/lib/israel-date";
import { useNow } from "@/lib/use-israel-today";

/**
 * The first free slot by its start: pickup when there is any, else delivery.
 * @param {{ slots?: Array<{ start: string, fulfilment: string }> } | null | undefined} menu
 */
export function firstSlot(menu) {
  const slots = menu?.slots ?? [];
  const pickups = slots.filter((s) => s.fulfilment === "pickup");
  const from = pickups.length > 0 ? pickups : slots.filter((s) => s.fulfilment === "delivery");
  return from.reduce(
    (first, s) => (!first || Date.parse(s.start) < Date.parse(first.start) ? s : first),
    /** @type {{ start: string, fulfilment: string } | null} */ (null),
  );
}

/**
 * @param {{ menu: any, pending: boolean }} orderCart
 * @returns {{ pending: boolean, text: string | null }} pending: the menu is on its way, so its line is held
 */
export function useNextHandover({ menu, pending }) {
  const t = useTranslations();
  const locale = useLocale();
  const now = useNow();
  const slot = firstSlot(menu);
  if (!slot) return { pending, text: null };
  const label = dayLabel(slot.start, locale);
  if (slot.fulfilment === "delivery") return { pending: false, text: t("group_buys.delivery.next_delivery", { date: label }) };
  const rel = dayTile(slot.start, { today: israelToday(now) }).rel;
  const day = { rel: rel ?? "other", day: label };
  return {
    pending: false,
    text:
      menu.time_mode === "day"
        ? t("producer.detail.header.next_pickup_day", day)
        : t("producer.detail.header.next_pickup_from", { ...day, time: hhmm(slot.start) }),
  };
}
