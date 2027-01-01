// @ts-check
"use client";

/**
 * Module:   RescueItemFields
 * Purpose:  The «סל הפתעה / פריט אחד» choice in the rescue publish form, and
 *           the item's own fields: one of the business's products or «פריט
 *           אחר» with a name, a short description, a photo and the reason.
 * Does NOT: publish. RescueTab owns the form and spreads `itemPayload(item)`
 *           into its POST. Never sends a worth for an item: the server copies
 *           the product's regular price itself (MEH-4421, Supreme Court rule).
 * Related:  components/dashboard/RescueTab.jsx (the form),
 *           components/GroupBuyProductPicker.jsx (same GET /producers/me/products),
 *           backend/app/services/rescue_items.py (what the server does with it)
 * History:  MEH-4421 (creation).
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { OrganicHint } from "@/components/dashboard/ListingHints";
import { useTranslations } from "next-intl";
import useMyProducts from "@/hooks/useMyProducts";
import useImageUpload from "@/lib/image-upload";
import { agorotFromInput } from "@/lib/product-orders";
import { countLetters } from "@/lib/count-letters";
import { showToast } from "@/lib/toast";
import Input from "@/components/ui/Input";
import PillChoice from "@/components/ui/PillChoice";
import Select from "@/components/ui/Select";
import { RESCUE_KIND, useChoices } from "@/lib/choice-lists";
import Button from "@/components/ui/Button";
import serverConstants from "@/lib/server-constants.json";
import formServerConstants from "@/lib/server-form-constants.json";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190
import { MARKET } from "@/lib/site-region";

// The closed list is the server's (RESCUE_REASONS), never retyped here.
const RESCUE_REASONS = /** @type {string[]} */ (serverConstants.rescue_reasons);
const OTHER = "other";

/** @typedef {{ kind: "bag" | "item", productId: string, name: string, description: string, imageUrl: string, reason: string, regularPrice: string }} RescueItem */

/** @type {RescueItem} */
export const EMPTY_ITEM = { kind: "bag", productId: OTHER, name: "", description: "", imageUrl: "", reason: "", regularPrice: "" };

/**
 * The POST fields for the item half of the form. A bag sends none: its reason
 * would be stored and never shown (review, MEH-4421).
 * @param {RescueItem} item
 */
export function itemPayload(item) {
  if (item.kind !== "item") return {};
  const fromList = item.productId !== OTHER;
  const regularAgorot = agorotFromInput(item.regularPrice) || 0; // empty or unreadable: none is claimed
  return {
    ...(item.reason ? { reason: item.reason } : {}),
    ...(fromList ? { product_id: item.productId } : {}),
    // The name field is hidden once a product is picked, so a name typed
    // before that is never sent: the server names the item by the product.
    ...(!fromList && item.name.trim() ? { item_name: item.name.trim() } : {}),
    ...(item.description.trim() ? { item_description: item.description.trim() } : {}),
    ...(item.imageUrl ? { item_image_url: item.imageUrl } : {}),
    // «טוב שנשאר»: the regular price of an item that is not on the list. The
    // server keeps it only above the price asked; a listed product's own
    // regular price is copied by the server instead.
    ...(!fromList && regularAgorot > 0 ? { value_min_agorot: regularAgorot } : {}),
  };
}

