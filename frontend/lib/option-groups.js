// @ts-check
/**
 * Module:   option-groups
 * Purpose:  The owner's add-on groups (MEH-4572): read and write them, and
 *           turn the server's min/max numbers into the four plain choices the
 *           editor offers («אחת, חובה» …) and back.
 * Touches:  GET/POST/PUT/DELETE /producers/me/option-groups[/…],
 *           PUT /products/{id}/option-groups.
 * Does NOT: render (components/dashboard/options/), or price an order (the
 *           server does: backend/app/services/product_options.py).
 * Related:  backend/app/schemas/product_options.py (the shapes and caps),
 *           components/dashboard/ProductVariantsField.jsx (the price-input rules)
 * History:  MEH-4572 (creation)
 */

import { clamp } from "@/lib/panel-position";
import api from "@/lib/api";
import {
  CreateOptionGroupProducersMeOptionGroupsPostResponse,
  ListOptionGroupsProducersMeOptionGroupsGetResponse,
  PutOptionStockProducersMeOptionGroupsGroupIdOptionsOptionIdStockPutResponse,
  SetOptionGroupProductsProducersMeOptionGroupsGroupIdProductsPutResponse,
  SetProductOptionGroupsProductsProductIdOptionGroupsPutResponse,
  UpdateOptionGroupProducersMeOptionGroupsGroupIdPutResponse,
} from "@/lib/generated/api.zod";
import { agorotToShekels, shekelsToAgorot } from "@/lib/money";
import SHARED from "@/lib/server-constants.json";
import { withSeen } from "@/lib/use-seen";

export const MAX_GROUPS = SHARED.max_option_groups_per_business;
export const MAX_GROUPS_PER_DISH = SHARED.max_option_groups_per_product;
export const MAX_OPTIONS = SHARED.max_options_per_group;
export const MAX_SELECT = SHARED.max_option_group_select;
export const MAX_PER_OPTION = SHARED.max_per_option;
export const NAME_MAX = SHARED.option_name_max;
// One add-on's price cap, in shekels (OPTION_PRICE_MAX_AGOROT, via server-constants).
export const PRICE_MAX = agorotToShekels(SHARED.option_price_max_agorot);
// A name the server keeps: at least one letter or digit (_NAME_CHAR in schemas/product_options.py).
const NAME_CHAR = /[א-תa-zA-Z0-9]/;
let rowSeq = 0;
const BASE = "/producers/me/option-groups";

/** @typedef {{ id: string, name: string, price_agorot: number, in_stock: boolean, is_default?: boolean, size_prices?: Record<string, number> }} Option */
/** @typedef {{ id: string, name: string, min_select: number, max_select: number, max_per_option?: number, options: Option[], product_ids?: string[] }} Group */
/** @typedef {"one_required" | "one_optional" | "any" | "custom"} Rule */
/** @typedef {{ key: string, id: string | null, name: string, price: string, in_stock: boolean, is_default: boolean, sizes: Record<string, string> }} OptionRow */
/** @typedef {{ name: string, rule: Rule, min: string, max: string, repeat: boolean, perOption: string, rows: OptionRow[], productIds: string[] }} Draft */

/**
 * Which plain choice a group's numbers mean. «כמה שרוצים» is saved as the
 * server's cap (MAX_SELECT), not as «every option», so adding an add-on later
 * never moves a number the owner chose herself (rule-5a review).
 * @param {Group} group @returns {Rule}
 */
export function ruleOf(group) {
  const per = group.max_per_option ?? 1;
  if (group.max_select === 1 && per === 1) return group.min_select === 1 ? "one_required" : "one_optional";
  if (group.min_select === 0 && group.max_select === MAX_SELECT) return "any";
  return "custom";
}

/**
 * The numbers a choice sends. «כמה שרוצים» = every option, each as many
 * times as allowed, up to the server's cap.
 * @param {Draft} draft @returns {{ min_select: number, max_select: number, max_per_option: number }}
 */
export function selectRangeOf(draft) {
  const per = draft.repeat ? Number(draft.perOption) : 1;
  if (draft.rule === "one_required") return { min_select: 1, max_select: 1, max_per_option: 1 };
  if (draft.rule === "one_optional") return { min_select: 0, max_select: 1, max_per_option: 1 };
  if (draft.rule === "any") return { min_select: 0, max_select: MAX_SELECT, max_per_option: per };
  return { min_select: Number(draft.min), max_select: Number(draft.max), max_per_option: per };
}

