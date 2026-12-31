// @ts-check
"use client";
/**
 * Module:   ProductMoreFields
 * Purpose:  «פרטים נוספים» in the owner's product form (MEH-4007): everything
 *           past image, name, price and description — price unit, sizes,
 *           diet tags, ingredients and allergens, storage, weekdays, cost, and the
 *           discount of a saved product (it saves on its own) — behind
 *           one disclosure, closed for a new product, so a first product is
 *           four fields. Opens by itself when the product already has a value
 *           in it (a running sale or a deal too), or when a field inside needs fixing (no
 *           weekday).
 * Does NOT: save or validate (ProductsSection does), upload the image, or own
 *           the allergen list (lib/allergens.js).
 * Related:  components/ProductsSection.jsx (add + edit forms),
 *           components/dashboard/ProductWeekdaysField.jsx, ui/ShowMore.jsx.
 * History:  MEH-4007 (creation: the helpers below moved here from
 *           ProductsSection unchanged — MEH-2047, MEH-2662, MEH-3439,
 *           MEH-3442, MEH-3444, MEH-3445, MEH-1472 history kept in place).
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import { CaretDown, CaretUp } from "@phosphor-icons/react";
import { chipIcon } from "@/lib/chip-icons";
import { ALLERGEN_CODES, toggleDeclared, toggleNoAllergens } from "@/lib/allergens";
import ProductPriceUnitField from "@/components/ProductPriceUnitField";
import ProductWeekdaysField, { weekdaysMissing } from "@/components/dashboard/ProductWeekdaysField";
import ProductSeasonField from "@/components/dashboard/ProductSeasonField";
import { seasonBackwards } from "@/lib/product-season";
import Input from "@/components/ui/Input";
import ShowMore from "@/components/ui/ShowMore";
import Textarea from "@/components/ui/Textarea";
import Pressable from "@/components/ui/Pressable";
import AlcoholField from "@/components/dashboard/AlcoholField"; // MEH-3218
import { alcoholPayload } from "@/lib/alcohol-name";
import PackagingStampField, { hasStamp } from "@/components/dashboard/PackagingStampField"; // MEH-4254
import ProductCostFields, { costFieldId } from "@/components/dashboard/ProductCostFields"; // MEH-3962
import { hasCost, hasCostError, unitCostAgorot } from "@/lib/product-cost";
import { variantCostId } from "@/components/dashboard/ProductVariantsField";
import ProductDiscountField, { hasDiscount, isPriceEdited } from "@/components/dashboard/ProductDiscountField";
import SHARED from "@/lib/server-constants.json";
import FORM_SHARED from "@/lib/server-form-constants.json";

const DIET_FLAGS = /** @type {const} */ (["is_gluten_free", "is_vegan", "is_vegetarian", "is_lactose_free", "is_no_added_sugar"]);

/**
 * Whether anything inside «פרטים נוספים» is already filled — an edit of such
 * a product opens the panel, so a saved value is never hidden.
 * @param {Record<string, any>} f @param {unknown[] | undefined} [variants]
 */
export function hasMoreDetails(f, variants) {
  return Boolean(
    DIET_FLAGS.some((k) => f[k])
    || (f.ingredients || "").trim() || (f.storage_info || "").trim()
    || (f.allergens || []).length || (f.may_contain || []).length || f.no_allergens
    || (f.price_unit && f.price_unit !== "unit")
    || (f.available_weekdays ?? null) !== null
    || f.available_from || f.available_until
    || (variants || []).length
    || hasStamp(f) // MEH-4254
    || hasCost(f), // MEH-3962
  );
}

/**
 * @param {{
 *   idPrefix: string,
 *   form: Record<string, any>,
 *   setForm: (fn: (f: any) => any) => void,
 *   tForm: (k: string) => string,
 *   variants?: unknown[],
 *   children?: import("react").ReactNode,
 *   tErr?: (k: string) => string,
 *   saleProduct?: import("@/components/dashboard/ProductDiscountField").DiscountProduct,
 *   onSaleSaved?: (product: any) => void,
 *   sharePage?: import("@/components/dashboard/DiscountShare").SharePage | null,
 * }} props `saleProduct` = the saved product (edit form only). `tErr` = upload errors for the package-stamp photo (MEH-4254). `children` = the edit form's sizes field (it saves on its own).
 */
