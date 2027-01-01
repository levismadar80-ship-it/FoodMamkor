// @ts-check
"use client";

/**
 * Module:   MenuReviewRow
 * Purpose:  One product the menu reader found, editable before it is
 *           published (MEH-3430): name, description, price from/to, unit.
 *           A field the model was unsure of carries «כדאי לבדוק»; a row with
 *           no price says so and blocks the publish until one is typed.
 * Touches:  nothing — the parent (MenuImport.jsx) owns the rows.
 * Does NOT: tick an allergen or a diet label for the owner, or offer a diet
 *           label the menu did not write (that stays in the product form).
 * History:  MEH-3430 (creation); MEH-4554 (the sizes the menu lists for one
 *           product, each with its price, removable before publishing);
 *           MEH-4590 (diet labels written next to a product on the menu,
 *           offered unticked; the owner ticks the true ones; a product the
 *           page already has, a photo and suggested allergens per row).
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import SHARED from "@/lib/server-constants.json";
import { useTranslations } from "next-intl";
import { Trash } from "@phosphor-icons/react";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { PRICE_UNITS } from "@/lib/product-price";
import { formatPrice } from "@/lib/utils";
import IconButton from "@/components/ui/IconButton";
import ToggleChips from "@/components/ui/ToggleChips";
import { useChoices } from "@/lib/choice-lists";
import { DIET } from "@/lib/owner-choice-lists";
import MenuRowMatch, { defaultAction } from "@/components/MenuRowMatch";
import MenuRowPhoto from "@/components/MenuRowPhoto";
import MenuRowAllergens from "@/components/MenuRowAllergens";
import { MARKET } from "@/lib/site-region";

const UNITS = PRICE_UNITS;  // MEH-2936: one list
const MIN_PRICE = SHARED.product_price_min;
const MAX_PRICE = SHARED.product_price_max;

/**
 * What blocks this row from publishing, as a `settings.products` key, or
 * null. Checked here so a 422 never reaches a screen that cannot name the row
 * (review 18/11); the server still checks the same ranges. A row that is left
 * out has nothing to fix.
 * @param {{ name: string, price_min: string, price_max: string, action?: string }} row
 * @returns {string | null}
 */
export function rowProblem(row) {
  if (row.action === "skip") return null;
  if (!row.name.trim()) return "errors.name_required";
  if (row.price_min.trim() === "") return "menu_import.no_price";
  const min = Number(row.price_min);
  if (!(min >= MIN_PRICE)) return "errors.price_min_too_low";
  if (min > MAX_PRICE) return "errors.price_too_high";
  if (row.price_max.trim() === "") return null;
  const max = Number(row.price_max);
  if (max > MAX_PRICE) return "errors.price_too_high";
  return max > min ? null : "errors.price_max_below_min";
}

/**
 * @typedef {{ key: string, name: string, description: string, price_min: string,
 *   price_max: string, price_unit: string, uncertain: string[], section?: string,
 *   variants?: { name: string, price: number | null }[],
 *   dietOffered?: string[], diet?: string[], allergens?: string[],
 *   image_url?: string, uploading?: boolean, action?: import("./MenuRowMatch").RowAction,
 *   in_stock?: boolean,
 *   existing?: import("./MenuRowMatch").ExistingProduct | null }} MenuDraftRow
 */

/**
 * The parts of a draft row read from the reader's lists: MEH-4554 sizes and
 * MEH-4590 diet labels (offered = what the menu wrote; diet = what she keeps).
 * @param {any} r @returns {Partial<MenuDraftRow>}
 */
export function draftExtras(r) {
  const diet = Array.isArray(r.diet) ? r.diet.map(String) : [];
  return {
    variants: Array.isArray(r.variants)
      ? r.variants.map((/** @type {any} */ v) => ({ name: String(v.name), price: v.price == null ? null : Number(v.price) }))
      : [],
    dietOffered: diet,
    // Offered, not ticked: a label is a public claim (the diet filters), so
    // the owner ticks what is true (Sapir 21/12, review 21/12).
    diet: [],
    // MEH-4590: the product the page already has under this name or a close one.
    existing: r.existing ?? null,
    action: defaultAction(r.existing),
    allergens: [],
    image_url: "",
  };
}

