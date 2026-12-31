// @ts-check
"use client";

/**
 * Module:   ProductPhotosPanel
 * Purpose:  At the top of the owner's products card: how many products have no
 *           photo, and, when opened, those products alone with an upload button
 *           on each. The photo is saved on its product at once. The weekly
 *           email and the insights page open it by #product-photos.
 * Touches:  POST /upload/image, then PUT /producers/me/products/{id} with the
 *           photo alone.
 * Does NOT: hold the products (ProductsSection does), or list one that is off
 *           the page (hidden by the admin, season over): the email and the
 *           insights page count without them too.
 * Related:  components/ProductsSection.jsx · lib/dashboard-edit-anchors.js ·
 *           backend/app/services/weekly_owner_summary.py (the link).
 * History:  MEH-4467 (creation, Sapir 29/12/2026: in the dashboard, not by a
 *           personal link).
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { CaretUp } from "@phosphor-icons/react";
import api from "@/lib/api";
import useImageUpload from "@/lib/image-upload";
import { withSeen } from "@/lib/use-seen";
import { hasNumericPrice } from "@/lib/product-price";
import { priceLabelText } from "@/lib/utils";
import ProductPrice from "@/components/ProductPrice";
import { seasonOver } from "@/components/dashboard/ProductSeasonField";
import Button, { buttonLook } from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import ProductThumb from "@/components/ui/ProductThumb";

const THUMB_PX = 56;

/**
 * @param {{
 *   products: any[],
 *   today: string,
 *   asked?: boolean,
 *   live?: boolean,
 *   hidden?: boolean,
 *   onSaved: (product: any) => void,
 * }} props
 *   asked: a link led here, so the list starts open.
 *   live: the shop is public, so a photo shows to customers at once.
 *   hidden: a product form is open. Kept mounted, so an upload that runs ends.
 */
export default function ProductPhotosPanel({ products, today, asked = false, live = false, hidden = false, onSaved }) {
  const t = useTranslations("settings.products.photos");
  const tCommon = useTranslations("common.aria"); // «סגירה»
  const listId = useId();
  const [toggled, setToggled] = useState(/** @type {boolean | null} */ (null));
  // A row stays after its photo is in, so the owner sees it and can replace it.
  const [done, setDone] = useState(/** @type {any[]} */ ([]));
  const open = toggled ?? asked;

  const shown = products.filter((p) => !p.hidden_by_admin_at && !seasonOver(p, today));
  const missing = shown.filter((p) => !p.image_url).length;
  if (shown.length === 0 || (missing === 0 && !open)) return null;
  const rows = shown.filter((p) => !p.image_url || done.includes(p.id));

  return (
    <section hidden={hidden} aria-labelledby={`${listId}-title`} className="mb-5 border-b border-border pb-5" data-testid="product-photos">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-40">
          <Heading level={4} size={4} id={`${listId}-title`}>{t("heading")}</Heading>
          <p className="text-sm text-fg-muted" aria-live="polite" data-testid="product-photos-count">
            {missing === 0 ? t("all_done") : t("missing", { count: missing })}
            {missing > 0 && live && open && ` ${t("live_note")}`}
          </p>
        </div>
        <Button type="button" variant={open ? "text" : "outlined"} size="sm" aria-expanded={open} aria-controls={listId} onClick={() => setToggled(!open)}>
          {open ? tCommon("close") : t("open")}
          {open && <CaretUp size={14} aria-hidden="true" />}
        </Button>
      </div>
      <ul id={listId} hidden={!open} className="mt-2 divide-y divide-border">
        {open && rows.map((product) => (
          <MissingPhotoRow
            key={product.id}
            product={product}
            onSaved={(saved) => {
              setDone((ids) => (ids.includes(saved.id) ? ids : [...ids, saved.id]));
              onSaved(saved);
            }}
          />
        ))}
      </ul>
    </section>
  );
}

/** @param {{ product: any, onSaved: (product: any) => void }} props */
function MissingPhotoRow({ product, onSaved }) {
  const t = useTranslations("settings.products");
  const tPosts = useTranslations("producer.posts"); // «הוספת תמונה»
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const { uploading, pick } = useImageUpload({
    words: { failed: t("errors.upload_failed_fallback"), type: t("errors.upload_type"), size: t("errors.upload_size") },
    onError: (message) => setError(message),
  });
  const idle = product.image_url ? t("photos.replace") : tPosts("image_cta");
  const action = uploading ? t("form.image_uploading") : idle;

  return (
    <li className="py-3" data-testid="product-photos-row">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="own-direction break-words text-sm font-medium text-text">{product.name}</p>
          {(hasNumericPrice(product) || product.price_range) && (
            <p className="text-xs text-fg-muted">
              {hasNumericPrice(product) ? <ProductPrice product={product} /> : priceLabelText(product.price_range)}
            </p>
          )}
        </div>
        {/* sr-only, not hidden, keeps the input in the tab order (MEH-2033). */}
        <label className={`${buttonLook(product.image_url ? "text" : "outlined", "sm")} shrink-0 cursor-pointer focus-within:ring-2 focus-within:ring-primary ${uploading ? "opacity-60" : ""}`}>
          {action}
          <input
            type="file"
            accept="image/*"
            data-testid="product-photos-input"
            className="sr-only"
            aria-label={`${action}: ${product.name}`}
            disabled={uploading}
            onChange={(e) =>
              pick(e, async (image_url) => {
                const saved = await api.put(`/producers/me/products/${product.id}`, withSeen({ image_url }, product));
                onSaved(saved.data);
              })
            }
          />
        </label>
        {product.image_url && <ProductThumb src={product.image_url} name={product.name} px={THUMB_PX} decorative className="h-14 w-14 rounded-md" />}
      </div>
      {error && <InlineMessage size="xs" className="mt-1">{error}</InlineMessage>}
    </li>
  );
}
