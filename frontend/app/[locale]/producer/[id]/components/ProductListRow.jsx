// @ts-check
"use client";
/**
 * Module:   ProductListRow
 * Purpose:  One product in a business page's list: name, price and the facts a
 *           shopper needs, a photo at the row's end when there is one, and the
 *           order control beside it when the product can be ordered. The
 *           leading product is the same row, with a mark under its name.
 * Does NOT: decide which rows show, or their order (ProducerSections), or draw
 *           a business whose products all have photos (ProductPhotoGrid).
 * Related:  ProducerSections.jsx · ProductPhotoGrid.jsx ·
 *           components/public/RowOrderControl.jsx
 * History:  30/12 moved out of ProducerSections (MEH-4467), when the leading
 *           product stopped being a card of its own.
 */

import { CaretLeft } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import LeadMark from "@/components/public/LeadMark";
import MostOrderedMark from "@/components/public/MostOrderedMark";
import ProductStampLine from "@/components/public/ProductStampLine"; // MEH-4254
import ProductWeekdaysLine from "@/components/public/ProductWeekdaysLine"; // MEH-3618
import RowOrderControl from "@/components/public/RowOrderControl"; // MEH-3617
import ProductPrice from "@/components/ProductPrice"; // MEH-2936
import ProductTrigger from "@/components/business/ProductTrigger";
import ProductThumb from "@/components/ui/ProductThumb"; // MEH-4002
import { badgeIcon } from "@/lib/chip-icons";
import { hebrewLang } from "@/lib/hebrew-lang";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";
import { rowEstimateAgorot, rowEstimateKey } from "@/lib/order-cart";
import { productDietKeys } from "@/lib/product-diet-keys";
import { isMostOrdered } from "@/lib/product-menu-filter";
import { shekelsText } from "@/lib/product-orders";
import { hasNumericPrice } from "@/lib/product-price";
import { rowVariantNames } from "@/lib/product-variants"; // MEH-3617
import { priceLabelText } from "@/lib/utils";

// Sapir 29/12: a row's photo, in px so 200% text does not grow it. Wider where
// products can be ordered: − n + is 112px and lies on it with 4px around.
// In a very narrow row (200% text on a phone) it shrinks and the control drops
// under the row, photo or not.
const ROW_PHOTO = { px: 96, box: "size-[96px]" };
const ROW_PHOTO_ORDER = { px: 120, box: "size-[120px] [@container_order-row_(max-width:14rem)]:size-[80px]" };
const CONTROL_NARROW = "[@container_order-row_(max-width:14rem)]:static [@container_order-row_(max-width:14rem)]:translate-y-0 [@container_order-row_(max-width:14rem)]:w-fit [@container_order-row_(max-width:14rem)]:pb-2";
const CONTROL_BESIDE = `absolute end-0 top-1/2 -translate-y-1/2 ${CONTROL_NARROW}`;
const CONTROL_ON_PHOTO = `pointer-events-none ${CONTROL_BESIDE} size-[120px] [@container_order-row_(max-width:14rem)]:h-auto [@container_order-row_(max-width:14rem)]:px-0 p-1 flex items-end justify-end`;

/** The photo box of a row, or null when it has no photo or the photo failed. */
function rowPhoto(product, photoFailed, canOrder) {
  if (!product.image_url || photoFailed) return null;
  return canOrder ? ROW_PHOTO_ORDER : ROW_PHOTO;
}

/** How a row's button is laid out: with the order control beside its text, over its photo, or alone. */
function rowLayoutClass({ orderable, photo, desktopOnly }) {
  if (orderable) return photo ? "grow flex" : "grow flex pe-32 [@container_order-row_(max-width:14rem)]:pe-0";
  return desktopOnly ? "hidden md:flex" : "flex";
}

// PR #3974 (Sapir 31/10): the listing card shows «צמחוני +4», and the page
// never said WHICH products carry them. Each product names its own flags —
// icon + the same label as the sheet (MEH-2584 icon+word). Renders nothing for
// a product with no flags (or no product at all, e.g. a free-text signature).
function ProductDietPills({ product, t }) {
  const keys = productDietKeys(product);
  if (keys.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1" data-testid="product-row-diet">
      {keys.map((key) => (
        <li
          key={key}
          className="inline-flex items-center gap-1 text-xs text-fg-muted"
        >
          <span aria-hidden="true" className="inline-flex">{badgeIcon(key, 12)}</span>
          {t(`producer.detail.sections.products.diet.${key}`)}
        </li>
      ))}
    </ul>
  );
}

/** What only an orderable row says: an estimated price, alcohol. */
function RowOrderFacts({ orderable, sharedEstimates }) {
  const t = useTranslations();
  const estimate = rowEstimateAgorot(orderable);
  return (
    <>
      {typeof estimate === "number" && !sharedEstimates.includes(rowEstimateKey(orderable)) && (
        <p className="text-xs text-fg-muted mt-1" data-testid="order-estimate">
          {t(rowEstimateKey(orderable), { price: shekelsText(estimate) })}
        </p>
      )}
      {orderable.contains_alcohol && (
        <p className="text-xs text-fg-muted mt-1" data-testid="order-alcohol">
          {t("producer.detail.order_cart.alcohol")}
        </p>
      )}
    </>
  );
}

