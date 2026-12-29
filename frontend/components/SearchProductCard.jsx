// @ts-check
"use client";
/**
 * Module:   SearchProductCard
 * Purpose:  One product card as a shopper meets it in search results: photo,
 *           name, business and city, price, and a «+» on the price line (then
 *           − n +) when nothing needs choosing. The same card is the live demo on /join/tools
 *           (`demo`), so a business owner taps the real thing, not a picture.
 * Touches:  the browser's saved cart of one business (readSavedCart / saveCart in
 *           lib/order-cart-saved.js), never in `demo` mode.
 * Does NOT: fetch anything (the caller passes the card), or send an order:
 *           the cart lives on the business page (lib/use-order-cart.js).
 * Related:  components/SearchProductRow.jsx (the search row) ·
 *           components/join/JoinLiveDemo.jsx (the /join/tools demo)
 * History:  14/12/2026 (creation inside SearchProductRow) · MEH-4619 (own
 *           module + `demo`, 21/12/2026, the /join live card from the
 *           QuickFood review) · 21/12/2026 the business page's − n +
 *           counter instead of a button and a pop-up (Sapir, decision card).
 */

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import OrderStepper from "@/components/public/OrderStepper";
import ProductPrice from "@/components/ProductPrice";
import ProductThumb from "@/components/ui/ProductThumb";
import SmallTitle from "@/components/ui/SmallTitle";
import { producerPath } from "@/lib/producer-path";
import { readSavedCart, saveCart } from "@/lib/order-cart-saved";
import { MAX_LINES, setQty } from "@/lib/order-cart";
import { quantityRule } from "@/lib/order-quantity";
import { showToast } from "@/lib/toast";
import { useStoredValue } from "@/lib/use-client-store";
import { useCityLabel } from "@/lib/place-names-context";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";

const THUMB_PX = 160;
const SMALL_THUMB_PX = 64;

/**
 * The card's body: photo, name, business, price. `textRow` is the list where
 * not every product has a photo (24/12/2026): a text card, with a small photo
 * beside the words where there is one, and never a letter square. `add` sits
 * at the end of the price line, so it costs no row of its own (Sapir 24/12);
 * the name's link is stretched over the card, under the button.
 * @param {{ card: any, textRow: boolean, href: string | null, add: import("react").ReactNode }} props
 */
function CardBody({ card, textRow, href, add }) {
  const t = useTranslations("producers.product_results");
  const intent = useIntentPrefetch();
  const cityLabel = useCityLabel();
  return (
    <div className={textRow ? "flex flex-1 items-start gap-3 p-3" : "flex flex-1 flex-col"}>
      {!textRow && <ProductThumb src={card.image_url} name={card.name} px={THUMB_PX} className="w-full aspect-square" decorative />}
      {textRow && card.image_url && <ProductThumb src={card.image_url} name={card.name} px={SMALL_THUMB_PX} className="w-16 h-16 shrink-0" decorative />}
      <div className={`flex flex-1 min-w-0 flex-col gap-0.5 ${textRow ? "self-stretch" : "p-3"}`}>
        <span className="font-medium text-text line-clamp-2 transition-colors duration-fast ease-quart group-hover:text-primary" data-testid="search-product-name">
          {href ? (
            <Link prefetch={false} {...intent(href)} href={href} className="focus:outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary">
              {card.name}
            </Link>
          ) : card.name}
        </span>
        <span className="text-xs text-fg-muted line-clamp-1" data-testid="search-product-business">
          {card.producer_city ? t("business_in_city", { business: card.producer_name, city: cityLabel(card.producer_city) }) : card.producer_name}
        </span>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-1 pt-1">
          <SmallTitle as="span">
            <ProductPrice product={card} />
          </SmallTitle>
          {add}
        </div>
      </div>
    </div>
  );
}

/**
 * @param {{ card: any, demo?: boolean, textRow?: boolean }} props
 *   `demo`: no link and no cart; the counter moves on screen only.
 *   `textRow`: the caller's answer for its whole list (a photo missing somewhere);
 *   alone (the /join demo) the card answers for itself.
 */
export default function SearchProductCard({ card, demo = false, textRow }) {
  const t = useTranslations("producers.product_results");
  const tError = useTranslations("error");
  const asText = textRow ?? !card.image_url;
  const producerId = String(card.producer_id);
  const key = String(card.id);
  const [demoQty, setDemoQty] = useState(0);
  const href = producerPath({ slug: card.producer_slug, id: card.producer_id }) || "/producers";
  // The count this browser's cart holds, followed live: a change on /cart, in
  // another tab or on the business page shows here too, also after Back to a
  // kept-alive search page. 0 on the server and while hydrating.
  const readQty = useCallback(() => readSavedCart(producerId)?.[key] ?? 0, [producerId, key]);
  const savedQty = useStoredValue(readQty, 0);
  const qty = demo ? demoQty : savedQty;
  // Sapir 21/12 (decision card, Baymard grocery research): «הוספה», then
  // − n + in place, the same control as the business page (OrderStepper); no
  // pop-up, except when the cart is full and the tap changed nothing.
  /** @param {string} _id @param {number} next */
  const onChange = (_id, next) => {
    if (demo) {
      // MEH-4619: the demo writes nothing, so no cart of a real business fills up.
      setDemoQty(Math.max(0, next));
      return;
    }
    const current = readSavedCart(producerId) ?? {};
    const updated = setQty(current, { id: key, qty: next });
    // «+» stops itself at the per-item cap (OrderStepper), so a refusal here
    // is the order's line cap: say the number and the way out.
    if (updated === current) {
      showToast.info(t("cart_full", { business: card.producer_name, max: MAX_LINES }), {
        action: { label: t("to_cart"), href },
      });
      return;
    }
    // notifies the store, so qty follows. Storage full or blocked (private
    // mode): nothing was kept, so the counter stays and the shopper is told.
    if (!saveCart(producerId, updated)) {
      showToast.error(tError("generic"), { action: { label: t("to_cart"), href } });
    }
  };
  return (
    // MEH-4467: with a mouse the card answers like a business card (docs/DESIGN.md
    // «Hover», LOCKED: name and border turn primary, no shadow); the demo is no link.
    <article className={`relative flex h-full flex-col rounded-lg border border-border bg-surface overflow-hidden ${demo ? "" : "group transition-colors duration-fast ease-quart hover:border-primary"}`} data-testid="search-product-card" {...(demo ? {} : { "data-cart-fly": "" })}>
      <CardBody
        card={card}
        textRow={asText}
        href={demo ? null : href}
        add={card.in_stock === false ? (
          // Sold out: the words the business page shows, in the same place.
          <span className="ms-auto">
            <OrderStepper product={{ id: key, name: card.name, in_stock: false }} qty={0} onChange={onChange} compact />
          </span>
        ) : card.can_add && (
          // -mb-2: the control sits partly in the bottom padding, and never over
          // the business name (the filled counter is the full 44px).
          <div className="relative z-10 -mb-2 -me-2 ms-auto" data-testid="search-product-add">
            <OrderStepper product={{ id: key, name: card.name, in_stock: true }} qty={qty} onChange={onChange} rule={quantityRule(card)} compact />
          </div>
        )}
      />
    </article>
  );
}
