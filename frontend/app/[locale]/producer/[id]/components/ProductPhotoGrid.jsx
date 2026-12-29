// @ts-check
"use client";
/**
 * Module:   ProductPhotoGrid
 * Purpose:  A business page's products as photos: the leading product large
 *           and full width, the rest two in a row (three from md), each with
 *           its name, price and the facts a shopper needs before opening it.
 *           «+» sits on the photo's corner when the product can be ordered.
 * Does NOT: decide when it is used (photoGridFits: only when every product
 *           has a photo, so a business without photos never looks emptier than
 *           its neighbour), sort or filter (ProducerSections), or show the
 *           description and sizes: they are one tap away, in the sheet.
 * Related:  ProducerSections.jsx (the rows, and the choice between the two),
 *           components/public/RowOrderControl.jsx
 * History:  23/12 (creation, Sapir: «גם מוצרים וגם כרטיסים»)
 */

import { useTranslations } from "next-intl";

import RowOrderControl from "@/components/public/RowOrderControl";
import MostOrderedMark from "@/components/public/MostOrderedMark";
import { isMostOrdered } from "@/lib/product-menu-filter";
import ProductStampLine from "@/components/public/ProductStampLine";
import ProductWeekdaysLine from "@/components/public/ProductWeekdaysLine";
import ProductPrice from "@/components/ProductPrice";
import Pressable from "@/components/ui/Pressable";
import ProductThumb from "@/components/ui/ProductThumb";
import { IMAGE_RATIOS } from "@/lib/cloudinary";
import { rowEstimateAgorot, rowEstimateKey } from "@/lib/order-cart";
import { hebrewLang } from "@/lib/hebrew-lang";
import { productDietKeys } from "@/lib/product-diet-keys";
import { shekelsText } from "@/lib/product-orders";
import { hasNumericPrice } from "@/lib/product-price";
import { priceLabelText } from "@/lib/utils";

// Three in a row from md, so nine fill a long list's preview.
export const PHOTOS_PREVIEW_DESKTOP = 9;

/** @param {{ image_url?: string | null }[] | undefined} products */
export function photoGridFits(products) {
  return Boolean(products?.length) && /** @type {any[]} */ (products).every((p) => Boolean(p.image_url));
}

/**
 * Does the highlight card stay above the photos? Only for what no photo says:
 * a leading product named in free text, or the business's «from» price when no
 * product has a price of its own.
 * @param {any} producer
 * @param {any} leading the leading product, when it is one of the products
 * @param {string | null} priceLabel
 */
export function cardAbovePhotos(producer, leading, priceLabel) {
  if (leading) return false;
  const priced = producer.products.some((/** @type {any} */ p) => hasNumericPrice(p) || priceLabelText(p.price_range));
  return Boolean(producer.top_product_name) || (Boolean(priceLabel) && !priced);
}

/** @param {{ product: any, fallbackPrice?: string | null }} props */
function PriceText({ product, fallbackPrice }) {
  const t = useTranslations();
  if (hasNumericPrice(product)) return <ProductPrice product={product} />;
  return priceLabelText(product.price_range) || fallbackPrice || t("product_price.varies");
}

/** @param {{ product: any, lead: boolean }} props */
function CardPhoto({ product, lead }) {
  return (
    <ProductThumb
      src={product.image_url}
      name={product.name}
      px={lead ? 420 : 260}
      ratio={lead ? IMAGE_RATIOS.card : IMAGE_RATIOS.square}
      initialClassName="text-5xl"
      className={`w-full rounded-lg ${lead ? "aspect-[4/3] md:w-1/2" : "aspect-square"}`}
    />
  );
}

/** @param {{ product: any }} props */
function DietLine({ product }) {
  const t = useTranslations();
  const diet = productDietKeys(product);
  if (!diet.length) return null;
  return (
    <p className="mt-0.5 text-xs text-fg-muted" data-testid="product-row-diet">
      {diet.map((key) => t(`producer.detail.sections.products.diet.${key}`)).join(" · ")}
    </p>
  );
}

/** What one of a product sold by weight comes to, about; not when the list says it once for all. @param {{ orderable: any, sharedEstimates: string[] }} props */
function EstimateLine({ orderable, sharedEstimates }) {
  const t = useTranslations();
  const estimate = orderable ? rowEstimateAgorot(orderable) : null;
  if (typeof estimate !== "number" || sharedEstimates.includes(rowEstimateKey(orderable))) return null;
  return (
    <p className="mt-0.5 text-xs text-fg-muted" data-testid="order-estimate">
      {t(rowEstimateKey(orderable), { price: shekelsText(estimate) })}
    </p>
  );
}

/**
 * @param {{
 *   product: any,
 *   lead?: boolean,
 *   eyebrow?: string | null,
 *   fallbackPrice?: string | null,
 *   desktopOnly?: boolean,
 *   orderCart: any,
 *   onOpen: (product: any) => void,
 *   producerId: string,
 *   inPreview: boolean,
 *   mostOrdered: Set<string>,
 *   sharedEstimates?: string[],
 * }} props
 */
