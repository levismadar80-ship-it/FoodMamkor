// @ts-check
"use client";
/**
 * Module:   SearchOffers
 * Purpose:  The events, experiences, open group buys and surprise bags that a
 *           general search finds (GET /search `offers`): one line each in the
 *           search dropdown, and a short row on the results page. Before it, a
 *           search for «סדנה» or for an event's name found nothing (Sapir 22/12).
 * Does NOT: decide what matches or what is public
 *           (backend/app/services/offer_search.py), nor search inside one
 *           page (lib/offer-search.js).
 * Related:  components/HeroSearch.jsx, components/ProducersClient.jsx,
 *           components/SearchProductRow.jsx (the same row for products)
 */
import { useLocale, useTranslations } from "next-intl";
import { CalendarBlank, ShoppingBagOpen, UsersThree } from "@phosphor-icons/react";

import { Link } from "@/i18n/navigation";
import SectionHeading from "@/components/ui/SectionHeading";
import { ExperienceIcon } from "@/lib/fulfillment-icons";
import { formatEventDate } from "@/lib/format-date";
import { useApi } from "@/lib/use-api";
import { useCityLabel } from "@/lib/place-names-context";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";

/** @typedef {{ kind: "event" | "experience" | "group_buy" | "rescue", id: string, title?: string | null, producer_name?: string | null, city?: string | null, date?: string | null }} OfferHit */

/** The page of each kind and its sign; the same icons as the navigation. */
const KINDS = {
  event: { path: "/events", Icon: CalendarBlank },
  experience: { path: "/experiences", Icon: ExperienceIcon },
  group_buy: { path: "/group-buys", Icon: UsersThree },
  rescue: { path: "/rescue", Icon: ShoppingBagOpen },
};

/** @param {any} data @returns {OfferHit[]} */
export function offersOf(data) {
  const offers = Array.isArray(data?.offers) ? data.offers : [];
  return offers.filter((/** @type {any} */ offer) => offer?.id && Object.hasOwn(KINDS, offer.kind));
}

/** @param {OfferHit} offer */
export function offerPath(offer) {
  return `${KINDS[offer.kind].path}/${offer.id}`;
}

/** @param {{ offer: OfferHit }} props */
export function OfferLine({ offer }) {
  const t = useTranslations("search.offers");
  const kinds = useTranslations("home.whats_on.type");
  const cityLabel = useCityLabel();
  const locale = useLocale();
  const { Icon } = KINDS[offer.kind];
  const date = formatEventDate(offer.date ?? "", locale, { day: "numeric", month: "long" });
  // A bag with no named item is called by its kind; then the kind is not said twice.
  const details = [
    offer.title ? kinds(offer.kind) : null,
    offer.producer_name,
    cityLabel(offer.city),
    // A bag's date is the day she comes to take it.
    date && offer.kind === "rescue" ? t("pickup_on", { date }) : date,
  ].filter(Boolean);
  return (
    <span className="flex w-full min-w-0 items-center gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-green-50 text-primary" aria-hidden="true">
        <Icon size={20} />
      </span>
      <span className="flex min-w-0 flex-col">
        <bdi className="truncate font-medium">{offer.title || kinds(offer.kind)}</bdi>
        <span className="truncate text-xs text-fg-muted">{keepNumbersWhole(details.join(" · "))}</span>
      </span>
    </span>
  );
}

/**
 * The offers for a query and whether they are still on their way. The results
 * page holds its list for them, as it does for the products, so the row never
 * pushes the businesses down after the first frame.
 * @param {string} query
 */
export function useSearchOffers(query) {
  const q = (query || "").trim();
  const { data, error } = useApi(q ? "/search" : null, { params: { q, offers: true }, transform: offersOf, view: "offers" });
  return { offers: data ?? [], pending: Boolean(q) && data === undefined && !error };
}

const OFFER_COLS = /** @type {Record<number, string>} */ ({ 1: "", 2: "sm:grid-cols-2" });

/** @param {{ offers: OfferHit[] }} props */
export default function SearchOfferRow({ offers }) {
  const t = useTranslations("search.offers");
  if (offers.length === 0) return null;
  return (
    <section aria-labelledby="search-offers-heading" className="mb-6" data-testid="search-offer-row">
      <SectionHeading id="search-offers-heading" size="content" className="mb-3">
        {t("heading")}
      </SectionHeading>
      {/* One result takes the row, two share it, three and up the usual columns. */}
      <ul className={`grid gap-2 ${OFFER_COLS[offers.length] ?? "sm:grid-cols-2 lg:grid-cols-3"}`}>
        {offers.map((offer) => (
          <li key={`${offer.kind}-${offer.id}`} className="min-w-0">
            <Link
              href={offerPath(offer)}
              className="flex min-h-touch rounded-md border border-border bg-surface px-3 py-2.5 text-sm text-text transition hover:bg-green-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <OfferLine offer={offer} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
