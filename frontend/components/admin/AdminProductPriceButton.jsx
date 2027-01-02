// @ts-check
"use client";

/**
 * Module:   AdminProductPriceButton
 * Purpose:  «מחיר» on one product row of the admin edit page: opens «מ-» and
 *           «עד» for that product, with «שמירה» and «בלי מחיר», on any
 *           business, a page with an owner included (Sandra 27/11).
 * Touches:  PUT /admin/producers/{id}/products/{product_id}/price
 *           (admin_product_organize.py admin_set_product_price, MEH-3942).
 * Does NOT: change the unit (the route keeps it when none is sent), the
 *           name, or anything else.
 * Related:  lib/admin-product-price.js (the price rule, shared with the add
 *           form); DraftProductsPanel.jsx and AdminProductImagesPanel.jsx.
 * History:  MEH-3943 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import PriceJumpAsk from "@/components/dashboard/PriceJumpAsk";
import { usePriceJumpAsk } from "@/lib/use-price-jump-ask"; // MEH-4821
import useAdminProductSave from "@/components/admin/useAdminProductSave";
import { DraftProductSchema } from "@/lib/api-responses-admin";
import { focusFirstError, priceErrors, pricePayload } from "@/lib/admin-product-price";
import Input from "@/components/ui/Input";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { MARKET } from "@/lib/site-region";

/** @param {unknown} v */
const asField = (v) => (v === null || v === undefined ? "" : String(Number(v)));

/**
 * @param {{ producerId: string, product: { id: string, name: string,
 *   price_min?: unknown, price_max?: unknown }, onSaved: (patch: object) => void }} props
 */
export default function AdminProductPriceButton({ producerId, product, onSaved }) {
  const t = useTranslations("admin.producers.draft_products");
  const tForm = useTranslations("settings.products.form");
  const tErr = useTranslations("settings.products.errors");
  const tCommon = useTranslations("admin.common");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ price_min: "", price_max: "" });
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const { saving, error, setError, run } = useAdminProductSave();
  const priceJump = usePriceJumpAsk();

  /** @param {{ price_min: string, price_max: string }} f */
  const send = async (f) => {
    const next = priceErrors(f, tErr);
    setErrors(next);
    if (Object.keys(next).length) {
      focusFirstError(next, [["price_min", `admin-price-min-${product.id}`], ["price_max", `admin-price-max-${product.id}`]]);
      return;
    }
    const body = pricePayload(f);
    const sure = priceJump.sure([
      { name: product.name, before: asField(product.price_min), after: body.price_min },
      { name: product.name, before: asField(product.price_max), after: body.price_max },
    ]);
    if (sure && !(await sure)) return;
    const saved = await run(async () => {
      const r = await api.put(`/admin/producers/${producerId}/products/${product.id}/price`, body);
      const parsed = DraftProductSchema.safeParse(r.data);
      onSaved(parsed.success ? { price_min: parsed.data.price_min, price_max: parsed.data.price_max } : body);
    });
    if (saved) setOpen(false);
  };

  if (!open) {
    return (
      <Button
        type="button"
        variant="outlined"
        size="sm"
        data-testid="admin-product-price"
        aria-label={t("price_aria", { name: product.name })}
        onClick={() => {
          setForm({ price_min: asField(product.price_min), price_max: asField(product.price_max) });
          setErrors({});
          setError("");
          setOpen(true);
        }}
      >
        {t("price")}
      </Button>
    );
  }

  /** @param {"price_min" | "price_max"} key */
  const field = (key) => (/** @type {any} */ e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  return (
    <form
      noValidate
      className="w-full flex flex-col gap-2"
      data-testid="admin-product-price-form"
      onSubmit={(e) => {
        e.preventDefault();
        send(form);
      }}
    >
      <span className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input
          id={`admin-price-min-${product.id}`}
          type="number"
          inputMode="decimal"
          label={tForm("price_min_label")}
          startAdornment={MARKET.currencySymbol}
          placeholder={tForm("price_min_placeholder")}
          value={form.price_min}
          onChange={field("price_min")}
          error={errors.price_min}
        />
        <Input
          id={`admin-price-max-${product.id}`}
          type="number"
          inputMode="decimal"
          label={`${tForm("price_max_label")} (${tForm("price_max_optional_suffix")})`}
          startAdornment={MARKET.currencySymbol}
          placeholder={tForm("price_max_placeholder")}
          value={form.price_max}
          onChange={field("price_max")}
          error={errors.price_max}
        />
      </span>
      {error && <InlineMessage data-testid="admin-product-price-error">{error}</InlineMessage>}
      <ActionRow>
        <Button type="submit" variant="primary" size="sm" busy={saving} data-testid="admin-product-price-save">
          {tCommon("save")}
        </Button>
        <Button
          type="button"
          variant="outlined"
          size="sm"
          busy={saving}
          data-testid="admin-product-price-clear"
          onClick={() => send({ price_min: "", price_max: "" })}
        >
          {t("no_price")}
        </Button>
        <Button type="button" variant="outlined" size="sm" disabled={saving} onClick={() => setOpen(false)}>
          {tCommon("cancel")}
        </Button>
      </ActionRow>
      <PriceJumpAsk ask={priceJump.ask} />
    </form>
  );
}
