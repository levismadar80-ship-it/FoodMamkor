// @ts-check
/**
 * Module:   CardFulfillmentLine
 * Purpose:  The list card's two fact lines (MEH-4222, Sapir 03/12 «הכל צריך
 *           להיות סיבה»): «איך מקבלים» — the same facts as the map card
 *           (lib/fulfillment-tags.js), a sign before each — and, when the
 *           business takes orders on the site, «הזמנה במהמקור» in green and
 *           bold (Sapir 03/12: «אני רוצה שיזמינו באתר»).
 * Does NOT: decide which services a business offers (fulfillmentTags does)
 *           or price a delivery (lib/delivery-fee.js resolveDeliveryFee and
 *           resolveDeliveryMinimum).
 * Related:  components/MapProducerCard.jsx (the map twin, same tags),
 *           components/ProducerCard.jsx (the only caller).
 * History:  MEH-1678 fee row; MEH-2676/2744 free-above threshold; MEH-3508
 *           «משלוחים בלבד» as the fact line; MEH-4222 one shared line;
 *           28/12/2026 the delivery minimum (Sapir).
 */
import { Fragment } from "react";
import { CalendarBlank, Storefront } from "@phosphor-icons/react";
import { BrandSeedGlyph } from "@/components/icons/BrandSeedGlyph";
import { fulfillmentTags } from "@/lib/fulfillment-tags";
import { resolveDeliveryMinimum } from "@/lib/delivery-fee";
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

// The map card shows these two tags with no glyph (lib/fulfillment-tags.js); here
// every fact has one, so the list reads as one column of signs.
/** @type {Record<string, import("@phosphor-icons/react").Icon>} */
const NEUTRAL_ICON = { arranged: CalendarBlank, partner_stores: Storefront };

/** @param {{ producer: any, t: (key: string, values?: object) => string, tMap: (key: string) => string, fee: { fee: number | null, from?: boolean }, freeAbove: any }} props */
export default function CardFulfillmentLine({ producer: p, t, tMap, fee, freeAbove }) {
  let externalOrderLabel = null;
  // «הזמנה בוואטסאפ» left the card (Sapir 26/12, less text); the page says it.
  if (!p.takes_site_orders && p.primary_contact_method === "external_order" && contactHref("external_order", p) && orderFormOnWebsite(p)) {
    externalOrderLabel = "producers.card_order_channel.website";
  }

  const nationwide = !!p.delivery_nationwide;
  const minimum = resolveDeliveryMinimum(p);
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
  if (!tags.length && !p.takes_site_orders && !externalOrderLabel) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {/* A sign before each fact (Sapir 26/12, «אין סימנים מהירים»), in the grey
          of the words: green stays for «הזמנה במהמקור» and for «פתוח». Facts share a line
          when they fit and wrap whole. The sign stands in the line of words, so
          enlarged text goes under it, not past the card. */}
      {tags.length > 0 && <p className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1 text-xs text-fg-muted" data-testid="card-fulfillment">
        {tags.map((tag, i) => {
          const Icon = tag.Icon || NEUTRAL_ICON[tag.key];
          return (
            <Fragment key={tag.key}>
            {i > 0 && " "}
            <span data-testid={`card-fulfillment-${tag.key}`} className="max-w-full [overflow-wrap:anywhere]">
              {Icon && <Icon size={14} weight="bold" aria-hidden="true" className="me-1 inline-block align-text-bottom" />}
              {!tag.key.startsWith("delivery") ? (
                tag.label
              ) : (
                <>
                  <DeliveryText t={t} label={tag.label} fee={fee} freeAbove={freeAbove} nationwide={nationwide} />
                  {/* A comma and not a dot: it may end a line. */}
                  {minimum && (
                    <>
                      {", "}
                      <span className="whitespace-nowrap" data-testid="card-delivery-minimum">
                        {t("producer.offer.card_minimum", { amount: formatPrice(minimum) })}
                      </span>
                    </>
                  )}
                </>
              )}
            </span>
            </Fragment>
          );
        })}
      </p>}
      {externalOrderLabel && (
        <p className="text-xs text-fg-muted" data-testid="card-external-orders">
          {t(externalOrderLabel)}
        </p>
      )}
      {p.takes_site_orders && (
        <p
          // The icon stands in the line of words: they stay level with the facts
          // beside them, and enlarged text goes under it, not past the card.
          className="min-w-0 text-xs font-semibold text-primary [overflow-wrap:anywhere]"
          data-testid="card-site-orders"
        >
          <BrandSeedGlyph size={14} aria-hidden="true" className="me-1 inline-block align-text-bottom" />
          {t("filter_axes.site_orders.label")}
        </p>
      )}
    </div>
  );
}
