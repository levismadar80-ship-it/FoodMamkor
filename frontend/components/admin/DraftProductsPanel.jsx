// @ts-check
"use client";

import { useState } from "react";
import { useSeededState } from "@/lib/use-seeded-state";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import revealOnMount from "@/lib/reveal-on-mount";
import { DraftProductSchema } from "@/lib/api-responses-admin";
import AdminProductImageButton from "@/components/admin/AdminProductImageButton";  // MEH-3456
import { AdminProductSummary, AdminProductLiveControls } from "@/components/admin/AdminProductRowParts"; // MEH-3926
import AdminProductRenameButton from "@/components/admin/AdminProductRenameButton"; // MEH-4286
import { focusFirstError, priceErrors, pricePayload } from "@/lib/admin-product-price"; // MEH-3943
import AdminProductSizesButton from "@/components/admin/AdminProductSizesButton"; // MEH-4554
import Input from "@/components/ui/Input";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import ProductDescriptionSuggest from "@/components/ProductDescriptionSuggest"; // MEH-3479
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { MARKET } from "@/lib/site-region";
import SHARED from "@/lib/server-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";
import { uiNames } from "@/components/ui/UiNames";

/**
 * Module:   DraftProductsPanel
 * Purpose:  On an ownerless DRAFT's edit page, let the admin build the
 *           catalogue the owner will receive with the claim link: list, add
 *           (name, description, price) and delete (MEH-2321 chunk D).
 *           MEH-4286: also on a LIVE page with no owner yet (`live`), and a
 *           rename per row (AdminProductRenameButton). MEH-3943: a price
 *           editor per row; MEH-3926: on a live page, hide / show per row.
 *           MEH-4554: sizes per row (AdminProductSizesButton).
 * Touches:  POST /admin/producers/{id}/products ·
 *           PATCH + DELETE /admin/producers/{id}/products/{product_id}
 *           (producer_claim.py). All answer 409 once the page is claimed;
 *           that detail is shown verbatim. Each row's photo button
 *           (AdminProductImageButton, MEH-3456) posts to
 *           /upload/product-image/{product_id}.
 * Does NOT: set diet flags (the owner declares those herself after the claim —
 *           the server drops them too), or edit a product's text
 *           beyond its name (the owner edits from her dashboard once it's hers).
 * Related:  components/ProductsSection.jsx (the owner's editor — same field
 *           labels and validation messages, reused from settings.products),
 *           app/[locale]/admin/producers/[id]/edit/page.js (gates: a draft, or
 *           a live page with has_owner === false).
 * History:  MEH-2326; MEH-3456 (photo per product); MEH-3973 (price optional);
 *           MEH-4286 (live ownerless page, rename); MEH-4554 (sizes).
 */
/** @type {any[]} */
const NO_PRODUCTS = [];
const EMPTY_FORM = { name: "", description: "", price_min: "", price_max: "" };

function validate(f, tErr) {
  // MEH-3973: the price may be left empty (a business that does not publish
  // prices) — the page then says «מחיר בפנייה». The rule lives in
  // lib/admin-product-price.js (MEH-3943), shared with the row price editor.
  /** @type {Record<string, string>} */
  const errors = { ...priceErrors(f, tErr) };
  if (!f.name.trim()) errors.name = tErr("name_required");
  return errors;
}

/**
 * @param {{ producerId: string, initialProducts?: Array<any>, live?: boolean,
 *   onListChange?: (update: (list: any[]) => any[]) => void }} props
 *   onListChange — MEH-4467: every change to the rows, for the page's own list
 *   (the order of the products is saved for all of them, or refused).
 */
