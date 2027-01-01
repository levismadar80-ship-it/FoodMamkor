// @ts-check
"use client";

import NotAPartyLine from "@/components/public/NotAPartyLine";
import { useTranslations } from "next-intl";
import { Bread, Info, MapPin } from "@phosphor-icons/react";

import SectionHeading from "@/components/ui/SectionHeading";
import HubFaqLink from "@/components/HubFaqLink"; // MEH-3949
import AllergenSection from "@/components/offer-detail/AllergenSection"; // MEH-3610
import HowSteps from "@/components/offer-detail/HowSteps";
import { israelTime } from "@/lib/rescue";
import { addressLine } from "@/lib/address-line";
import { useNow } from "@/lib/use-israel-today";

// REUSES: app/[locale]/events/[id]/EventDetailClient.jsx:45 — ssr:false,
// leaflet touches window at module eval.
// MEH-4452: MiniMapLazy reserves the map's box in the server HTML, so the
// map's late arrival moves nothing below it.
import MiniMap from "@/components/MiniMapLazy";
import { useCityLabel } from "@/lib/place-names-context";
import { hebrewLang } from "@/lib/hebrew-lang";
import { isolate } from "@/lib/bidi";

const HOW_STEPS = ["how_1", "how_2", "how_3"];
// MEH-4320: a business that takes payment ahead (or a deposit) through its own
// link must not be described as «לא משלמים עכשיו» — the confirmation then says
// «לתשלום מראש». Same link + timing RescueOfferAction passes to the button.
const PREPAY_STEPS = {
  advance: ["how_1_prepay", "how_2", "how_3_prepay"],
  deposit: ["how_1_deposit", "how_2", "how_3_deposit"],
};

/** @param {any} producer @param {boolean} [isItem] @returns {string[]} */
function rescueHowSteps(producer, isItem = false) {
  const steps = !producer?.prepay_link ? HOW_STEPS : PREPAY_STEPS[producer.prepay_timing] ?? HOW_STEPS;
  // MEH-4421: a single item is taken, not «הסל» — only the last step names it.
  return isItem ? steps.map((key) => (key.startsWith("how_3") ? `${key}_item` : key)) : steps;
}

/**
 * Module:   RescueOfferDetails
 * Purpose:  What a buyer reads before reserving (MEH-3586), in the order Too
 *           Good To Go puts it: where to pick up (the window sits under the
 *           title, RescueOfferPage) (with a map and
 *           Waze / Google), what is usually inside, allergens, how pickup
 *           works, and the cancellation rule.
 * Does NOT: show the price or the button (RescueOfferAction), or the bag
 *           ratings — the business sees them summed (dashboard/RescueRatings).
 * History:  MEH-3586 (creation) · MEH-3610 (allergens drawn by the shared
 *           components/offer-detail/AllergenSection, the group buy's block)
 *
 * @param {{ offer: any, showCancel: boolean }} props
 */
