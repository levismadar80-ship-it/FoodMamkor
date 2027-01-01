// @ts-check
"use client";
/**
 * Module:   OptionGroupEditor
 * Purpose:  The dialog that adds or edits one add-on group of the business
 *           (MEH-4572): its name, how many the customer picks (four plain
 *           choices, the numbers only under «מספר מסוים»), its add-ons with
 *           price, «מסומנת מראש», «במלאי» and a price per dish size, and the
 *           dishes that show it. Saved as a whole, then the dish links.
 * Touches:  lib/option-groups.js (saveGroup, deleteGroup).
 * Does NOT: change the stock of one add-on across dishes on its own (the
 *           panel's switch does), or link groups from the dish side
 *           (ProductOptionGroupsField).
 * Related:  components/dashboard/options/OptionGroupsPanel.jsx (the host),
 *           components/dashboard/ProductVariantsField.jsx (same row pattern)
 * History:  MEH-4572 (creation) · MEH-4821 (a live preview under the add-ons)
 */

import { useId, useState } from "react";
import { ArrowDown, ArrowUp, Trash } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import OptionGroupPreview from "@/components/dashboard/options/OptionGroupPreview";
import Button from "@/components/ui/Button";
import ActionRow from "@/components/ui/ActionRow";
import Heading from "@/components/ui/Heading";
import Checkbox from "@/components/ui/Checkbox";
import Dialog from "@/components/ui/Dialog";
import DialogFooter from "@/components/ui/DialogFooter";
import IconButton from "@/components/ui/IconButton";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import RemovedRow, { useRemovedRow } from "@/components/ui/RemovedRow";
import PillChoice from "@/components/ui/PillChoice";
import { numberFormat } from "@/lib/intl-cache";
import { detailToMessage } from "@/lib/errors";
import { useSeen } from "@/lib/use-seen";
import {
  MAX_OPTIONS, MAX_PER_OPTION, MAX_SELECT, NAME_MAX, PRICE_MAX,
  blankRow, groupBodyFrom, deleteGroup, linkGroup, problemOf, saveGroup, sizesOf,
} from "@/lib/option-groups";
import { showToast } from "@/lib/toast";
import { useKeptDraft } from "@/lib/use-kept-draft";
import { MARKET } from "@/lib/site-region";

const ICON_BTN = "w-11 h-11 flex items-center justify-center rounded-full text-fg-muted hover:bg-primary/[0.06] focus-ring disabled:opacity-50";
const RULES = /** @type {const} */ (["one_required", "one_optional", "any", "custom"]);

/** @typedef {import("@/lib/option-groups").Draft} Draft */
/** @typedef {import("@/lib/option-groups").OptionRow} OptionRow */
/** @typedef {import("@/lib/option-groups").Group} Group */

/**
 * @param {{
 *   groupId: string | null,
 *   opened?: Group | null,
 *   initial: Draft,
 *   products: { id: string, name: string, variants?: { name: string }[] }[],
 *   onClose: () => void,
 *   onStored: (group: Group) => void,
 *   onSaved: (group: Group) => void,
 *   onDeleted: (id: string) => void,
 * }} props opened: the group as it was when the form opened (MEH-3625)
 */