export default function DraftProductsPanel({ producerId, initialProducts = NO_PRODUCTS, live = false, onListChange }) {
  const t = useTranslations("admin.producers.draft_products");
  const tForm = useTranslations("settings.products.form");
  const tErr = useTranslations("settings.products.errors");
  const tConfirm = useTranslations("settings.products.delete_confirm");
  const tProducts = useTranslations("settings.products");
  // A new list from the page (approved imports) replaces the rows and keeps
  // what is typed in the add form (MEH-4467: it used to remount the panel).
  const [products, setRows] = useSeededState(initialProducts, () => initialProducts);
  /** @param {(list: any[]) => any[]} update */
  const setProducts = (update) => {
    setRows(update);
    onListChange?.(update);
  };
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirmId, setConfirmId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  /** @param {string} id @param {object} patch */
  const patchRow = (id, patch) => setProducts((list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const add = async (e) => {
    e.preventDefault();
    if (saving) return;
    const errors = validate(form, tErr);
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      focusFirstError(errors, [["name", "draft-product-name"], ["price_min", "draft-product-price-min"], ["price_max", "draft-product-price-max"]]);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const r = await api.post(`/admin/producers/${producerId}/products`, {
        name: form.name.trim(),
        description: form.description.trim() || null,
        ...pricePayload(form),
      });
      // Rule 19: a row without an id could never be deleted from here.
      const parsed = DraftProductSchema.safeParse(r.data);
      if (!parsed.success) {
        setError(tErr("saved_not_shown"));
        return;
      }
      setProducts((list) => [...list, { ...r.data, ...parsed.data }]);
      setForm(EMPTY_FORM);
      showToast.success(tProducts("toast_added"));
    } catch (error_) {
      setError(detailToMessage(error_?.response?.data?.detail) || tErr("save_failed"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (productId) => {
    if (deletingId) return;
    setDeletingId(productId);
    setError(null);
    try {
      await api.delete(`/admin/producers/${producerId}/products/${productId}`);
      setProducts((list) => list.filter((p) => p.id !== productId));
      setConfirmId(null);
      showToast.success(tProducts("toast_deleted"));
    } catch (error_) {
      setError(detailToMessage(error_?.response?.data?.detail) || tErr("delete_failed"));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Card as="section" padding="wide"
      data-testid="draft-products-panel"
      className="mb-6 max-w-4xl"
    >
      <Heading level={2} size={3} className="mb-2 text-primary">{t(live ? "live_title" : "title")}</Heading>
      <p className="text-sm text-muted mb-4">{t(live ? "live_intro" : "intro")}</p>

      {products.length === 0 ? (
        <p className="text-sm text-muted mb-4" data-testid="draft-products-empty">
          {t(live ? "live_empty" : "empty")}
        </p>
      ) : (
        <ul className="mb-4 divide-y divide-border" data-testid="draft-products-list">
          {products.map((p) => (
            <li
              key={p.id}
              data-testid="draft-product-row"
              className="py-3 flex flex-wrap items-center gap-x-2 gap-y-3"
            >
              {/* MEH-3456: with the photo button the row is three controls
                  wide; below sm the name takes its own line instead of being
                  truncated to one word. */}
              <AdminProductSummary product={p} />
              <AdminProductImageButton
                productId={p.id}
                name={p.name}
                imageUrl={p.image_url ?? null}
                onUploaded={(url) => patchRow(p.id, { image_url: url })}
              />
              <AdminProductRenameButton
                producerId={producerId}
                productId={p.id}
                name={p.name}
                onRenamed={(name) => patchRow(p.id, { name })}
              />
              {/* Beside the other product tools: after the price row it pushed
                  «אפשרויות» onto a row of its own on a phone. */}
              {confirmId === p.id ? (
                <div className="flex flex-wrap items-center gap-2" data-testid="draft-product-confirm">
                  <span className="text-sm">{tConfirm("title", { name: p.name })}</span>
                  <ActionRow>
                    <Button
                      type="button"
                      data-testid="draft-product-confirm-delete"
                      onClick={() => remove(p.id)}
                      busy={deletingId === p.id}
                      variant="danger" size="sm"
                    >
                      {tConfirm("confirm")}
                    </Button>
                    <Button
                      type="button"
                      onClick={() => setConfirmId(null)}
                      disabled={deletingId === p.id}
                      variant="outlined" size="sm"
                    >
                      {tConfirm("cancel")}
                    </Button>
                  </ActionRow>
                </div>
              ) : (
                <Button
                  type="button"
                  data-testid="draft-product-delete"
                  onClick={() => setConfirmId(p.id)}
                  variant="dangerOutlined" size="sm"
                >
                  {tConfirm("confirm")}
                  <span className="sr-only"> {p.name}</span>
                </Button>
              )}
              {/* MEH-3926: a draft page is not public, so there is nothing to hide. */}
              <AdminProductLiveControls
                producerId={producerId}
                product={p}
                canHide={live}
                onPatch={(patch) => patchRow(p.id, patch)}
              />
              {/* Last in the row, so its editor opens under every button
                  without reordering with CSS (VisualOrderGuard, MEH-2747). */}
              <AdminProductSizesButton product={p} onSaved={(_, saved) => patchRow(p.id, saved)} />
            </li>
          ))}
        </ul>
      )}

      {error && (
        <InlineMessage ref={revealOnMount} className="mb-4" data-testid="draft-products-error">
          {uiNames(error)}
        </InlineMessage>
      )}

      <form onSubmit={add} noValidate data-testid="draft-product-form" className="space-y-3">
        <h3 className="font-medium">{tProducts("add_heading")}</h3>
        <Input
          id="draft-product-name"
          {...serverTextLimit(SHARED.product_name_max)}
          label={tForm("name_label")}
          placeholder={tForm("name_placeholder")}
          value={form.name}
          onChange={set("name")}
          error={fieldErrors.name}
          required
        />
        <Input
          id="draft-product-description"
          {...serverTextLimit(SHARED.description_max)}
          label={tForm("description_label")}
          placeholder={tForm("description_placeholder")}
          value={form.description}
          onChange={set("description")}
        />
        <ProductDescriptionSuggest
          basePath={`/admin/producers/${producerId}`}
          idPrefix="draft-product"
          input={form}
          onUse={(d) => setForm((f) => ({ ...f, description: d }))}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            id="draft-product-price-min"
            type="number"
            inputMode="decimal"
            label={tForm("price_min_label")}
            startAdornment={MARKET.currencySymbol}
            placeholder={tForm("price_min_placeholder")}
            value={form.price_min}
            onChange={set("price_min")}
            error={fieldErrors.price_min}
          />
          <Input
            id="draft-product-price-max"
            type="number"
            inputMode="decimal"
            label={`${tForm("price_max_label")} (${tForm("price_max_optional_suffix")})`}
            startAdornment={MARKET.currencySymbol}
            placeholder={tForm("price_max_placeholder")}
            value={form.price_max}
            onChange={set("price_max")}
            error={fieldErrors.price_max}
          />
        </div>
        <p className="text-xs text-fg-muted">{uiNames(tForm("price_optional_hint"))}</p>
        <Button
          type="submit"
          data-testid="draft-product-add"
          disabled={saving}
          variant="primary" size="sm"
        >
          {saving ? tProducts("add_submitting") : tProducts("add_submit_cta")}
        </Button>
      </form>
    </Card>
  );
}