/** A typed price in shekels, or NaN. A comma counts as a point; blank is 0. @param {string} text */
export function choicePriceOf(text) {
  const clean = text.trim().replace(",", ".");
  if (clean === "") return 0;
  const [whole, cents = "", ...rest] = clean.split(".");
  const digits = (/** @type {string} */ part) => [...part].every((c) => c >= "0" && c <= "9");
  const ok = whole !== "" && digits(whole) && digits(cents) && cents.length <= 2 && rest.length === 0;
  const value = ok ? Number(clean) : Number.NaN;
  return value >= 0 && value <= PRICE_MAX ? value : Number.NaN;
}

/** @param {number} agorot */
const shekelText = (agorot) => (agorot ? String(agorotToShekels(agorot)) : "");

/** @param {Option} option @param {number} n @returns {OptionRow} */
function rowFrom(option, n) {
  // MEH-4467: a stored size price is the owner's own choice, 0 included (that size
  // gets it free). shekelText would print 0 as blank, and a blank is not sent back.
  const sizes = Object.fromEntries(Object.entries(option.size_prices ?? {}).map(([k, v]) => [k, String(agorotToShekels(v))]));
  return { key: option.id || `o-${n}`, id: option.id || null, name: option.name, price: shekelText(option.price_agorot),
    in_stock: option.in_stock, is_default: Boolean(option.is_default), sizes };
}

/** An empty option row. @param {number} n @returns {OptionRow} */
export const blankRow = (n) => ({ key: `new-${(rowSeq += 1)}-${n}`, id: null, name: "", price: "", in_stock: true, is_default: false, sizes: {} });

/** The editor's state for a group (or a template, which has no ids). @param {Group} group @returns {Draft} */
export function draftFrom(group) {
  const per = group.max_per_option ?? 1;
  return {
    name: group.name, rule: ruleOf(group), min: String(group.min_select), max: String(group.max_select),
    repeat: per > 1, perOption: String(Math.max(2, per)),
    rows: group.options.map(rowFrom), productIds: group.product_ids ?? [],
  };
}

/** A new, empty group. @returns {Draft} */
export const blankDraft = () => ({ name: "", rule: "any", min: "0", max: "1", repeat: false, perOption: "2", rows: [blankRow(0)], productIds: [] });

/** The name as the server keeps it: inner spaces folded to one. @param {string} text */
const tidy = (text) => text.split(/\s+/).filter(Boolean).join(" ");
/** @param {number} n @param {number} lo @param {number} hi */
const within = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;

/**
 * What is wrong with a draft, as a message key, or "" when it can be saved.
 * Mirrors the server's checks (schemas/product_options.py), so the owner
 * reads the reason here instead of a refused request.
 * @param {Draft} draft @param {string[]} [sizes] as in groupBodyFrom: only a price that will be sent counts
 */
export function problemOf(draft, sizes) {
  const named = draft.rows.filter((r) => r.name.trim());
  if (!NAME_CHAR.test(draft.name) || named.length === 0 || named.some((r) => !NAME_CHAR.test(r.name))) return "need_names";
  if (named.some((r) => Number.isNaN(choicePriceOf(r.price)) || Object.values(r.sizes).some((p) => Number.isNaN(choicePriceOf(p))))) return "price_invalid";
  const folded = named.map((r) => tidy(r.name).toLocaleLowerCase());
  if (new Set(folded).size !== folded.length) return "duplicate_option";
  const range = selectRangeOf(draft);
  const numbersOk = within(range.min_select, 0, MAX_SELECT) && within(range.max_select, 1, MAX_SELECT)
    && within(range.max_per_option, 1, MAX_PER_OPTION) && (!draft.repeat || range.max_per_option >= 2);
  if (!numbersOk || range.min_select > range.max_select || range.min_select > named.length * range.max_per_option) return "range_invalid";
  const ticked = groupBodyFrom(draft, sizes).options.filter((o) => o.is_default);
  if (ticked.length > range.max_select) return "too_many_defaults";
  if (ticked.some((o) => o.price_agorot > 0 || Object.values(o.size_prices).some((p) => p > 0))) return "paid_default";
  return "";
}

/**
 * The request body: blank rows dropped, prices in agorot. A size price is
 * sent only for a size the linked dishes still have (`sizes`), so a price
 * for an unticked dish's size is not kept where no field shows it.
 * @param {Draft} draft @param {string[]} [sizes] all kept when omitted
 */
export function groupBodyFrom(draft, sizes) {
  const keep = (/** @type {string} */ size) => !sizes || sizes.includes(size);
  return {
    name: tidy(draft.name),
    ...selectRangeOf(draft),
    options: draft.rows.filter((r) => r.name.trim()).map((r) => ({
      ...(r.id ? { id: r.id } : {}),
      name: tidy(r.name),
      price_agorot: shekelsToAgorot(choicePriceOf(r.price)),
      in_stock: r.in_stock,
      is_default: r.is_default,
      size_prices: Object.fromEntries(
        Object.entries(r.sizes).filter(([size, p]) => p.trim() !== "" && keep(size)).map(([size, p]) => [size, shekelsToAgorot(choicePriceOf(p))]),
      ),
    })),
  };
}

