// @ts-check
"use client";
/**
 * Module:   IngredientList
 * Purpose:  The ingredients of one batch, one by one (MEH-4124): a finished
 *           one is a single row, and one at a time is open for editing. Only
 *           the price of the package is a must.
 * Does NOT: hold the list (lib/use-pricing-sheet.js) or compute
 *           (lib/pricing-ingredients.js).
 * Related:  components/PricingCalculator.jsx, lib/offer-undo.js
 */
import { useId, useState } from "react";
import { flushSync } from "react-dom";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import OptionalMark from "@/components/ui/OptionalMark";
import Pressable from "@/components/ui/Pressable";
import Select from "@/components/ui/Select";
import { MARKET } from "@/lib/site-region";
import { formatPrice } from "@/lib/utils";
import { parseCostInput } from "@/lib/pricing-calculator";
import { ingredientCost, isBlank, newIngredient, UNIT_KEYS, unitsLike, withPackUnit } from "@/lib/pricing-ingredients";

/** @typedef {import("@/lib/pricing-ingredients").Ingredient} Ingredient */
/** @typedef {import("@/lib/pricing-ingredients").Unit} Unit */
/** @typedef {(k: string, v?: Record<string, string | number>) => string} T */

/** The wide field and the narrow one beside it, the same in every line of the
 * editor. Enlarged text puts the narrow one under it, instead of squeezing the name. */
const PAIR = "flex flex-wrap items-start gap-2 [&>*]:min-w-0 [&>:first-child]:flex-[1_1_5rem] [&>:last-child]:w-[6.5rem] [&>:last-child]:max-w-full";
/** A number starts where its label starts, as a price does. */
const AMOUNT_SIDE = "text-end [html[dir=ltr]_&]:text-start";

/** An amount and the unit it is written in. Neither amount is a must, but one
 * without the other is: `missing` puts the star on the empty one. @param {{ label: string, value: string, unit: Unit, units: Unit[], missing: boolean, error?: string, onValue: (v: string) => void, onUnit: (u: Unit) => void, t: T }} props */
function Amount({ label, value, unit, units, missing, error, onValue, onUnit, t }) {
  return (
    <div className={PAIR}>
      <Input label={label} required={missing} type="text" inputMode="decimal" dir="ltr" className={AMOUNT_SIDE} autoComplete="off" value={value} error={error} onChange={(e) => onValue(e.target.value)} />
      {/* One unit to choose from is not a choice. */}
      {units.length === 1
        ? <p className="mt-6 flex min-h-touch items-center text-base text-text">{t(`items.units.${unit}`)}</p>
        : (
          <Select size="md" label={t("items.unit")} aria-label={`${label}, ${t("items.unit")}`} value={unit} onChange={(/** @type {any} */ e) => onUnit(e.target.value)}>
            {units.map((u) => <option key={u} value={u}>{t(`items.units.${u}`)}</option>)}
          </Select>
        )}
    </div>
  );
}

/** @param {string} filled @param {string} empty */
const onlyOne = (filled, empty) => filled.trim() !== "" && empty.trim() === "";

/** The open row. @param {{ item: Ingredient, nameId: string, onItem: (i: Ingredient) => void, onDone: () => void, onRemove: () => void, t: T }} props */
function IngredientEditor({ item, nameId, onItem, onDone, onRemove, t }) {
  const cost = ingredientCost(item);
  const half = onlyOne(item.pack, item.used) || onlyOne(item.used, item.pack);
  const bad = (/** @type {string} */ raw) => (Number.isNaN(parseCostInput(raw)) ? t("invalid") : undefined);
  return (
    <div className="grid grid-cols-1 gap-3 rounded-md border border-primary p-3" data-testid="pricing-item-editor">
      <div className={PAIR}>
        <Input id={nameId} label={<>{t("items.name")} <OptionalMark /></>} placeholder={t("items.name_placeholder")} autoComplete="off" value={item.name} onChange={(e) => onItem({ ...item, name: e.target.value })} />
        <Input label={t("items.price")} required type="text" inputMode="decimal" dir="ltr" autoComplete="off" startAdornment={MARKET.currencySymbol} value={item.price} error={bad(item.price)} onChange={(e) => onItem({ ...item, price: e.target.value })} />
      </div>
      <Amount label={t("items.pack")} value={item.pack} unit={item.packUnit} units={UNIT_KEYS} missing={onlyOne(item.used, item.pack)} error={bad(item.pack)} onValue={(pack) => onItem({ ...item, pack })} onUnit={(u) => onItem(withPackUnit(item, u))} t={t} />
      <Amount label={t("items.used")} value={item.used} unit={item.usedUnit} units={unitsLike(item.packUnit)} missing={onlyOne(item.pack, item.used)} error={bad(item.used)} onValue={(used) => onItem({ ...item, used })} onUnit={(usedUnit) => onItem({ ...item, usedUnit })} t={t} />
      <p role="status" className={cost === null ? "text-sm text-fg-muted" : "font-semibold text-text"} data-testid="pricing-item-cost">
        {cost === null ? t(half ? "items.missing" : "items.amounts_helper") : t("items.cost", { cost: formatPrice(cost) ?? "" })}
      </p>
      <div className="flex items-center justify-between gap-3">
        <Button type="button" size="sm" variant="secondary" onClick={onDone}>{t("items.done")}</Button>
        {!isBlank(item) && <Button type="button" size="sm" variant="text" onClick={onRemove}>{t("items.remove")}</Button>}
      </div>
    </div>
  );
}

