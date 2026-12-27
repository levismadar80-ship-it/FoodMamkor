// @ts-check
/**
 * Module:   HolidayOffers
 * Purpose:  «לקראת {name}» on a holiday page: events and group buys dated
 *           around the holiday (lib/holiday-offers.js picks them). Server
 *           rendered with the page (the page awaits loadHolidayOffers). Hidden when none fall in the window, and
 *           when the read fails: the businesses grid above stays the page's
 *           answer, so a wobble here never empties the page.
 * Related:  ./page.js (mount point) · lib/holiday-offers.js ·
 *           components/ui/OfferCard.jsx (the offer card the business page uses).
 */
import Heading from "@/components/ui/Heading";
import OfferCard from "@/components/ui/OfferCard";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { formatDate } from "@/lib/format-date";
import { holidayWindow, pickHolidayOffers } from "@/lib/holiday-offers";

/** @param {string} url */
async function readOfferRows(url) {
  try {
    const res = await serverFetch(url, { next: { revalidate: 300 } });
    if (!res.ok) return [];
    const body = await res.json();
    return Array.isArray(body) ? body : [];
  } catch {
    return [];
  }
}

/**
 * The rows for the section, read with the page (server side).
 * @param {string} holidayDay first day of the holiday @param {string} today Israel day
 */
export async function loadHolidayOffers(holidayDay, today) {
  const window = holidayWindow(holidayDay);
  const [events, groupBuys] = await Promise.all([
    readOfferRows(`${API_URL}/events?from_date=${window.from}&to_date=${window.to}`),
    readOfferRows(`${API_URL}/group-buys?status=open`),
  ]);
  return pickHolidayOffers(events, groupBuys, window, today);
}

/**
 * tType: the home «what's on» type labels (home.whats_on.type), reused.
 * @param {{ rows: ReturnType<typeof pickHolidayOffers>, name: string, locale: string,
 *   t: (key: string, values?: Record<string, string>) => string,
 *   tType: (key: string) => string }} props
 */
export default function HolidayOffers({ rows, name, locale, t, tType }) {
  if (rows.length === 0) return null;
  return (
    <section className="mt-10" data-testid="holiday-offers" aria-labelledby="holiday-offers-heading">
      <Heading level={2} id="holiday-offers-heading">{t("offers_heading", { name })}</Heading>
      {/* One offer takes the row: half a row beside nothing reads as a missing card. */}
      <div className={`mt-4 grid gap-3 ${rows.length > 1 ? "sm:grid-cols-2" : ""}`}>
        {rows.map((row) => (
          <OfferCard
            key={`${row.kind}-${row.id}`}
            href={row.href}
            testId="holiday-offer"
            title={row.title}
            lines={row.business ? <span className="text-sm text-fg-muted">{row.business}</span> : null}
            bandStart={tType(row.kind === "event" ? "event" : "group_buy")}
            bandEnd={formatDate(row.day, locale, "long")}
          />
        ))}
      </div>
    </section>
  );
}