/** A number while it is still being typed, kept inside its limits. @param {number} lo @param {number} n @param {number} hi */
const wholeWithin = (lo, n, hi) => clamp(lo, Number.isFinite(n) ? Math.trunc(n) : lo, hi);

/**
 * The draft as the customer's menu would hold it, or null while it has no name
 * or no named add-on. A half-typed number or price never breaks the preview.
 * @param {Draft} draft @returns {import("@/lib/dish-choice").MenuGroup | null}
 */
export function previewGroup(draft) {
  const rows = draft.rows.filter((r) => r.name.trim());
  if (!draft.name.trim() || rows.length === 0) return null;
  const range = selectRangeOf(draft);
  const max = wholeWithin(1, range.max_select, MAX_SELECT);
  return {
    id: "preview",
    name: tidy(draft.name),
    min_select: wholeWithin(0, range.min_select, max),
    max_select: max,
    max_per_option: wholeWithin(1, range.max_per_option, MAX_PER_OPTION),
    options: rows.map((r) => ({
      id: r.key,
      name: tidy(r.name),
      price_agorot: shekelsToAgorot(choicePriceOf(r.price) || 0),
      in_stock: r.in_stock,
      is_default: r.is_default,
    })),
  };
}

/**
 * The size names of the given dishes, in first-seen order: a size price is
 * picked from these, so it always matches a size the dish really has.
 * @param {{ id: string, variants?: { name: string }[] }[]} products @param {string[]} ids
 */
export function sizesOf(products, ids) {
  const wanted = new Set(ids);
  const names = products.filter((p) => wanted.has(p.id)).flatMap((p) => (p.variants ?? []).map((v) => v.name));
  return [...new Set(names)];
}

// --- API --------------------------------------------------------------------

/** @returns {Promise<Group[]>} */
export async function loadGroups() {
  const { data } = await api.get(BASE);
  return /** @type {Group[]} */ (ListOptionGroupsProducersMeOptionGroupsGetResponse.parse(data));
}

/**
 * Save a group's own fields: a new one when there is no id. Its dishes are a
 * second call (linkGroup), so a caller that saw this succeed keeps the id and
 * a retry after a failed link updates the group instead of making a second.
 * @param {string | null} id @param {object} body groupBodyFrom(…) @returns {Promise<Group>}
 */
export async function saveGroup(id, body) {
  if (id) {
    const { data } = await api.put(`${BASE}/${id}`, body);
    return /** @type {Group} */ (UpdateOptionGroupProducersMeOptionGroupsGroupIdPutResponse.parse(data));
  }
  const { data } = await api.post(BASE, body);
  return /** @type {Group} */ (CreateOptionGroupProducersMeOptionGroupsPostResponse.parse(data));
}

/** The dishes that show a group, the whole list. @param {string} id @param {string[]} productIds @param {string[]} [opened] the list the form was opened with (MEH-3625) @returns {Promise<Group>} */
export async function linkGroup(id, productIds, opened) {
  const { data } = await api.put(`${BASE}/${id}/products`, withSeen({ product_ids: productIds }, { product_ids: opened }));
  return /** @type {Group} */ (SetOptionGroupProductsProducersMeOptionGroupsGroupIdProductsPutResponse.parse(data));
}

/** @param {string} id */
export async function deleteGroup(id) {
  await api.delete(`${BASE}/${id}`);
}

/** «אזל» or back, in every dish. @param {string} groupId @param {string} optionId @param {boolean} inStock @returns {Promise<Group>} */
export async function setOptionStock(groupId, optionId, inStock) {
  const { data } = await api.put(`${BASE}/${groupId}/options/${optionId}/stock`, { in_stock: inStock });
  return /** @type {Group} */ (PutOptionStockProducersMeOptionGroupsGroupIdOptionsOptionIdStockPutResponse.parse(data));
}

/** The groups one dish uses, in order. @param {string} productId @param {string[]} groupIds @param {string[]} [opened] as in linkGroup */
export async function setDishGroups(productId, groupIds, opened) {
  const { data } = await api.put(`/products/${productId}/option-groups`, withSeen({ group_ids: groupIds }, { group_ids: opened }));
  return SetProductOptionGroupsProductsProductIdOptionGroupsPutResponse.parse(data);
}
