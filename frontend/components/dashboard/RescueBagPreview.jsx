// @ts-check
"use client";
/**
 * Module:   RescueBagPreview
 * Purpose:  The bag, or the single product, being published today, as the row
 *           customers see in the list of surprise bags.
 * States:   no price, no quantity, no product name or no business yet = null.
 * Does NOT: count or send: lib/rescue-offer-fields.js makes the fields, for
 *           the POST too.
 * Related:  components/rescue/BagRow.jsx (the customer's row) ·
 *           components/dashboard/CustomerPreview.jsx
 * History:  MEH-4821 (creation; Sapir approved it 01/01/2027)
 */
import BagRow from "@/components/rescue/BagRow";
import CustomerPreview from "@/components/dashboard/CustomerPreview";
import { ownPrice } from "@/components/dashboard/ProductDiscountField";
import { itemIncomplete, itemPayload } from "@/components/dashboard/RescueItemFields";
import { offerFields, splitItems } from "@/lib/rescue-offer-fields";
import useIsraelToday from "@/lib/use-israel-today";

/** What the server adds for a product off her list: its name, photo and regular price (services/rescue_items.py).
 * @param {any} product */
const fromProduct = (product) => ({
  item_name: product.name,
  item_image_url: product.image_url,
  value_min_agorot: ownPrice(product) ?? undefined,
});

/** @param {any} business GET /producers/me @param {any} point the pickup point */
function producerOf(business, point) {
  return {
    name: business.name,
    city: business.city,
    image_url: (business.images ?? []).find((/** @type {string | null} */ u) => u?.trim()) ?? null,
    logo_url: business.logo_url,
    avg_rating: business.avg_rating,
    reviews_count: business.reviews_count,
    location_city: point?.city,
    location_address: point?.address,
  };
}

/**
 * @param {{
 *   form: import("./RescuePublishForm").PublishForm,
 *   item: import("./RescueItemFields").RescueItem,
 *   itemsText: string, products: any[], business: any, point: any,
 * }} props
 */
export default function RescueBagPreview({ form, item, itemsText, products, business, point }) {
  const today = useIsraelToday();
  const isItem = item.kind === "item";
  const fields = offerFields(form, today, isItem);
  const readable = fields.price_agorot !== null && !Number.isNaN(fields.price_agorot) && fields.qty_total > 0;
  if (!business?.name || !readable || itemIncomplete(item)) return null;
  const product = isItem ? products.find((p) => String(p.id) === item.productId) : null;
  const offer = /** @type {any} */ ({
    ...fields,
    ...(product && fromProduct(product)),
    ...itemPayload(item),
    id: "preview",
    qty_left: fields.qty_total,
    typical_items: isItem ? [] : splitItems(itemsText),
    producer: producerOf(business, point),
  });
  return (
    <CustomerPreview testId="rescue-publish-preview">
      <BagRow offer={offer} />
    </CustomerPreview>
  );
}
