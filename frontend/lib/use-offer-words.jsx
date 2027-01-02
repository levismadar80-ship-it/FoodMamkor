// @ts-check
"use client";

/**
 * Module:   use-offer-words
 * Purpose:  How one offer row (lib/whats-on-entries.js) is said to a visitor:
 *           its kind, its date, when it happens and its price. One wording for
 *           the home strip and the swipe cards of «הפתיעו אותי».
 * Does NOT: read the lists (lib/whats-on-entries.js) or draw a card.
 * Related:  components/HomeWhatsOn.jsx, components/surprise/DeckCardFace.jsx.
 * History:  MEH-2859 · MEH-4423 (written in HomeWhatsOn.jsx) · 02/01/2027
 *           (moved here as it was).
 */
import { useLocale, useTranslations } from "next-intl";

import { EVENT_CATEGORIES, findExperienceCategory } from "@/lib/event-categories";
import { eventWhen } from "@/lib/event-when";
import { formatEventDate } from "@/lib/format-date";
import { MARKET_TIME_ZONE } from "@/lib/site-region"; // MEH-4443
import useIsraelToday from "@/lib/use-israel-today";
import { formatPrice } from "@/lib/utils";

/**
 * DD.MM, read in Israel's zone so a deadline at 23:00 local keeps its own day
 * instead of rolling back for a reader whose clock is behind.
 *
 * The zone is an option handed to lib/format-date.js — the shared date
 * formatter — and not a second private implementation of the clock, which is
 * what israel-clock-guard is looking for. It is written as the plain zone name
 * rather than hidden behind a constant so that the guard sees this line at all;
 * the one-liner below is what it reads as the reason.
 */
function ddmm(at, locale) {
  // guard-ok: a timeZone option on the shared formatter — see the note above.
  // `at` is already a real instant, so toISOString() hands format-date.js a
  // zone-bearing string and its own `new Date()` cannot re-introduce the
  // local-time reading this whole module exists to avoid.
  return formatEventDate(at.toISOString(), locale, {
    day: "2-digit",
    month: "2-digit",
    // guard-ok: a timeZone option on the shared formatter, not a private one.
    timeZone: MARKET_TIME_ZONE,
  });
}

const TYPE_LABEL_KEY = Object.freeze({
  event: "type.event",
  experience: "type.experience",
  groupBuy: "type.group_buy",
  rescue: "type.rescue",
});

/** The words of one offer row, in the reader's language. */
export function useOfferWords() {
  const tPrice = useTranslations("product_price"); // MEH-4423
  const tUnit = useTranslations("price_unit");
  const t = useTranslations("home.whats_on");
  const tEvents = useTranslations("events");
  const tDetail = useTranslations("experiences.detail");
  // MEH-3861: «היום» / «מחר» against one day for both renders.
  const today = useIsraelToday();
  const locale = useLocale();
  // «היום» / «מחר» for a date that close, else the weekday (events and
  // experiences) or DD.MM (a basket) — read in Israel's zone either way.
  const dayWord = (entry, fallback) => {
    const when = eventWhen(entry.day, today);
    if (when === "today") return tEvents("detail.when_today");
    if (when === "tomorrow") return tEvents("detail.when_tomorrow");
    return fallback();
  };
  // guard-ok: a timeZone option on the shared formatter — see `ddmm` above.
  const weekday = (entry) =>
    formatEventDate(entry.at.toISOString(), locale, {
      weekday: "long",
      // guard-ok: a timeZone option on the shared formatter, not a private one.
      timeZone: MARKET_TIME_ZONE,
    });
  const withTime = (day, time) => (
    <>
      {day}
      {time ? (
        <>
          {" · "}
          <span dir="ltr" className="numeric">
            {time}
          </span>
        </>
      ) : null}
    </>
  );

  return {
    // The category a visitor knows («סדנה», «שוק») rather than our own split
    // into event / experience; «אחר» and anything unmapped fall back to it.
    category: (entry) => {
      if (entry.type === "groupBuy") return t(TYPE_LABEL_KEY.groupBuy);
      if (entry.type === "experience") {
        const found = findExperienceCategory(entry.category);
        return found && found.labelKey !== "other"
          ? tEvents(`experience_categories.${found.labelKey}`)
          : t(TYPE_LABEL_KEY.experience);
      }
      const found = EVENT_CATEGORIES.find((c) => c.key === entry.category);
      return found && found.labelKey !== "other" ? tEvents(`categories.${found.labelKey}`) : t(TYPE_LABEL_KEY.event);
    },
    date: (entry) => ddmm(entry.at, locale),
    when: (entry) => {
      if (entry.type === "groupBuy") return t("until", { date: ddmm(entry.at, locale) });
      if (entry.type === "rescue") {
        const window = entry.time && entry.timeEnd ? `\u2066${entry.time}–${entry.timeEnd}\u2069` : entry.time;
        return withTime(
          dayWord(entry, () => ddmm(entry.at, locale)),
          window,
        );
      }
      return withTime(
        dayWord(entry, () => weekday(entry)),
        entry.time,
      );
    },
    // «נשארו 3 מקומות», as on the event's own row; null when there are more.
    few: (entry) => (entry.few ? tDetail("spots_left_few", { n: entry.few }) : null),
    // Free is stated only where "free" is a real offer — an event or an
    // experience. A group buy or a basket with no price shows none.
    price: (entry) => {
      // MEH-4423: «מחיר בפנייה» (the product wording), never «כניסה חופשית».
      if (entry.priceOnRequest) return tPrice("varies");
      // A workshop is priced per person; say so beside the number.
      if (entry.price) return entry.type === "experience" ? `${formatPrice(entry.price)} ${tUnit("person")}` : formatPrice(entry.price);
      return entry.type === "event" || entry.type === "experience" ? tEvents("list.free") : null;
    },
  };
}