function PhotoCard({ product, lead = false, eyebrow, fallbackPrice, desktopOnly = false, orderCart, onOpen, producerId, inPreview, mostOrdered, sharedEstimates = [] }) {
  const t = useTranslations();
  const orderable = orderCart?.byId.get(String(product.id));
  return (
    <li
      className={`relative min-w-0 ${lead ? "col-span-full" : ""} ${desktopOnly ? "max-md:!hidden" : ""}`}
      data-testid={orderable ? "product-order-row" : undefined}
      {...(orderable && !inPreview ? { "data-cart-fly": "" } : {})}
    >
      {/* No aria-label: the name is the visible text (WCAG 2.5.3, MEH-3271). */}
      <Pressable
        type="button"
        onClick={() => onOpen(product)}
        data-testid={lead ? "signature-product-trigger" : "product-row"}
        data-row-card={lead ? undefined : ""}
        className={`block w-full rounded-lg text-start focus-ring ${lead ? "md:flex md:items-center md:gap-6" : ""}`}
      >
        <CardPhoto product={product} lead={lead} />
        <div className={`min-w-0 ${lead ? "pt-3 md:flex-1 md:pt-0" : "pt-2"}`} data-row-card-body={lead ? undefined : ""}>
          {/* Two shared rows (globals.css «Align within each row only»): the
              name, then the price and the rest, level across a row. */}
          <div>
          {eyebrow && (
            <p className="mb-1.5 inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-bold text-gold-deep">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
              {eyebrow}
            </p>
          )}
          <p className={lead ? "font-headline-md text-xl font-bold leading-snug text-text" : "font-medium leading-snug text-text"} lang={hebrewLang(product.name)}><bdi>{product.name}</bdi></p>
          {/* The leading product has its own label above the name. */}
          <MostOrderedMark show={!eyebrow && isMostOrdered(mostOrdered, product.id, orderable)} />
          {lead && product.description && (
            <p className="mt-0.5 text-sm text-fg-muted line-clamp-2" lang={hebrewLang(product.description)}><bdi>{product.description}</bdi></p>
          )}
          </div>
          <div>
          <p className={lead ? "mt-1 font-bold text-text" : "mt-0.5 font-medium text-text"}>
            <PriceText product={product} fallbackPrice={fallbackPrice} />
          </p>
          <EstimateLine orderable={orderable} sharedEstimates={sharedEstimates} />
          <ProductWeekdaysLine product={product} />
          <ProductStampLine product={product} variant="row" />
          <DietLine product={product} />
          {orderable?.contains_alcohol && (
            <p className="mt-0.5 text-xs text-fg-muted" data-testid="order-alcohol">
              {t("producer.detail.order_cart.alcohol")}
            </p>
          )}
          </div>
        </div>
      </Pressable>
      {/* The button's sibling, laid over the photo: a control inside a
          <button> cannot be reached. The layer itself lets taps through. */}
      {orderable && (
        <div className={`pointer-events-none absolute inset-0 flex flex-col ${lead ? "md:justify-center" : ""}`}>
          <div className={`flex w-full shrink-0 items-end justify-end p-2 ${lead ? "aspect-[4/3] md:w-1/2" : "aspect-square"}`}>
          <div className="pointer-events-auto max-w-full">
            <RowOrderControl
              orderable={orderable}
              picks={orderCart.picks}
              onChange={orderCart.change}
              onChoose={() => onOpen(product)}
              producerId={producerId}
              onPhoto
            />
          </div>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * @param {{
 *   lead?: any,
 *   eyebrow?: string | null,
 *   className?: string,
 *   leadFallbackPrice?: string | null,
 *   products?: any[],
 *   alone?: boolean,
 *   collapsed?: boolean,
 *   phoneCount?: number,
 *   orderCart: any,
 *   onOpen: (product: any) => void,
 *   producerId: string,
 *   inPreview: boolean,
 *   mostOrdered: Set<string>,
 *   sharedEstimates?: string[],
 * }} props `collapsed`: only the preview shows, `phoneCount` of it on a phone.
 * `alone`: the business has this one product, so it is drawn full width.
 */
export default function ProductPhotoGrid({ lead, eyebrow, leadFallbackPrice, products = [], alone = false, collapsed = false, phoneCount = Infinity, className = "", ...card }) {
  const shown = collapsed ? products.slice(0, PHOTOS_PREVIEW_DESKTOP) : products;
  return (
    <ul className={`grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-3 md:gap-x-5 md:gap-y-7 ${className}`} data-testid="product-photo-grid">
      {lead && <PhotoCard product={lead} lead eyebrow={eyebrow} fallbackPrice={leadFallbackPrice} {...card} />}
      {shown.map((product, i) => (
        <PhotoCard key={product.id} product={product} lead={alone} desktopOnly={collapsed && i >= phoneCount} {...card} />
      ))}
    </ul>
  );
}