export default function RescueOfferDetails({ offer, showCancel }) {
  const t = useTranslations("rescue");
  const cityLabel = useCityLabel();
  const now = useNow(); // MEH-3987: never the clock in a component body
  const p = offer.producer;
  const cancelUntil = israelTime(offer.cancel_until);
  const cutoffPassed = new Date(offer.cancel_until) <= now;
  const address = addressLine(p.location_address, p.location_address ? p.location_city : cityLabel(p.location_city));
  const hasCoords = offer.lat !== null && offer.lat !== undefined && offer.lng !== null && offer.lng !== undefined;
  const items = (offer.typical_items || []).filter(Boolean);
  // MEH-4421: a single item is not a surprise; it has its own description.
  const isItem = Boolean(offer.item_name);
  const off = offer.state === "cancelled";

  return (
    // One white card, sections split by hairlines (Airbnb / Wolt item page):
    // on the beige page loose headings read as a long unstructured list.
    <div
      className="mt-6 bg-surface border border-border rounded-lg divide-y divide-border [&>section]:p-5"
      data-testid="rescue-offer-details"
    >
      {/* A cancelled bag: the notice says not to come, so no address and no steps. */}
      {!off && (
      <section aria-labelledby="rescue-where">
        <SectionHeading size="content" id="rescue-where" className="mb-3">{t("offer_page.address_title")}</SectionHeading>
        <ul className="grid gap-2 text-base text-text mb-3">
          {address && (
            <li className="flex items-start gap-2">
              <MapPin aria-hidden="true" size={20} className="text-primary shrink-0 mt-0.5" />
              <span data-testid="rescue-offer-address" lang={hebrewLang(address)}>{address}</span>
            </li>
          )}
          {/* MEH-3593: the business's «הוראות איסוף»; no line when it wrote none. */}
          {offer.pickup_note && (
            <li className="flex items-start gap-2">
              <Info aria-hidden="true" size={20} className="text-primary shrink-0 mt-0.5" />
              <span data-testid="rescue-offer-pickup-note">{t("offer_page.pickup_note", { note: isolate(offer.pickup_note) })}</span>
            </li>
          )}
        </ul>
        {/* «ניווט» is in the card at the top of the page. */}
        {hasCoords && <MiniMap lat={offer.lat} lng={offer.lng} name={p.name} showNavigation={false} />}
      </section>
      )}

      {isItem ? (
        (offer.item_description || offer.reason) && (
          <section aria-labelledby="rescue-inside">
            <SectionHeading size="content" id="rescue-inside" className="mb-3">{t("offer_page.item_title")}</SectionHeading>
            {offer.reason && (
              <p className="text-sm font-semibold text-gold-deep mb-1" data-testid="rescue-offer-reason">
                {t(`reason.${offer.reason}`)}
              </p>
            )}
            {offer.item_description && (
              <p className="text-base text-text" data-testid="rescue-offer-item-description" lang={hebrewLang(offer.item_description)}>{offer.item_description}</p>
            )}
          </section>
        )
      ) : (
      <section aria-labelledby="rescue-inside">
        <SectionHeading size="content" id="rescue-inside" className="mb-3">{t("offer_page.inside_title")}</SectionHeading>
        <p className="text-base text-text">{t("offer_page.inside_body")}</p>
        {items.length > 0 && (
          <div className="mt-3" data-testid="rescue-offer-typical">
            <p className="text-sm text-fg-muted mb-2">{t("offer_page.inside_typical")}</p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {items.map((item) => (
                <li key={item} className="inline-flex items-center gap-1.5 text-sm text-text">
                  <Bread aria-hidden="true" size={14} className="text-primary" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      )}

      {/* MEH-2752: null = not declared; a list = what THIS business declared.
          The block is shared with the group buy (MEH-3610). */}
      <AllergenSection allergens={offer.allergens} headingId="rescue-allergens" testId="rescue-offer-allergens" askAtPickup />

      {!off && (
        <HowSteps
          headingId="rescue-how"
          title={t("offer_page.how_title")}
          steps={rescueHowSteps(p, isItem).map((key) => t(`offer_page.${key}`))}
        />
      )}

      {showCancel && (
        <section aria-labelledby="rescue-cancel" data-testid="rescue-offer-cancel">
          <SectionHeading size="content" id="rescue-cancel" className="mb-3">{t("offer_page.cancel_title")}</SectionHeading>
          <p className="text-base text-text">
            {cutoffPassed ? t("offer_page.cancel_passed") : t("offer_page.cancel_body", { time: cancelUntil })}
          </p>
          <p className="text-sm text-fg-muted mt-1">{t("offer_page.no_show")}</p>
        </section>
      )}

      {/* MEH-3570: who the buyer deals with, said before she reserves. */}
      {offer.state === "available" && <NotAPartyLine name={p.name} testId="rescue-not-a-party" centred={false} className="px-5 py-3" />}

      {/* MEH-3949: the rest of the questions live on the hub page. */}
      <HubFaqLink hub="rescue" variant="detail" item={isItem} className="px-5 py-1.5 md:py-3" />
    </div>
  );
}
