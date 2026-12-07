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

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Button from "@/components/ui/Button";
import serverConstants from "@/lib/server-constants.json";

// The closed list is the server's (RESCUE_REASONS), never retyped here.
const RESCUE_REASONS = /** @type {string[]} */ (serverConstants.rescue_reasons);
const OTHER = "other";

/** @typedef {{ kind: "bag" | "item", productId: string, name: string, description: string, imageUrl: string, reason: string }} RescueItem */

/** @type {RescueItem} */
export const EMPTY_ITEM = { kind: "bag", productId: OTHER, name: "", description: "", imageUrl: "", reason: "" };

/**
 * The POST fields for the item half of the form. A bag sends none: its reason
 * would be stored and never shown (review, MEH-4421).
 * @param {RescueItem} item
 */
export function itemPayload(item) {
  if (item.kind !== "item") return {};
  const fromList = item.productId !== OTHER;
  return {
    ...(item.reason ? { reason: item.reason } : {}),
    ...(fromList ? { product_id: item.productId } : {}),
    // The name field is hidden once a product is picked, so a name typed
    // before that is never sent: the server names the item by the product.
    ...(!fromList && item.name.trim() ? { item_name: item.name.trim() } : {}),
    ...(item.description.trim() ? { item_description: item.description.trim() } : {}),
    ...(item.imageUrl ? { item_image_url: item.imageUrl } : {}),
  };
}

/** @param {{ value: RescueItem, onChange: (next: RescueItem) => void }} props */
export default function RescueItemFields({ value, onChange }) {
  const t = useTranslations("rescue.dashboard.item");
  const tReason = useTranslations("rescue.reason");
  const [products, setProducts] = useState(/** @type {any[]} */ ([]));
  const [uploading, setUploading] = useState(false);
  const set = (/** @type {Partial<RescueItem>} */ patch) => onChange({ ...value, ...patch });

  useEffect(() => {
    let alive = true;
    api
      .get("/producers/me/products")
      .then((r) => {
        // Drafts are already left out by this route (producer_me, MEH-2312);
        // the publish refuses one with 404 too (MEH-4421).
        if (alive && Array.isArray(r.data)) setProducts(r.data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const upload = async (/** @type {import("react").ChangeEvent<HTMLInputElement>} */ e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await api.post("/upload/image", body);
      set({ imageUrl: res.data.url });
    } catch (err) {
      showToast.error(detailToMessage(/** @type {any} */ (err).response?.data?.detail) || t("image_failed"));
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const isItem = value.kind === "item";
  const fromList = isItem && value.productId !== OTHER;

  return (
    <div className="space-y-3" data-testid="rescue-item-fields">
      <Select
        label={t("kind_label")}
        value={value.kind}
        onChange={(e) => set({ kind: e.target.value === "item" ? "item" : "bag" })}
        data-testid="rescue-publish-kind"
      >
        <option value="bag">{t("kind_bag")}</option>
        <option value="item">{t("kind_item")}</option>
      </Select>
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
          maxLength={120}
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
            label={t("description")}
            placeholder={t("description_placeholder")}
            value={value.description}
            maxLength={200}
            onChange={(e) => set({ description: e.target.value })}
            data-testid="rescue-publish-item-description"
          />
          <div className="font-body-sm text-sm">
            <span className="block">{t("image")}</span>
            {value.imageUrl ? (
              <div className="flex items-center gap-3 mt-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- upload preview, as RecipeForm */}
                <img src={value.imageUrl} alt={t("image")} className="w-16 h-16 object-cover rounded-sm border border-border" />
                <Button type="button" variant="outlined" size="sm" onClick={() => set({ imageUrl: "" })}>
                  {t("image_remove")}
                </Button>
              </div>
            ) : (
              <label className="inline-flex items-center mt-1 text-sm border border-dashed border-border rounded-sm px-4 py-3 cursor-pointer focus-within:ring-2 focus-within:ring-primary">
                <input type="file" accept="image/*" className="sr-only" disabled={uploading} onChange={upload} data-testid="rescue-publish-item-image" />
                {uploading ? t("image_uploading") : t("image_upload")}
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
  return (item.name.match(/[א-תa-zA-Z]/g) || []).length < 3;
}