/**
 * @param {{
 *   product: any,
 *   lead?: boolean,
 *   marked?: boolean,
 *   fallbackPrice?: string | null,
 *   desktopOnly?: boolean,
 *   canOrder: boolean,
 *   anyPhoto: boolean,
 *   photoFailed: boolean,
 *   onPhotoFail: () => void,
 *   orderCart: any,
 *   onOpen?: (product: any) => void,
 *   hrefFor?: (product: any) => string,
 *   producerId: string,
 *   inPreview: boolean,
 *   mostOrdered: Set<string>,
 *   sharedEstimates: string[],
 *   rowTestId?: string,
 * }} props
 */
export default function ProductListRow({
  product, lead = false, marked = false, fallbackPrice = null, desktopOnly = false, canOrder, anyPhoto,
  photoFailed, onPhotoFail, orderCart, onOpen, hrefFor, producerId, inPreview, mostOrdered, sharedEstimates, rowTestId = "product-row",
}) {
  const t = useTranslations();
  // MEH-3216 stage 5b: the product as the order menu has it, or undefined when
  // this business takes no orders or did not open this product for ordering.
  // Only then does the row get «הוספה».
  const orderable = orderCart?.byId.get(String(product.id));
  const photo = rowPhoto(product, photoFailed, canOrder);
  const row = (
    // MEH-1901: the row is the trigger for the product sheet, so it is a real
    // <button>, not a div with a click handler. MEH-3271: no aria-label — its
    // accessible name is its visible text, so a voice-control user can say what
    // they see (WCAG 2.5.3).
    <ProductTrigger
      href={hrefFor?.(product)}
      onClick={() => onOpen?.(product)}
      data-testid={lead ? "signature-product-trigger" : rowTestId}
      className={`${rowLayoutClass({ orderable, photo, desktopOnly })} w-full text-start items-center gap-3 py-2 min-h-[96px] border-b border-border transition-colors hover:bg-primary/[0.03] focus-ring-inset`}
    >
      <div className="flex-1 min-w-0">
        <p className="font-medium text-text" lang={hebrewLang(product.name)}><bdi>{product.name}</bdi></p>
        {/* One mark a row: the leading product has its own. */}
        <LeadMark show={marked} />
        <MostOrderedMark show={!marked && isMostOrdered(mostOrdered, product.id, orderable)} />
        <ProductWeekdaysLine product={product} />
        {/* Two lines (MEH-1901); the full text is in the sheet. */}
        {product.description && (
          <p className="max-w-read text-sm text-fg-muted mt-0.5 line-clamp-2" lang={hebrewLang(product.description)}><bdi>{keepNumbersWhole(product.description)}</bdi></p>
        )}
        {/* MEH-3617: the sizes or flavours, by name. */}
        {rowVariantNames(product) && (
          <p className="text-xs text-fg-muted mt-0.5" data-testid="product-variant-names">{rowVariantNames(product)}</p>
        )}
        {/* MEH-4254: «על האריזה: בהשגחת X», only once admin approved the stamp. */}
        <ProductStampLine product={product} variant="row" />
        {/* MEH-1305 F: a free-text price_range is DATA and renders in its own
            direction. MEH-2924 / MEH-3973: no price at all = «מחיר בפנייה». */}
        <p className="text-text font-medium mt-2">
          {hasNumericPrice(product)
            ? <ProductPrice product={product} />
            : fallbackPrice || priceLabelText(product.price_range) || t("product_price.varies")}
        </p>
        <ProductDietPills product={product} t={t} />
        {orderable && <RowOrderFacts orderable={orderable} sharedEstimates={sharedEstimates} />}
      </div>
      {photo && <ProductThumb src={product.image_url} name={product.name} px={photo.px} className={`${photo.box} rounded-md`} decorative onFail={onPhotoFail} />}
      {/* Forward chevron points LEFT in RTL (ReviewExcerpt.jsx:86). Only in a
          list with no photo at all and no «הוספה»: beside photos it would
          stand in their column. */}
      {!orderable && !anyPhoto && <CaretLeft size={14} className="ltr:rotate-180 shrink-0 text-fg-muted" aria-hidden="true" />}
    </ProductTrigger>
  );
  if (!orderable) return row;
  // The stepper is the row button's sibling, laid over its inline end (pe-32
  // keeps the text clear of it), because a control inside a <button> cannot be
  // reached. With enlarged text the two do not fit side by side: it goes under
  // the row.
  return (
    <div className={`${desktopOnly ? "hidden md:flex" : "flex"} flex-col relative [container:order-row/inline-size]`} data-testid="product-order-row" {...(inPreview ? {} : { "data-cart-fly": "" })}>
      {row}
      <div className={photo ? CONTROL_ON_PHOTO : CONTROL_BESIDE}>
        <div className="pointer-events-auto max-w-full">
          <RowOrderControl
            orderable={orderable}
            picks={orderCart.picks}
            onChange={orderCart.change}
            onChoose={() => onOpen?.(product)}
            producerId={producerId}
            onPhoto={Boolean(photo)}
          />
        </div>
      </div>
    </div>
  );
}
