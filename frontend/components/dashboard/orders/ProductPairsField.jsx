// @ts-check
"use client";
/**
 * Module:   ProductPairsField
 * Purpose:  «מתאים גם» on a product's row in the orders tab: the owner names
 *           up to three of her other products, and the order sheet offers them
 *           to whoever orders this one.
 * Does NOT: save (the row does, through its save), or list a product one tap
 *           cannot add (closed, sizes, add-ons, alcohol): the server says which
 *           (`can_pair`), and one that became so since says it is not shown.
 * Related:  OrderProductsCard.jsx (the host), lib/product-pairs.js
 * History:  27/12/2026 (creation)
 */

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";

import AppliedFilterPill from "@/components/AppliedFilterPill";
import Select from "@/components/ui/Select";
import { PAIRS_MAX } from "@/lib/product-pairs";
import { uiNames } from "@/components/ui/UiNames";

/** Customers can be offered it: open for ordering, and one tap adds it. @param {any} p */
const shown = (p) => p.is_orderable && p.can_pair;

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
  const free = products.filter((p) => shown(p) && p.id !== product.id && !chosen.includes(String(p.id)));
  const canAdd = chosen.length < PAIRS_MAX && free.length > 0;
  const Title = canAdd ? "label" : "p";
  // The pressed pill (or the list, at three) leaves once the save is back:
  // focus goes to what is left of the field instead of to the page's top.
  const root = useRef(/** @type {HTMLDivElement | null} */ (null));
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) return;
    touched.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    /** @type {HTMLElement | null | undefined} */ (root.current?.querySelector("select, button"))?.focus();
  }, [chosen.length]);
  const change = (/** @type {string[]} */ ids) => {
    if (busy) return;
    touched.current = true;
    onSave(ids);
  };
  if (free.length === 0 && chosen.length === 0) return null;
  return (
    <div ref={root} className="space-y-1 py-1" data-testid={id}>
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
            onChange={(/** @type {any} */ e) => e.target.value && change([...chosen, e.target.value])}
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
          {chosen.map((other) => {
            const { name } = byId.get(other);
            const label = shown(byId.get(other)) ? name : t("pairs_hidden", { name });
            return (
              <li key={other} className="min-w-0 max-w-full">
                <AppliedFilterPill
                  label={label}
                  accessibleLabel={t("pairs_remove", { name: label })}
                  onRemove={() => change(chosen.filter((x) => x !== other))}
                  testId={`${id}-${other}`}
                />
              </li>
            );
          })}
        </ul>
      )}
      <p id={`${id}-hint`} className="text-xs text-fg-muted">{uiNames(t("pairs_hint", { max: PAIRS_MAX }))}</p>
    </div>
  );
}