export default function ProductMoreFields({ idPrefix, form, setForm, tForm, variants, children, tErr, saleProduct, onSaleSaved, sharePage }) {
  const [userOpen, setUserOpen] = useState(() => hasMoreDetails(form, variants) || Boolean(saleProduct && hasDiscount(saleProduct)));
  // A mask with no day blocks the save; never hide the field that says why.
  // MEH-3962: nor a cost that is not an amount, or the save would stop on a hidden field.
  // MEH-3218: nor the alcohol switch that the name has just turned on.
  const forced = alcoholPayload(form).contains_alcohol || weekdaysMissing(form.available_weekdays) || seasonBackwards(form) || (!variants?.length && hasCostError(form));
  const open = userOpen || forced;
  const set = (/** @type {Record<string, any>} */ patch) => setForm((f) => ({ ...f, ...patch }));
  const panelId = `${idPrefix}-more-details`;
  return (
    <div data-testid="product-more-details">
      {/* A tap while forced open keeps it open, so picking a day afterwards
          does not fold the panel away under her finger (rule-5a review). */}
      <ShowMore size="inline" label={tForm("more_details_cta")} expanded={open} aria-controls={open ? panelId : undefined}
        data-testid="product-more-details-toggle" onClick={() => setUserOpen(forced || !open)} />
      {!open && <p className="text-xs text-fg-muted">{tForm("more_details_hint")}</p>}
      {open && (
        <div id={panelId} className="space-y-3 mt-2">
          <ProductPriceUnitField id={`${idPrefix}-price-unit`} value={form.price_unit} onChange={(u) => set({ price_unit: u })} />
          {children}
          <DietGroup idPrefix={idPrefix} form={form} set={set} tForm={tForm} />
          <IngredientsAllergensFields
            idPrefix={idPrefix}
            ingredients={form.ingredients || ""}
            allergens={form.allergens || []}
            mayContain={form.may_contain || []}
            noAllergens={!!form.no_allergens}
            onIngredients={(v) => set({ ingredients: v })}
            onToggle={(kind, code) => setForm((f) => ({ ...f, ...toggleDeclared(f, kind, code) }))}
            onNone={() => setForm((f) => ({ ...f, ...toggleNoAllergens(f) }))}
            tForm={tForm}
          />
          {/* Turning it off must not fold the panel it opened. */}
          <AlcoholField idPrefix={idPrefix} form={form} set={(patch) => { setUserOpen(true); set(patch); }} />
          <AllergenDetailFields idPrefix={idPrefix} form={form} onChange={(column, v) => set({ [column]: v })} tForm={tForm} />
          <StorageField idPrefix={idPrefix} value={form.storage_info || ""} onChange={(v) => set({ storage_info: v })} tForm={tForm} />
          {tErr && <PackagingStampField idPrefix={idPrefix} form={form} set={set} tForm={tForm} tErr={tErr} />}
          <ProductWeekdaysField idPrefix={idPrefix} value={form.available_weekdays} onChange={(m) => set({ available_weekdays: m })} />
          <ProductSeasonField idPrefix={idPrefix} form={form} set={set} />
          {/* A copy («שכפול») has options to come and no list of them here (no children). */}
          {variants?.length
            ? children && <p className="text-xs text-fg-muted" data-testid="product-cost-by-option">{tForm("cost_by_option")}</p>
            : <ProductCostFields idPrefix={idPrefix} form={form} set={set} tForm={tForm} />}
          {saleProduct && onSaleSaved && (
            <ProductDiscountField product={saleProduct} cost={unitCostAgorot(form)} priceEdited={isPriceEdited(form, saleProduct)} onSaved={onSaleSaved} sharePage={sharePage}
              onAddCost={() => document.getElementById(addCostTarget(idPrefix, saleProduct))?.focus()} />
          )}
        </div>
      )}
    </div>
  );
}

/** The field «למלא עלות» leads to: the first option with no cost, or the product's own.
 * @param {string} idPrefix @param {import("@/components/dashboard/ProductDiscountField").DiscountProduct} product */
