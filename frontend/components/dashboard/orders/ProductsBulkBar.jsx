// @ts-check
"use client";

/**
 * Module:   ProductsBulkBar
 * Purpose:  «בחירת כמה» in the orders tab's products card (MEH-4344): with
 *           products ticked, one tap opens, closes, marks sold out or back in
 *           stock, or sets how far ahead to order, for all of them at once.
 *           The bulk-action bar of Shopify's product list.
 * Touches:  PATCH /producers/me/products/ordering, through
 *           lib/orderable-products.js `saveProductsOrderingBulk`.
 * Does NOT: hold the selection (OrderProductsCard.jsx does), or clear «כמה
 *           זמן מראש» (the server's bulk route only sets a number; a row's own
 *           field clears it). A product with no price is not opened; the bar
 *           says how many and where to add the price.
 * Related:  OrderProductsCard.jsx, LeadDaysField.jsx (LEAD_DAY_CHOICES),
 *           backend/app/routers/product_order_offer.py (patch_products_ordering)
 * History:  MEH-4344 (creation, 06/12/2026)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Select from "@/components/ui/Select";
import { LEAD_DAY_CHOICES } from "@/components/dashboard/orders/LeadDaysField";
import { detailToMessage } from "@/lib/errors";
import { saveProductsOrderingBulk } from "@/lib/orderable-products";

/** The four one-tap actions, in the order the bar shows them. */
const ACTIONS = [
  { key: "bulk_open", change: { is_orderable: true } },
  { key: "bulk_close", change: { is_orderable: false } },
  { key: "bulk_sold_out", change: { in_stock: false } },
  { key: "bulk_in_stock", change: { in_stock: true } },
];

/**
 * @param {{ selected: string[], visible: string[], onSelect: (ids: string[]) => void, onSaved: (products: any[], ids: string[]) => void }} props
 *   selected: the ticked ids the search shows. visible: the ids the search
 *   shows now, which «בחירת הכל» ticks. onSaved: the whole list as the
 *   server answered, and the ids this call changed.
 */
export default function ProductsBulkBar({ selected, visible, onSelect, onSaved }) {
  const t = useTranslations("dashboard.producer.orders.products");
  const tOrders = useTranslations("dashboard.producer.orders");
  // «בחירת הכל» / «ביטול הבחירה» already exist; one key per string (messages-hygiene).
  const tPay = useTranslations("dashboard.producer.payment_info");
  const tOrganize = useTranslations("settings.products.organize");
  const [state, setState] = useState(/** @type {{ busy?: boolean, error?: string, saved?: number, needsPrice?: number }} */ ({}));
  const none = selected.length === 0;
  const allShown = visible.length > 0 && visible.every((id) => selected.includes(id));

  const apply = async (/** @type {{ is_orderable?: boolean, in_stock?: boolean, lead_days?: number }} */ change) => {
    if (none || state.busy) return;
    setState({ busy: true });
    try {
      const { products, needsPrice } = await saveProductsOrderingBulk(selected, change);
      onSaved(products, selected);
      setState({ saved: selected.length - needsPrice.length, needsPrice: needsPrice.length });
    } catch (err) {
      setState({ error: detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tOrders("actions.failed") });
    }
  };

  return (
    <div className="rounded-md border border-border bg-background p-3 space-y-2" data-testid="products-bulk-bar">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-text" aria-live="polite" data-testid="products-bulk-count">
          {t("selected", { n: selected.length })}
        </p>
        <Button
          size="sm"
          variant="text"
          onClick={() => onSelect(allShown ? [] : visible)}
          data-testid="products-select-all"
        >
          {allShown ? tOrganize("clear_selection") : tPay("select_all")}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {ACTIONS.map(({ key, change }) => (
          <Button
            key={key}
            size="sm"
            variant="outlined"
            disabled={none || Boolean(state.busy)}
            onClick={() => apply(change)}
            data-testid={`products-${key}`}
          >
            {t(key)}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Select
          id="products-bulk-lead"
          label={t("bulk_lead")}
          inline
          size="xs"
          className="max-w-full min-h-touch"
          value=""
          disabled={none}
          // Not disabled while saving: that drops keyboard focus. apply() waits.
          aria-busy={Boolean(state.busy)}
          onChange={(/** @type {any} */ e) => e.target.value && apply({ lead_days: Number(e.target.value) })}
          data-testid="products-bulk-lead"
        >
          <option value="">{t("bulk_lead_pick")}</option>
          {LEAD_DAY_CHOICES.map((n) => (
            <option key={n} value={String(n)}>{t("lead_option", { n })}</option>
          ))}
        </Select>
      </div>
      {state.error && <InlineMessage tone="error">{state.error}</InlineMessage>}
      {Boolean(state.saved) && (
        <p className="text-sm text-fg-muted" role="status" data-testid="products-bulk-saved">{t("bulk_saved", { n: state.saved ?? 0 })}</p>
      )}
      {Boolean(state.needsPrice) && (
        <InlineMessage tone="info" data-testid="products-bulk-needs-price">{t("bulk_needs_price", { n: state.needsPrice ?? 0 })}</InlineMessage>
      )}
    </div>
  );
}