/**
 * MEH-4590: the kept labels as the product's flags (is_vegan …), the same
 * fields the product form saves.
 * @param {string[]} diet @returns {Record<string, boolean>}
 */
export function dietFlags(diet) {
  return Object.fromEntries(diet.map((d) => [`is_${d}`, true]));
}

/**
 * MEH-4590: the labels the menu wrote next to this product, offered unticked;
 * the owner ticks the true ones. Nothing shown when the menu wrote none.
 * @param {{ row: MenuDraftRow, onToggle: (label: string) => void }} props
 */
function MenuRowDiet({ row, onToggle }) {
  const t = useTranslations("settings.products.form");
  const tMenu = useTranslations("settings.products.menu_import");
  const offered = row.dietOffered ?? [];
  const diets = useChoices(DIET, offered);
  if (offered.length === 0) return null;
  const id = `${row.key}-diet`;
  return (
    <div data-testid="menu-row-diet">
      <p id={id} className="text-xs font-medium text-fg-muted mb-1">{tMenu("diet_found")}</p>
      <ToggleChips tiles labelledBy={id} testIdPrefix={`menu-diet-${row.key}`} value={row.diet ?? []}
        options={diets} onToggle={onToggle} />
      <p className="text-xs text-fg-muted mt-1">{t("diet_helper")}</p>
    </div>
  );
}

/** @param {{ flag: boolean }} props */
function CheckFlag({ flag }) {
  const t = useTranslations("settings.products.menu_import");
  if (!flag) return null;
  return <span className="text-xs font-medium text-warning-700 ms-1 whitespace-nowrap">{t("check")}</span>;
}

/**
 * MEH-4554: the row after one size is removed. The price from/to follows the
 * sizes that are left (as the reader's span does), and one size left is not a
 * choice: it becomes the product's own price, as the reader reads one size.
 * @param {MenuDraftRow} row @param {number} index @returns {Partial<MenuDraftRow>}
 */
function withoutSize(row, index) {
  const left = (row.variants ?? []).filter((_, j) => j !== index);
  const prices = left.map((v) => v.price).filter((p) => p != null).map(Number);
  const patch = left.length < 2 ? { variants: [] } : { variants: left };
  if (prices.length === 0) return patch;
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return { ...patch, price_min: String(low), price_max: high > low ? String(high) : "" };
}

/**
 * MEH-4554: the sizes of one product, as the customer will pick them. Edited
 * after publishing in the product's own sizes editor (ProductVariantsField).
 * @param {{ sizes: { name: string, price: number | null }[], onRemove: (index: number) => void }} props
 */
