// @ts-check
"use client";
/**
 * Module:   ProductPairsField
 * Purpose:  «מתאים גם» on a product's row in the orders tab: the owner names
 *           up to three of her other products, and the order sheet offers them
 *           to whoever orders this one.
 * Does NOT: save (the row does, through its save), or list a product that is
 *           closed for ordering: customers could not add it.
 * Related:  OrderProductsCard.jsx (the host), lib/product-pairs.js
 * History:  27/12/2026 (creation)
 */

import { useTranslations } from "next-intl";

import AppliedFilterPill from "@/components/AppliedFilterPill";
import Select from "@/components/ui/Select";
import { PAIRS_MAX } from "@/lib/product-pairs";

/**
 * @param {{ product: any, products: any[], busy: boolean, onSave: (ids: string[]) => void }} props
 *   `products`: all of her products, this one included
 */
export default function ProductPairsField({ product, products, busy, onSave }) {
  const t = useTranslations("dashboard.producer.orders.products");
  const id = `pairs-${product.id}`;
  const byId = new Map(products.map((p) => [String(p.id), p]));
  // A product deleted since is gone from the list, and from the next save.
  const chosen = /** @type {string[]} */ (product.pairs_with ?? []).map(String).filter((other) => byId.has(other));
  const free = products.filter((p) => p.is_orderable && !p.contains_alcohol && p.id !== product.id && !chosen.includes(String(p.id)));
  const canAdd = chosen.length < PAIRS_MAX && free.length > 0;
  const Title = canAdd ? "label" : "p";
  if (free.length === 0 && chosen.length === 0) return null;
  return (
    <div className="space-y-1 py-1" data-testid={id}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Title htmlFor={canAdd ? `${id}-add` : undefined} className="text-sm text-fg-muted">{t("pairs")}</Title>
        {canAdd && (
          <Select
            id={`${id}-add`}
            inline
            size="xs"
            className="max-w-full min-h-touch"
            value=""
            aria-busy={busy}
            aria-describedby={`${id}-hint`}
            onChange={(/** @type {any} */ e) => !busy && e.target.value && onSave([...chosen, e.target.value])}
            data-testid={`${id}-add`}
          >
            <option value="">{t("pairs_add")}</option>
            {free.map((p) => (
              <option key={p.id} value={String(p.id)}>{p.name}</option>
            ))}
          </Select>
        )}
      </div>
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-x-2">
          {chosen.map((other) => (
            <li key={other} className="min-w-0 max-w-full">
              <AppliedFilterPill
                label={byId.get(other).name}
                accessibleLabel={t("pairs_remove", { name: byId.get(other).name })}
                onRemove={() => !busy && onSave(chosen.filter((x) => x !== other))}
                testId={`${id}-${other}`}
              />
            </li>
          ))}
        </ul>
      )}
      <p id={`${id}-hint`} className="text-xs text-fg-muted">{t("pairs_hint", { max: PAIRS_MAX })}</p>
    </div>
  );
}