function addCostTarget(idPrefix, product) {
  const variants = product.variants || [];
  if (variants.length === 0) return costFieldId(idPrefix);
  return variantCostId(product.id, (variants.find((v) => typeof v.cost_agorot !== "number") ?? variants[0]).id);
}

// MEH-1273 group (c) — diet flags as toggle chips. MEH-1934: no_added_sugar
// appended last so the existing order is unchanged.
/** @param {{ idPrefix: string, form: Record<string, any>, set: (p: Record<string, any>) => void, tForm: (k: string) => string }} props */
function DietGroup({ idPrefix, form, set, tForm }) {
  const headingId = `${idPrefix}-diet-heading`;
  return (
    <div>
      <p id={headingId} className="text-xs text-fg-muted mb-2">{tForm("diet_heading")}</p>
      <div role="group" aria-labelledby={headingId} className="flex flex-wrap gap-2">
        {DIET_FLAGS.map((flag) => {
          const key = flag.slice(3);
          return <DietChip key={flag} iconKey={key} label={tForm(`diet_${key}`)} pressed={!!form[flag]} onToggle={() => set({ [flag]: !form[flag] })} />;
        })}
      </div>
      {/* MEH-1439: what marking a diet flag does — surfaces the business in the matching public filter. */}
      <p className="text-xs text-fg-muted mt-2">{tForm("diet_helper")}</p>
      {/* MEH-2047: …and what each tag MEANS. Per-form id — see DietDefinitions. */}
      <DietDefinitions id={`${idPrefix}-diet-definitions`} tForm={tForm} />
    </div>
  );
}

// MEH-2047: the diet tags that carry a definition, in the order the chip row
// above them renders. Each key resolves BOTH strings — the term from the chip's
// own `diet_<key>` label (one owner, so the disclosure can never name a tag
// differently from the chip beside it) and the body from `diet_def_<key>`.
//
// The definitions are INGREDIENT-level only, deliberately. Facility scope
// (shared vs dedicated line) and "100%" declarations belong to MEH-1508, which
// is In Progress on exactly that surface — stating either here would pre-empt
// its decision with copy nobody ratified.
//
// This list is now exactly the chip row. "דל פחמימות" was withdrawn from the
// form in the second half of MEH-2047 — a claim with no defined standard in
// EU/UK 1924/2006 or ת"י 1145, so no honest definition could be written for it
// and a small business could not substantiate one without a lab analysis. The
// `products.is_low_carb` column and every value already stored in it are
// untouched; only the surfaces are gone. Same shape as the MEH-1259 organic
// removal, whose comments in lib/badges.js and lib/map-chips.js are the
// precedent this followed.
//
// Note the form no longer SENDS is_low_carb at all: `update_my_product` (the
// PUT /products/{product_id} handler in backend/app/routers/producer_me.py)
// applies model_dump(exclude_unset=True), so an omitted field is not written
// and an existing marking survives an edit untouched. Sending `false` instead
// would have silently cleared it.
//
// Cited by SYMBOL, not by line number, and that is the correction rather than
// an incidental style choice: this comment first read `producer_me.py:1445`,
// which was accurate when written and was 56 lines stale within the hour as
// staging moved. It had drifted onto the POST decorator — a real line, wrong
// handler — which reads as a working citation and is worse than a dangling
// one. `grep update_my_product` cannot rot that way.
const DIET_DEFINITION_KEYS = ["gluten_free", "vegan", "vegetarian", "lactose_free", "no_added_sugar"];

/**
 * MEH-2047: "מה הסימונים אומרים?" — one collapsed disclosure under the chip
 * row, listing what each tag MEANS.
 *
 * Distinct from the MEH-1439 helper line directly above it, which stays: that
 * one states the tag's EFFECT ("marking it lists you in the matching filter"),
 * and an owner who knows the effect can still mis-mark a product because she
 * read "ללא לקטוז" as "ללא חלב". Meaning and effect are two questions.
 *
 * One disclosure rather than a ⓘ per chip (Sapir, 13/08): six icons on a
 * six-chip row is the noise the DoorDash/Deliveroo pattern avoids by putting
 * the definitions one tap away instead of beside every control.
 *
 * `id` is required and must be unique per mount — the edit form renders one of
 * these PER PRODUCT, so a constant would duplicate the id across every open
 * editor and point every trigger's aria-controls at the first panel.
 */