function MenuRowSizes({ sizes, onRemove }) {
  const t = useTranslations("product_variants");
  if (sizes.length === 0) return null;
  return (
    <div data-testid="menu-row-sizes">
      <p className="text-xs font-medium text-fg-muted mb-1">{t("list_title")}</p>
      <ul className="flex flex-wrap gap-1.5">
        {sizes.map((s, i) => (
          <li key={`${i}-${s.name}`} className="inline-flex items-center gap-1 rounded-full border border-border ps-3 text-sm">
            <span>{s.name}{s.price != null && <span className="text-fg-muted"> · {formatPrice(s.price)}</span>}</span>
            <IconButton type="button" onClick={() => onRemove(i)} label={t("remove", { name: s.name })}
              className="min-h-touch min-w-touch inline-flex items-center justify-center text-fg-muted hover:text-error">
              <Trash size={14} aria-hidden="true" />
            </IconButton>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The price from/to and the unit of one row.
 * @param {{ row: MenuDraftRow, set: (patch: Partial<MenuDraftRow>) => void }} props
 */
function MenuRowPrice({ row, set }) {
  const t = useTranslations("settings.products.form");
  const tUnit = useTranslations("price_unit");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex-1 min-w-28 max-w-40">
        <Input size="sm" startAdornment={MARKET.currencySymbol} type="number" inputMode="decimal" min="1"
          label={<>{t("price_min_label")}<CheckFlag flag={row.uncertain.includes("price")} /></>} value={row.price_min}
          onChange={(e) => set({ price_min: e.target.value })} invalid={row.price_min.trim() === ""} />
      </div>
      <div className="flex-1 min-w-28 max-w-40">
        <Input size="sm" startAdornment={MARKET.currencySymbol} type="number" inputMode="decimal" min="1" label={t("price_max_label")}
          value={row.price_max} onChange={(e) => set({ price_max: e.target.value })} />
      </div>
      <div className="w-28">
        <CheckFlag flag={row.uncertain.includes("unit")} />
        <Select inline aria-label={tUnit(row.price_unit)} value={row.price_unit}
          onChange={(e) => set({ price_unit: e.target.value })}>
          {UNITS.map((u) => <option key={u} value={u}>{tUnit(u)}</option>)}
        </Select>
      </div>
    </div>
  );
}

/**
 * The fields of a row that becomes a new product.
 * @param {{ row: MenuDraftRow, set: (patch: Partial<MenuDraftRow>) => void, onRemove: () => void }} props
 */
function MenuRowText({ row, set, onRemove }) {
  const t = useTranslations("settings.products");
  const label = (/** @type {string} */ key, /** @type {string} */ flag) => (
    <>
      {t(`form.${key}`)}
      <CheckFlag flag={row.uncertain.includes(flag)} />
    </>
  );
  return (
    <>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <Input size="sm" label={label("name_label", "name")} value={row.name}
            onChange={(e) => set({ name: e.target.value })} {...serverTextLimit(SHARED.product_name_max)} required />
        </div>
        <IconButton
          type="button"
          onClick={onRemove}
          label={t("card.delete_aria_template", { name: row.name })}
          className="min-h-touch min-w-touch inline-flex items-center justify-center text-fg-muted hover:text-error shrink-0"
        >
          <Trash size={18} aria-hidden="true" />
        </IconButton>
      </div>
      <Input size="sm" label={label("description_label", "description")} value={row.description}
        onChange={(e) => set({ description: e.target.value })} {...serverTextLimit(SHARED.description_max)} />
    </>
  );
}

/**
 * What only a new product takes: its sizes, diet labels and allergens. An
 * update changes the price and the photo, the rest is edited on the product.
 * @param {{ row: MenuDraftRow, set: (patch: Partial<MenuDraftRow>) => void }} props
 */
function MenuRowNewOnly({ row, set }) {
  return (
    <>
      <MenuRowSizes sizes={row.variants ?? []}
        onRemove={(i) => set(withoutSize(row, i))} />
      <MenuRowDiet row={row} onToggle={(d) => {
        const kept = row.diet ?? [];
        set({ diet: kept.includes(d) ? kept.filter((x) => x !== d) : [...kept, d] });
      }} />
      <MenuRowAllergens row={row} onChange={(allergens) => set({ allergens })} />
    </>
  );
}

/**
 * @param {{ row: MenuDraftRow, onChange: (key: string, patch: Partial<MenuDraftRow>) => void, onRemove: (key: string) => void }} props
 */
export default function MenuReviewRow({ row, onChange, onRemove }) {
  const t = useTranslations("settings.products");
  const set = (/** @type {Partial<MenuDraftRow>} */ patch) => onChange(row.key, patch);
  const problem = rowProblem(row);
  const action = row.action ?? "add";
  return (
    <li data-testid="menu-row" data-action={action} className="border border-border rounded-md p-3 bg-surface-card space-y-2">
      {action === "add"
        ? <MenuRowText row={row} set={set} onRemove={() => onRemove(row.key)} />
        : <p className="text-sm font-medium text-text">{row.name}</p>}
      {row.existing && (
        <MenuRowMatch rowKey={row.key} existing={row.existing} action={action} onAction={(a) => set({ action: a })} />
      )}
      {action !== "skip" && (
        <>
          <MenuRowPrice row={row} set={set} />
          <MenuRowPhoto name={row.name} url={row.image_url ?? ""} uploading={!!row.uploading} onChange={set} />
        </>
      )}
      {action === "add" && row.in_stock === false && ( // guard-ok: the file's own column
        <p className="text-xs text-fg-muted" data-testid="menu-row-sold-out">{t("menu_import.sold_out_row")}</p>
      )}
      {action === "add" && <MenuRowNewOnly row={row} set={set} />}
      {problem && (
        <p className="text-xs text-error" data-testid={row.price_min.trim() === "" ? "menu-row-no-price" : "menu-row-problem"}>
          {t(problem)}
        </p>
      )}
    </li>
  );
}
