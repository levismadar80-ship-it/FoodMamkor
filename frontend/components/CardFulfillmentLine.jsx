// @ts-check
/**
 * Module:   CardFulfillmentLine
 * Purpose:  The list card's two fact lines (MEH-4222, Sapir 03/12 «הכל צריך
 *           להיות סיבה»): «איך מקבלים» — the same facts as the map card
 *           (lib/fulfillment-tags.js), joined by « · » — and, when the
 *           business takes orders on the site, «הזמנה במהמקור» in green and
 *           bold (Sapir 03/12: «אני רוצה שיזמינו באתר»).
 * Does NOT: decide which services a business offers (fulfillmentTags does)
 *           or price a delivery (lib/delivery-fee.js resolveDeliveryFee).
 * Related:  components/MapProducerCard.jsx (the map twin, same tags),
 *           components/ProducerCard.jsx (the only caller).
 * History:  MEH-1678 fee row; MEH-2676/2744 free-above threshold; MEH-3508
 *           «משלוחים בלבד» as the fact line; MEH-4222 one shared line.
 */
import { Fragment } from "react";
import { BrandSeedGlyph } from "@/components/icons/BrandSeedGlyph";
import { fulfillmentTags } from "@/lib/fulfillment-tags";
import { contactHref, orderFormOnWebsite } from "@/lib/contact-method";
import { formatPrice } from "@/lib/utils";

// MEH-1678: bidi-safe amount interpolation — the amount sits INSIDE a Hebrew
// sentence ("משלוח: {amount}"), so it gets an isolated span in the page's own
// direction. Not <bdi>: a price has no letters, so it would read left-to-right.
const AMOUNT_SENTINEL = "\u0000";
/** @param {string} text */
function splitAroundAmount(text) {
  const [before, after = ""] = text.split(AMOUNT_SENTINEL);
  return { before, after };
}

/** @param {{ t: (key: string, values?: object) => string, freeAbove: { unit: string, value: number } }} props */
function FreeAboveText({ t, freeAbove }) {
  const amount =
    freeAbove.unit === "ils"
      ? formatPrice(freeAbove.value)
      : t(`producer.offer.unit_amount.${freeAbove.unit}`, { count: freeAbove.value });
  const { before, after } = splitAroundAmount(
    t("producer.offer.card_free_above", { amount: AMOUNT_SENTINEL }),
  );
  return (
    <span className="font-semibold text-primary [overflow-wrap:anywhere]" data-testid="card-free-above">
      {before}
      <span className="[unicode-bidi:isolate]">{amount}</span>
      {after}
    </span>
  );
}

/**
 * The delivery fragment: free / free-above / the fee / the tag's own word.
 * MEH-4222: the word «משלוח» is visible again before a free-above threshold —
 * MEH-2744 let the truck icon stand for it, and the shared line has no icon.
 * A nationwide shipper says «משלוח לכל הארץ», with its own fee when stated;
 * its zones are on other terms (MEH-3968), so a zone's fee is never shown.
 * @param {{ t: (key: string, values?: object) => string, label: string, fee: { fee: number | null, from?: boolean }, freeAbove: any, nationwide: boolean }} props
 */
function DeliveryText({ t, label, fee, freeAbove, nationwide }) {
  // Free and free-above win over the nationwide wording: «חינם» is the fact a
  // shopper acts on (review finding, MEH-4222).
  if (fee.fee === 0 && !fee.from) {
    return <span data-testid="card-delivery-fee">{t("group_buys.delivery.fee_free")}</span>;
  }
  if (freeAbove) {
    return (
      <span data-testid="card-delivery-fee">
        {nationwide ? label : t("producer.offer.card_delivery_sr")} <FreeAboveText t={t} freeAbove={freeAbove} />
      </span>
    );
  }
  if (nationwide) {
    return (
      <span data-testid="card-delivery-fee">
        {label}
        {typeof fee.fee === "number" && fee.fee > 0 && (
          <>
            {": "}
            <span className="[unicode-bidi:isolate]">{formatPrice(fee.fee)}</span>
          </>
        )}
      </span>
    );
  }
  if (typeof fee.fee !== "number") return <>{label}</>;
  const { before, after } = splitAroundAmount(
    t(fee.from ? "group_buys.delivery.fee_from" : "group_buys.delivery.fee", { amount: AMOUNT_SENTINEL }),
  );
  return (
    <span data-testid="card-delivery-fee">
      {before}
      <span className="[unicode-bidi:isolate]">{formatPrice(fee.fee)}</span>
      {after}
    </span>
  );
}

/** @param {{ producer: any, t: (key: string, values?: object) => string, tMap: (key: string) => string, fee: { fee: number | null, from?: boolean }, freeAbove: any, showExternalOrderChannel?: boolean }} props */
export default function CardFulfillmentLine({ producer: p, t, tMap, fee, freeAbove, showExternalOrderChannel = false }) {
  let externalOrderLabel = null;
  if (showExternalOrderChannel && !p.takes_site_orders) {
    if (p.primary_contact_method === "whatsapp" && contactHref("whatsapp", p)) {
      externalOrderLabel = "producers.card_order_channel.whatsapp";
    } else if (p.primary_contact_method === "external_order" && contactHref("external_order", p) && orderFormOnWebsite(p)) {
      externalOrderLabel = "producers.card_order_channel.website";
    }
  }

  const nationwide = !!p.delivery_nationwide;
  const tags = fulfillmentTags(
    {
      delivers: !!p.delivers,
      offersPickup: !!p.offers_pickup,
      storeWithHours: !!p.sells_on_site,
      byArrangement: !!p.by_arrangement && p.has_physical_location !== false,
      partnerStores: Array.isArray(p.partner_stores) && p.partner_stores.length > 0,
      nationwide,
    },
    tMap,
  );
  if (!tags.length && !p.takes_site_orders) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
      {/* Every fact carries its dot in 12px before it, and the paragraph starts
          12px early inside a clipped box. So the dot shows only between two
          facts on one line: a wrapped line neither starts nor ends with it. */}
      {tags.length > 0 && <div className="min-w-0 overflow-x-clip"><p className="-ms-3 text-xs text-fg-muted [text-wrap:balance]" data-testid="card-fulfillment">
        {tags.map((tag, i) => (
          // Wrap between facts first, but allow a single long fact to wrap
          // inside a narrow card rather than clipping the fee or qualifier.
          <Fragment key={tag.key}>
            {i > 0 && " "}
            <span data-testid={`card-fulfillment-${tag.key}`} className="relative inline-block max-w-full ps-3 [overflow-wrap:anywhere] before:absolute before:start-1 before:content-['·']">
              {!tag.key.startsWith("delivery") ? (
                tag.label
              ) : (
                <DeliveryText t={t} label={tag.label} fee={fee} freeAbove={freeAbove} nationwide={nationwide} />
              )}
            </span>
          </Fragment>
        ))}
      </p></div>}
      {externalOrderLabel && (
        <p className="text-xs text-fg-muted" data-testid="card-external-orders">
          {t(externalOrderLabel)}
        </p>
      )}
      {p.takes_site_orders && (
        <p
          // The words, not the icon, set the baseline, so they sit level with
          // the facts beside them.
          className="flex items-baseline gap-1 text-xs font-semibold text-primary"
          data-testid="card-site-orders"
        >
          <BrandSeedGlyph size={14} aria-hidden="true" className="shrink-0 self-center" />
          {t("filter_axes.site_orders.label")}
        </p>
      )}
    </div>
  );
}