function DietDefinitions({ id, tForm }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <Pressable
        type="button"
        tapArea
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={id}
        className="inline-flex items-center gap-1 rounded-md text-xs text-fg-muted underline underline-offset-2 focus-ring"
      >
        {tForm("diet_definitions_cta")}
        {open ? <CaretUp size={14} aria-hidden="true" /> : <CaretDown size={14} aria-hidden="true" />}
      </Pressable>
      {open && (
        <dl id={id} className="mt-2 space-y-1.5 text-xs text-fg-muted">
          {DIET_DEFINITION_KEYS.map((key) => (
            <div key={key}>
              <dt className="inline font-medium">{tForm(`diet_${key}`)}:</dt>{" "}
              <dd className="inline">{tForm(`diet_def_${key}`)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

// MEH-2662: ingredients (free text) + allergens (closed list, chips) — what
// the owner declares about the food. Shown on the public product sheet
// «לפי הצהרת בית העסק». Optional; nothing chosen = the sheet says so.
// MEH-3439: a second chip group, «עלול להכיל» (cross-contact). The two groups
// are exclusive per code — see toggleDeclared in lib/allergens.js.
// MEH-3445: «אין במוצר אלרגנים מהרשימה» — one chip under both groups; it
// clears them, and ticking any code clears it (lib/allergens.js).
/** @param {{ idPrefix: string, ingredients: string, allergens: string[], mayContain: string[], noAllergens: boolean, onIngredients: (v: string) => void, onToggle: (kind: "allergens" | "may_contain", code: string) => void, onNone: () => void, tForm: (k: string) => string }} props */
function IngredientsAllergensFields({ idPrefix, ingredients, allergens, mayContain, noAllergens, onIngredients, onToggle, onNone, tForm }) {
  return (
    <>
      <div>
        <label htmlFor={`${idPrefix}-ingredients`} className="text-xs text-fg-muted mb-1 block">
          {tForm("ingredients_label")}
        </label>
        <Textarea inline size="sm"
          id={`${idPrefix}-ingredients`}
          data-testid="product-ingredients-input"
          rows={2}
          {...serverTextLimit(SHARED.description_max)}
          value={ingredients}
          placeholder={tForm("ingredients_placeholder")}
          onChange={(e) => onIngredients(e.target.value)}
          className="w-full"
        />
      </div>
      <AllergenChipGroup
        headingId={`${idPrefix}-allergens-heading`}
        testId="product-allergens-group"
        heading={tForm("allergens_heading")}
        helper={tForm("allergens_helper")}
        selected={allergens}
        onToggle={(code) => onToggle("allergens", code)}
        tForm={tForm}
      />
      <AllergenChipGroup
        headingId={`${idPrefix}-may-contain-heading`}
        testId="product-may-contain-group"
        heading={tForm("may_contain_heading")}
        helper={tForm("may_contain_helper")}
        selected={mayContain}
        onToggle={(code) => onToggle("may_contain", code)}
        tForm={tForm}
      />
      <div data-testid="product-no-allergens">
        <DietChip label={tForm("no_allergens_label")} pressed={noAllergens} onToggle={onNone} />
      </div>
    </>
  );
}

// MEH-3442: «איזה דגן?» / «איזה אגוז?» — shown only while «גלוטן» / «אגוזים»
// is ticked in either group; an unticked code sends null (the backend drops a
// detail without its code too).
const DETAIL_FIELDS = /** @type {const} */ ([
  { code: "gluten", column: "gluten_detail", key: "gluten_detail" },
  { code: "tree_nuts", column: "nuts_detail", key: "nuts_detail" },
]);

/** @param {{ allergens?: string[], may_contain?: string[] }} f @param {string} code */
const isDeclared = (f, code) => (f.allergens || []).includes(code) || (f.may_contain || []).includes(code);

/** @param {Record<string, any>} f */
export function detailPayload(f) {
  /** @type {Record<string, string | null>} */
  const out = {};
  for (const d of DETAIL_FIELDS) {
    out[d.column] = isDeclared(f, d.code) ? (f[d.column] || "").trim() || null : null;
  }
  return out;
}

/** @param {{ idPrefix: string, form: Record<string, any>, onChange: (column: string, v: string) => void, tForm: (k: string) => string }} props */
function AllergenDetailFields({ idPrefix, form, onChange, tForm }) {
  const shown = DETAIL_FIELDS.filter((d) => isDeclared(form, d.code));
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((d) => (
        <Input
          key={d.column}
          id={`${idPrefix}-${d.column}`}
          data-testid={`product-${d.column.replace("_", "-")}-input`}
          size="sm"
          label={tForm(`${d.key}_label`)}
          {...serverTextLimit(FORM_SHARED.field_max.ProductCreate[d.column])}
          value={form[d.column] || ""}
          placeholder={tForm(`${d.key}_placeholder`)}
          onChange={(e) => onChange(d.column, e.target.value)}
        />
      ))}
    </>
  );
}

// MEH-3444: «אחסון ותוקף» — optional free text, shown on the product sheet
// under the allergens. Empty = not shown.
/** @param {{ idPrefix: string, value: string, onChange: (v: string) => void, tForm: (k: string) => string }} props */
function StorageField({ idPrefix, value, onChange, tForm }) {
  return (
    <div>
      <label htmlFor={`${idPrefix}-storage`} className="text-xs text-fg-muted mb-1 block">
        {tForm("storage_label")}
      </label>
      <Textarea inline size="sm"
        id={`${idPrefix}-storage`}
        data-testid="product-storage-input"
        rows={2}
        {...serverTextLimit(FORM_SHARED.field_max.ProductCreate.storage_info)}
        value={value}
        placeholder={tForm("storage_placeholder")}
        onChange={(e) => onChange(e.target.value)}
        className="w-full"
      />
    </div>
  );
}

/** @param {{ headingId: string, testId: string, heading: string, helper: string, selected: string[], onToggle: (code: string) => void, tForm: (k: string) => string }} props */
function AllergenChipGroup({ headingId, testId, heading, helper, selected, onToggle, tForm }) {
  return (
    <div>
      <p id={headingId} className="text-xs text-fg-muted mb-2">{heading}</p>
      <div role="group" aria-labelledby={headingId} data-testid={testId} className="flex flex-wrap gap-2">
        {ALLERGEN_CODES.map((code) => (
          <DietChip
            key={code}
            label={tForm(`allergen_${code}`)}
            pressed={selected.includes(code)}
            onToggle={() => onToggle(code)}
          />
        ))}
      </div>
      <p className="text-xs text-fg-muted mt-2">{helper}</p>
    </div>
  );
}

// Diet flag as a toggleable chip (≥44px tap target, aria-pressed, focus ring).
// REUSES: components/CategorySelector.jsx:163-200 selected idiom
// (border-primary bg-green-50 vs border-border hover:border-primary) — ADR-019
// states via the primary/cream family, no new state token.
/** @param {{ label: import("react").ReactNode, pressed: boolean, onToggle: () => void, iconKey?: string }} props */
function DietChip({ label, pressed, onToggle, iconKey }) {
  // MEH-1472: leading Phosphor glyph from the canonical chip-icon map. null for
  // keys without an icon (e.g. vegetarian) → the chip stays text-only, matching
  // FilterSheet. Wrapped aria-hidden so the label remains the accessible name.
  const icon = iconKey ? chipIcon(iconKey) : null;
  return (
    <Pressable
      type="button"
      onClick={onToggle}
      aria-pressed={pressed}
      className={[
        "inline-flex items-center gap-1.5 min-h-touch rounded-full border px-4 py-2 text-sm text-start transition focus-ring",
        pressed
          ? "border-primary bg-green-50 text-text"
          : "border-border bg-surface text-text hover:border-primary",
      ].join(" ")}
    >
      {icon && <span aria-hidden="true">{icon}</span>}
      {label}
    </Pressable>
  );
}