export default function OptionGroupEditor({ groupId, opened = null, initial, products, onClose, onStored, onSaved, onDeleted }) {
  const t = useTranslations("option_groups");
  const tp = useTranslations("settings.products");
  const titleId = useId();
  const seen = useSeen(opened);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // The id the server gave a new group on a save whose dish links then
  // failed: the retry updates that group instead of making a second one.
  const [storedId, setStoredId] = useState(groupId);
  // Closed by X, Escape or a tap outside, it waits for her; «ביטול» drops it.
  const [draft, setDraft, forgetDraft] = useKeptDraft(`option-group:${storedId ?? "new"}`, initial);
  const cancel = () => {
    forgetDraft();
    onClose();
  };
  /** @param {Partial<Draft>} change */
  const patch = (change) => setDraft((d) => ({ ...d, ...change }));
  /** @param {number} i @param {Partial<OptionRow>} change */
  const editRow = (i, change) => patch({ rows: draft.rows.map((r, n) => (n === i ? { ...r, ...change } : r)) });
  /** @param {number} i @param {number} by */
  const moveRow = (i, by) => {
    const rows = [...draft.rows];
    [rows[i], rows[i + by]] = [rows[i + by], rows[i]];
    patch({ rows });
  };
  const removed = useRemovedRow(draft.rows, (rows) => patch({ rows }));
  const sizes = sizesOf(products, draft.productIds);

  /** @param {any} e */
  const submit = async (e) => {
    e.preventDefault();
    const problem = problemOf(draft, sizes);
    if (problem) {
      setError(problem === "price_invalid" ? t(problem, { max: numberFormat(MARKET.locale).format(PRICE_MAX) }) : t(problem));
      return;
    }
    setBusy(true);
    setError("");
    let linking = false;
    try {
      const body = groupBodyFrom(draft, sizes);
      const stored = await saveGroup(storedId, opened ? seen.add(body) : body);
      if (opened) seen.saved(body, { data: stored });
      if (!storedId) forgetDraft(); // from here on it is that group's text, not a new one's
      setStoredId(stored.id);
      onStored(stored);
      linking = true;
      const linked = await linkGroup(stored.id, draft.productIds, opened?.product_ids);
      forgetDraft();
      onSaved(linked);
      showToast.success(t("saved"));
    } catch (err) {
      const { status, data } = /** @type {any} */ (err)?.response ?? {};
      // The group is saved by now; only its dishes were changed elsewhere (MEH-3625).
      const half = linking && status === 409 && data?.detail?.code === "edit_conflict";
      setError(half ? t("links_conflict") : detailToMessage(data?.detail) || t("save_failed"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!storedId) return;
    setBusy(true);
    try {
      await deleteGroup(storedId);
      forgetDraft();
      onDeleted(storedId);
      showToast.success(t("deleted"));
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("save_failed"));
      setBusy(false);
    }
  };

  /** @param {string} id */
  const toggleDish = (id) => patch({
    productIds: draft.productIds.includes(id) ? draft.productIds.filter((x) => x !== id) : [...draft.productIds, id],
  });

  return (
    <Dialog mobileSheet open onClose={onClose} labelledBy={titleId} size="lg" as="form" onSubmit={submit} testId="option-group-editor">
      <div className="space-y-5 p-5">
        <Heading level={2} size={3} variant="sans" id={titleId}>{storedId ? t("editor_edit") : t("editor_new")}</Heading>
        <Input label={t("name_label")} value={draft.name} maxLength={NAME_MAX} placeholder={t("name_placeholder")}
          onChange={(e) => patch({ name: e.target.value })} data-testid="option-group-name" />

        <div className="space-y-2">
          <PillChoice label={t("rule_label")} value={draft.rule} testId="option-group-rule"
            options={RULES.map((r) => ({ value: r, label: t(`rule_${r}`) }))}
            onChange={(v) => patch({ rule: /** @type {Draft["rule"]} */ (v) })} />
          <p className="text-xs text-fg-muted" data-testid="option-group-rule-hint">{t(`hint_${draft.rule}`)}</p>
          {draft.rule === "custom" && (
            <div className="flex gap-3">
              <div className="w-24">
                <Input size="sm" label={t("min_label")} type="number" min={0} max={MAX_SELECT} value={draft.min}
                  onChange={(e) => patch({ min: e.target.value })} data-testid="option-group-min" />
              </div>
              <div className="w-24">
                <Input size="sm" label={t("max_label")} type="number" min={1} max={MAX_SELECT} value={draft.max}
                  onChange={(e) => patch({ max: e.target.value })} data-testid="option-group-max" />
              </div>
            </div>
          )}
          {(draft.rule === "any" || draft.rule === "custom") && (
            <div className="flex flex-wrap items-end gap-3">
              <Checkbox className="flex items-center gap-1.5 text-sm text-text" checked={draft.repeat}
                onChange={(e) => patch({ repeat: e.target.checked })} data-testid="option-group-repeat">
                {t("repeat_label")}
              </Checkbox>
              {draft.repeat && (
                <div className="w-52">
                  <Input size="sm" label={t("per_option_label")} type="number" min={2} max={MAX_PER_OPTION}
                    value={draft.perOption} onChange={(e) => patch({ perOption: e.target.value })} data-testid="option-group-per" />
                </div>
              )}
            </div>
          )}
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm font-medium text-text mb-2">{t("options_legend")}</legend>
          {draft.rows.map((row, i) => (
            <OptionRowFields key={row.key} row={row} index={i} last={i === draft.rows.length - 1} sizes={sizes}
              edit={editRow} move={moveRow} remove={() => removed.remove(i)} />
          ))}
          <RemovedRow name={draft.rows.length < MAX_OPTIONS ? removed.gone?.name.trim() : null} row={removed.gone} onUndo={removed.putBack} />
          {draft.rows.length < MAX_OPTIONS ? (
            <Button type="button" variant="outlined" size="sm" data-testid="option-add"
              onClick={() => patch({ rows: [...draft.rows, blankRow(draft.rows.length)] })}>
              {t("add_option")}
            </Button>
          ) : (
            <p className="text-xs text-fg-muted" data-testid="option-cap">{t("options_cap", { max: MAX_OPTIONS })}</p>
          )}
        </fieldset>

        <OptionGroupPreview draft={draft} />

        <fieldset className="space-y-1" data-testid="option-group-dishes">
          <legend className="text-sm font-medium text-text">{t("dishes_legend")}</legend>
          {products.length === 0 ? (
            <p className="text-xs text-fg-muted">{t("dishes_none")}</p>
          ) : (
            <ul className="max-h-56 overflow-y-auto divide-y divide-border-subtle">
              {products.map((p) => (
                <li key={p.id}>
                  <Checkbox className="flex items-center gap-2 min-h-touch text-sm text-text" checked={draft.productIds.includes(p.id)}
                    onChange={() => toggleDish(p.id)} data-testid="option-group-dish">
                    {p.name}
                  </Checkbox>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        {storedId && (
          confirming ? (
            <div className="space-y-2" data-testid="option-group-delete-confirm">
              <p className="text-sm text-text">{t("delete_confirm")}</p>
              <ActionRow>
                <Button type="button" variant="danger" size="sm" busy={busy} onClick={remove} data-testid="option-group-delete-yes">{t("delete_yes")}</Button>
                <Button type="button" variant="outlined" size="sm" onClick={() => setConfirming(false)}>{tp("delete_confirm.cancel")}</Button>
              </ActionRow>
            </div>
          ) : (
            <Button type="button" variant="text" size="sm" onClick={() => setConfirming(true)} data-testid="option-group-delete">{t("delete")}</Button>
          )
        )}
      </div>
      <DialogFooter testId="option-group-footer">
        {/* Beside the button: above it, the message sat under this bar on a phone (MEH-4467). */}
        {error && <InlineMessage tone="error" className="mb-2">{error}</InlineMessage>}
        <ActionRow>
          <Button type="submit" busy={busy} data-testid="option-group-save">{t("save")}</Button>
          <Button type="button" variant="outlined" onClick={cancel}>{tp("cancel_edit_cta")}</Button>
        </ActionRow>
      </DialogFooter>
    </Dialog>
  );
}

/**
 * One add-on: name, price, two switches, and a price per size when the
 * linked dishes have sizes.
 * @param {{ row: OptionRow, index: number, last: boolean, sizes: string[],
 *   edit: (i: number, c: Partial<OptionRow>) => void, move: (i: number, by: number) => void, remove: () => void }} props
 */
function OptionRowFields({ row, index, last, sizes, edit, move, remove }) {
  const t = useTranslations("option_groups");
  const tv = useTranslations("product_variants");
  const [bySize, setBySize] = useState(Object.keys(row.sizes).length > 0);
  const label = row.name || String(index + 1);
  return (
    <div className="space-y-2 rounded-md border border-border-subtle bg-surface p-3" data-testid="option-row">
      {/* Order and remove sit above the fields, so name and price keep one row at 390px.
          The bin is at the far end: the arrows are pressed again and again (29/12). */}
      <div className="flex -mt-2 -mx-2">
        <IconButton className={ICON_BTN} disabled={index === 0} onClick={() => move(index, -1)} label={tv("move_up", { name: label })}>
          <ArrowUp size={18} aria-hidden="true" />
        </IconButton>
        <IconButton className={ICON_BTN} disabled={last} onClick={() => move(index, 1)} label={tv("move_down", { name: label })}>
          <ArrowDown size={18} aria-hidden="true" />
        </IconButton>
        <IconButton className={`${ICON_BTN} ms-auto`} onClick={remove} label={tv("remove", { name: label })}>
          <Trash size={18} aria-hidden="true" />
        </IconButton>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-16">
          <Input size="sm" label={t("option_name_label")} value={row.name} maxLength={NAME_MAX} placeholder={t("option_name_placeholder")}
            onChange={(e) => edit(index, { name: e.target.value })} data-testid="option-name" />
        </div>
        <div className="w-28 max-w-full shrink-0">
          <Input size="sm" label={t("option_price_label")} startAdornment={MARKET.currencySymbol} value={row.price} inputMode="decimal" placeholder="0"
            onChange={(e) => edit(index, { price: e.target.value })} data-testid="option-price" />
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <Checkbox className="flex items-center gap-1.5 text-sm text-text" checked={row.in_stock} aria-label={t("stock_aria", { name: label })}
          onChange={(e) => edit(index, { in_stock: e.target.checked })}>
          {tv("in_stock")}
        </Checkbox>
        <Checkbox className="flex items-center gap-1.5 text-sm text-text" checked={row.is_default}
          onChange={(e) => edit(index, { is_default: e.target.checked })} data-testid="option-default">
          {t("is_default")}
        </Checkbox>
        {sizes.length > 0 && (
          <Checkbox className="flex items-center gap-1.5 text-sm text-text" checked={bySize} data-testid="option-by-size"
            onChange={(e) => {
              setBySize(e.target.checked);
              if (!e.target.checked) edit(index, { sizes: {} });
            }}>
            {t("sizes_toggle")}
          </Checkbox>
        )}
      </div>
      {bySize && sizes.length > 0 && (
        <div className="flex flex-wrap gap-2" data-testid="option-size-prices">
          {sizes.map((size) => (
            <div key={size} className="w-32">
              <Input size="sm" label={t("size_price_label", { size })} startAdornment={MARKET.currencySymbol} value={row.sizes[size] ?? ""} inputMode="decimal"
                placeholder={row.price} onChange={(e) => edit(index, { sizes: { ...row.sizes, [size]: e.target.value } })} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