/** «350 גרם», «יחידה אחת». @param {Ingredient} item @param {T} t */
function usedText(item, t) {
  const count = parseCostInput(item.used);
  if (item.usedUnit === "unit" && !Number.isNaN(count)) return t("items.used_units", { count });
  return `${item.used} ${t(`items.units.${item.usedUnit}`)}`;
}

/** A finished ingredient. @param {{ item: Ingredient, onOpen: () => void, t: T }} props */
function IngredientRow({ item, onOpen, t }) {
  const cost = ingredientCost(item);
  return (
    <Pressable onClick={onOpen} data-testid="pricing-item" className="focus-ring flex min-h-12 w-full items-center gap-3 rounded-md border border-border px-3 py-2 text-start hover:bg-primary/5">
      <span className="min-w-0 flex-1 break-words">
        {/* Each its own <bdi>: «70%» beside «150» would read as one number. */}
        <bdi className="font-medium text-text">{item.name.trim() || t("items.name")}</bdi>
        {item.used.trim() !== "" && <bdi className="ms-2 text-sm text-fg-muted">{usedText(item, t)}</bdi>}
      </span>
      <span className={cost === null ? "shrink-0 text-sm text-error" : "shrink-0 font-semibold text-text"}>{cost === null ? t(item.price.trim() === "" ? "items.missing_price" : "items.missing") : formatPrice(cost)}</span>
    </Pressable>
  );
}

/**
 * @param {{ items: Ingredient[], total: string | null,
 *   onItems: (fn: (old: Ingredient[]) => Ingredient[]) => void,
 *   onRemoved: (item: Ingredient, at: number) => void, onSum: () => void, t: T }} props
 *   total: their cost together, null while one has none · onSum: back to one sum
 */
export default function IngredientList({ items, total, onItems, onRemoved, onSum, t }) {
  const nameId = useId();
  const addId = useId();
  // A list she has just turned on opens on its first, empty row.
  const [openId, setOpenId] = useState(() => (items.length === 1 && isBlank(items[0]) ? items[0].id : null));
  const open = items.find((i) => i.id === openId);
  const filled = items.filter((i) => !isBlank(i));
  /** Drawn before the focus moves, so a phone keeps its keyboard up.
   * @param {number | null} id @param {() => void} [also] */
  const show = (id, also) => {
    flushSync(() => { also?.(); setOpenId(id); });
    document.getElementById(id === null ? addId : nameId)?.focus();
  };
  const tidy = (/** @type {number | null} */ keep) => onItems((old) => old.filter((i) => i.id === keep || !isBlank(i)));
  const add = () => {
    const next = newIngredient(items);
    show(next.id, () => onItems((old) => [...old.filter((i) => !isBlank(i)), next]));
  };
  const remove = (/** @type {Ingredient} */ item) => {
    show(null, () => onItems((old) => old.filter((i) => i.id !== item.id)));
    onRemoved(item, items.indexOf(item));
  };
  return (
    <div className="grid grid-cols-1 gap-2" data-testid="pricing-items">
      {items.length > 0 && (
        <ul className="grid grid-cols-1 gap-2">
          {items.map((item) => (
            <li key={item.id}>
              {item.id === openId
                ? <IngredientEditor item={item} nameId={nameId} t={t} onDone={() => show(null, () => tidy(null))} onRemove={() => remove(item)}
                    onItem={(next) => onItems((old) => old.map((i) => (i.id === next.id ? next : i)))} />
                : <IngredientRow item={item} onOpen={() => show(item.id, () => tidy(item.id))} t={t} />}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {!(open && isBlank(open)) && <Button id={addId} type="button" size="sm" variant="secondary" onClick={add}>{t("items.add")}</Button>}
        {!(open && !isBlank(open)) && <Button type="button" size="sm" variant="text" onClick={onSum}>{t("items.to_sum")}</Button>}
      </div>
      {/* One row already shows its own cost. */}
      {filled.length > 1 && total !== null && (
        <p className="flex justify-between gap-3 border-t border-border pt-2 font-semibold text-text" data-testid="pricing-items-total">
          <span>{t("items.total")}</span><span>{formatPrice(total)}</span>
        </p>
      )}
    </div>
  );
}
