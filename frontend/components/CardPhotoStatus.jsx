// @ts-check
/**
 * Module:   CardPhotoStatus
 * Purpose:  The pill at the top of a business card's photo (Sapir 28/12): what
 *           is open or different right now, «פתוח עד 19:00», «מקרר פתוח», a
 *           holiday, an opening day, a pre-order. On a holiday page, until when
 *           to order for it (`orderByLine`, MEH-4870): what that page is about.
 * Does NOT: say that a business is closed for orders; the business page says
 *           when it opens. Decide the status itself (resolveHeaderStatus does).
 * Related:  components/ProducerCard.jsx (the only caller),
 *           app/[locale]/producer/[id]/lib/order-status.js.
 * History:  MEH-1880, MEH-4563, MEH-4571: these were lines in the card's body,
 *           which made every card another height.
 */
import { useLocale, useTranslations } from "next-intl";
import { orderStatusLabel, israelTime } from "@/app/[locale]/producer/[id]/lib/order-status";
import { getVacationReturnDate } from "@/app/[locale]/producer/[id]/lib/producer-format";
import { openExtraService } from "@/lib/extra-hours";
import { humanTime } from "@/lib/time-format";

/** @typedef {{ testId: string, tone: string, text: string, long?: string }} PhotoStatus */

/**
 * `long` is for a photo wide enough to say when a holiday ends.
 * @param {{ producer: any, now: Date, status: any, locale: string, t: (key: string, values?: any) => string }} args
 * @returns {PhotoStatus | null}
 */
function photoStatus({ producer, now, status, locale, t }) {
  const branch = status?.branch;
  if (branch === "vacation") {
    const date = getVacationReturnDate(producer, locale);
    return {
      testId: "card-vacation",
      tone: status.tone,
      text: t("producer.detail.header.status.vacation_no_date"),
      long: date ? t("producer.detail.header.status.vacation", { date }) : undefined,
    };
  }
  if (branch === "orders_open") {
    // Checked, not assumed (MEH-1546: a null one read as 1970).
    if (status.nextChange == null) return null;
    return {
      testId: "card-order-window",
      tone: "text-primary",
      text: t("producer.card.open_until", { time: humanTime(israelTime(status.nextChange)) }),
    };
  }
  // MEH-4563: closed for orders, but one of its «שעות נוספות» is open.
  const extra = openExtraService(producer, now);
  if (extra) {
    return {
      testId: "card-extra-open",
      tone: "text-primary",
      text: extra.kind === "self_service"
        ? t("producer.extra_hours.fridge_open_card")
        : t(`producer.extra_hours.open_now_card.${extra.kind}`),
    };
  }
  if (branch === "opening_soon" || branch?.startsWith("preorder")) {
    return {
      testId: branch === "opening_soon" ? "card-opening-soon" : "card-preorder",
      tone: status.tone,
      text: orderStatusLabel(status, t, { compact: true }) ?? "",
    };
  }
  return null;
}

/**
 * Ends before the heart's 44px; `underControl`: the corner holds the caller's own
 * button (/favorites), so the pill stands under it. Under 360px of screen the
 * heart leaves it no room, and it stands lower too. Taps go through to the
 * photo. `z-10`, as the heart: the photo's shade must not cover the words.
 * @param {{ producer: any, now: Date, status: any, underControl?: boolean, orderByLine?: { text: string, closed: boolean } | null }} props
 */
export default function CardPhotoStatus({ producer, now, status, underControl = false, orderByLine = null }) {
  const t = useTranslations();
  const locale = useLocale();
  const shown = orderByLine
    ? { testId: "card-order-by", tone: orderByLine.closed ? "text-fg-muted" : "text-primary", text: orderByLine.text }
    : photoStatus({ producer, now, status, locale, t });
  if (!shown) return null;
  return (
    <div
      className={`pointer-events-none absolute z-10 start-2 end-14 flex [container-type:inline-size] sm:start-3 sm:end-16 ${underControl ? "top-14 sm:top-16" : "top-2 max-[359px]:end-2 max-[359px]:top-14 sm:top-3"}`}
    >
      <span
        data-testid={shown.testId}
        className={`max-w-full rounded-lg border border-border bg-surface-card px-1.5 py-0.5 text-2xs sm:px-2 sm:text-xs font-semibold leading-snug ${shown.tone}`}
      >
        {shown.long ? (
          <>
            <span className="[@container_(min-width:12rem)]:hidden">{shown.text}</span>
            <span className="hidden [@container_(min-width:12rem)]:inline">{shown.long}</span>
          </>
        ) : (
          shown.text
        )}
      </span>
    </div>
  );
}