/** @param {{ value: RescueItem, onChange: (next: RescueItem) => void }} props */
export default function RescueItemFields({ value, onChange }) {
  const t = useTranslations("rescue.dashboard.item");
  const tReason = useTranslations("rescue.reason");
  // Shared strings, not copies (messages-hygiene-guard): the same words
  // already live under these keys.
  const tShared = useTranslations();
  const products = useMyProducts(); // drafts already left out by the route
  const { uploading, pick } = useImageUpload({ words: { failed: t("image_failed") }, onError: (m) => m && showToast.error(m) });
  const set = (/** @type {Partial<RescueItem>} */ patch) => onChange({ ...value, ...patch });


  const upload = (/** @type {import("react").ChangeEvent<HTMLInputElement>} */ e) => pick(e, (imageUrl) => set({ imageUrl }));

  const isItem = value.kind === "item";
  const fromList = isItem && value.productId !== OTHER;

  return (
    <div className="space-y-3" data-testid="rescue-item-fields">
      <PillChoice
        layout="tiles"
        label={t("kind_label")}
        value={value.kind}
        options={useChoices(RESCUE_KIND)}
        onChange={(kind) => set({ kind: kind === "item" ? "item" : "bag" })}
        testId="rescue-publish-kind"
      />
      {isItem && products.length > 0 && (
        <Select
          label={t("product")}
          value={value.productId}
          onChange={(e) => set({ productId: e.target.value })}
          data-testid="rescue-publish-product"
        >
          <option value={OTHER}>{t("product_other")}</option>
          {products.map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.name}
            </option>
          ))}
        </Select>
      )}
      {isItem && !fromList && (
        <Input
          label={t("name")}
          placeholder={t("name_placeholder")}
          value={value.name}
          {...serverTextLimit(formServerConstants.field_max.RescueOfferCreate.item_name)}
          onChange={(e) => set({ name: e.target.value })}
          data-testid="rescue-publish-item-name"
        />
      )}
      {isItem && (
        <>
          <p className="text-xs text-fg-muted" data-testid="rescue-publish-price-note">
            {fromList ? t("price_from_product") : t("price_free_typed")}
          </p>
          <Input
            label={tShared("recipes.form.description_label")}
            placeholder={t("description_placeholder")}
            value={value.description}
            {...serverTextLimit(formServerConstants.field_max.RescueOfferCreate.item_description)}
            onChange={(e) => set({ description: e.target.value })}
            data-testid="rescue-publish-item-description"
          />
          <OrganicHint texts={[value.name, value.description]} />
          <p className="text-xs text-fg-muted" data-testid="rescue-publish-personal-text-note">
            {t("personal_text_note")}
          </p>
          {!fromList && (
            <Input
              label={t("regular_price")}
              startAdornment={MARKET.currencySymbol}
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={value.regularPrice}
              onChange={(e) => set({ regularPrice: e.target.value })}
              helperText={t("regular_price_helper")}
              data-testid="rescue-publish-regular-price"
            />
          )}
          <div className="font-body-sm text-sm">
            <span className="block">{t("image")}</span>
            {value.imageUrl ? (
              <div className="flex items-center gap-3 mt-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- upload preview, as RecipeForm */}
                <img src={optimizeCloudinary(value.imageUrl, { width: 320 })} alt={t("image")} className="w-16 h-16 object-cover rounded-sm border border-border" />
                <Button type="button" variant="outlined" size="sm" onClick={() => set({ imageUrl: "" })}>
                  {tShared("producer.detail.custom_request.photo_remove")}
                </Button>
              </div>
            ) : (
              <label className="inline-flex items-center mt-1 text-sm border border-dashed border-border rounded-sm px-4 py-3 cursor-pointer focus-within:ring-2 focus-within:ring-primary">
                <input type="file" accept="image/*" className="sr-only" disabled={uploading} onChange={upload} data-testid="rescue-publish-item-image" />
                {uploading ? tShared("dashboard.producer.kashrut.uploading") : t("image_upload")}
              </label>
            )}
          </div>
        </>
      )}
      {isItem && (
      <Select
        label={t("reason")}
        value={value.reason}
        onChange={(e) => set({ reason: e.target.value })}
        data-testid="rescue-publish-reason"
      >
        <option value="">{t("reason_none")}</option>
        {RESCUE_REASONS.map((r) => (
          <option key={r} value={r}>
            {tReason(r)}
          </option>
        ))}
      </Select>
      )}
    </div>
  );
}

/**
 * True when the item half cannot be published yet: «פריט אחר» needs a name
 * (≥3 letters, as the server's MEH-555 check), or it would go out as a bag.
 * @param {RescueItem} item
 */
export function itemIncomplete(item) {
  if (item.kind !== "item" || item.productId !== OTHER) return false;
  return countLetters(item.name) < 3;
}
