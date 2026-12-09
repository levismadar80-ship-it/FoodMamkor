// @ts-check
"use client";

/**
 * Module:   AdminProductHideButton
 * Purpose:  «הסתרה מהעמוד» / «החזרה לעמוד» on one product row of the admin
 *           edit page: the admin takes a wrong, duplicate or unfit product off
 *           a live page, a page with an owner included, and can bring it
 *           back. Hidden rows read «מוסתר מהעמוד».
 * Touches:  PUT /admin/producers/{id}/products/{product_id}/hidden
 *           (admin_product_organize.py admin_set_product_hidden).
 * Does NOT: delete (only DraftProductsPanel deletes, on a page with no owner),
 *           or tell the owner (her dashboard marks the product,
 *           ProductsSection «hidden_by_admin»).
 * Related:  DraftProductsPanel.jsx and AdminProductImagesPanel.jsx (the two
 *           lists that render it; each lists hidden rows from
 *           `hidden_products`).
 * History:  MEH-3926 (creation; Fischgrund 27/11, «תוספת ללחם»).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { z } from "zod";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";

// Rule 19: the route answers the product with its hidden time (or null).
const HiddenResultSchema = z.object({ hidden_by_admin_at: z.string().nullable() });

/**
 * @param {{ producerId: string, productId: string, name: string,
 *   hiddenAt: string | null, onChange: (hiddenAt: string | null) => void }} props
 */
export default function AdminProductHideButton({ producerId, productId, name, hiddenAt, onChange }) {
  const t = useTranslations("admin.producers.draft_products");
  const tErr = useTranslations("settings.products.errors");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const hidden = Boolean(hiddenAt);

  const toggle = async () => {
    setSaving(true);
    setError("");
    try {
      const r = await api.put(`/admin/producers/${producerId}/products/${productId}/hidden`, { hidden: !hidden });
      const parsed = HiddenResultSchema.safeParse(r.data);
      // A 200 that fails the schema still saved: show the state asked for.
      onChange(parsed.success ? parsed.data.hidden_by_admin_at : hidden ? null : new Date().toISOString());
    } catch (err) {
      setError(detailToMessage(err?.response?.data?.detail) || tErr("save_failed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outlined"
        size="sm"
        data-testid={hidden ? "admin-product-show" : "admin-product-hide"}
        aria-label={t(hidden ? "show_aria" : "hide_aria", { name })}
        disabled={saving}
        onClick={toggle}
      >
        {t(hidden ? "show" : "hide")}
      </Button>
      {error && <InlineMessage data-testid="admin-product-hide-error">{error}</InlineMessage>}
    </span>
  );
}
