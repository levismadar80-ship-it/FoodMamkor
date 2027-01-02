// @ts-check
"use client";

/**
 * Module:   OrderEditDialog
 * Purpose:  «לשנות» on an order that was taken on: a − n + on every line (0
 *           takes it off), a product added from the menu or written by hand,
 *           and the sum after the change, before it is saved.
 * Touches:  PUT /producers/me/product-orders/{id}/lines and the order menu,
 *           through lib/order-edit.js.
 * Does NOT: write to the customer. No message template covers a changed
 *           order, so the card offers a ready WhatsApp text after the save
 *           (OrderEditResult.jsx), and the form says so before it.
 * Related:  OrderCard.jsx (opens it), components/public/OrderStepper.jsx,
 *           FreeLines.jsx (the hand-written line)
 * History:  Refs MEH-3962 (creation, 26/12/2026)
 */

import { AddButton } from "@/components/ui/ActionButton";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import WindowHead from "@/components/ui/WindowHead";
import OrderStepper from "@/components/public/OrderStepper";
import { isolate } from "@/lib/bidi";
import { detailToMessage } from "@/lib/errors";
import { FREE_QTY_MAX } from "@/lib/manual-free-lines";
import { addableLines, editBody, editOrderLines, isChanged, isEmptied, loadAddable, loadFreeAbove, needsFinalPrice, startDraft, totalAfter } from "@/lib/order-edit";
import { agorotFromInput, shekelsText, weighedAmount } from "@/lib/product-orders";
import { siteTells, updatesLive } from "@/lib/order-updates";  // MEH-4467
import { orderLineName } from "@/lib/product-variants";
import { useKeptDraft } from "@/lib/use-kept-draft";
import { FreeLineForm } from "./FreeLines";
import useLineText from "./use-line-text";
import OptionalMark from "@/components/ui/OptionalMark";
import { MARKET } from "@/lib/site-region";

/** @typedef {import("@/lib/order-edit").Draft} Draft */

/** One line and its − n +. @param {{ id: string, name: string, text: string, qty: number, onQty: (qty: number) => void }} props */
function EditedLine({ id, name, text, qty, onQty }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2" data-testid="order-edit-line">
      <span className={`min-w-0 flex-1 break-words text-sm ${qty === 0 ? "text-fg-muted line-through" : "text-text"}`}>{text}</span>
      <OrderStepper outlined product={{ id, name, in_stock: true }} qty={qty} onChange={(_, next) => onQty(next)} />
    </li>
  );
}

/** @param {{ order: any, draft: Draft, setDraft: (next: Draft) => void }} props */
function DraftLines({ order, draft, setDraft }) {
  const lineText = useLineText();
  // The stepper says how many; a weighed line keeps its words, since one step is not one kilo.
  const rowText = (/** @type {any} */ line) => (weighedAmount(line.price_unit, line.qty) ? lineText(line) : isolate(orderLineName(line)));
  /** @template {{ qty: number }} T @param {T[]} list @param {T} line @param {number} qty */
  const withQty = (list, line, qty) => (qty === 0 ? list.filter((l) => l !== line) : list.map((l) => (l === line ? { ...l, qty } : l)));
  return (
    <ul className="divide-y divide-border">
      {order.items.map((/** @type {any} */ line) => {
        const qty = draft.qtys[line.id];
        return (
          <EditedLine key={line.id} id={line.id} name={line.name} text={rowText({ ...line, qty: qty || line.qty })} qty={qty}
            onQty={(next) => setDraft({ ...draft, qtys: { ...draft.qtys, [line.id]: next } })} />
        );
      })}
      {draft.added.map((line) => (
        <EditedLine key={line.key} id={line.key} name={line.name} text={rowText(line)} qty={line.qty}
          onQty={(next) => setDraft({ ...draft, added: withQty(draft.added, line, next) })} />
      ))}
      {draft.free.map((line) => (
        <EditedLine key={line.id} id={line.id} name={line.name} text={rowText(line)} qty={line.qty}
          onQty={(next) => setDraft({ ...draft, free: withQty(draft.free, line, next) })} />
      ))}
    </ul>
  );
}

/** Add from the menu, or a line that is not on it. @param {{ order: any, products: any[], draft: Draft, setDraft: (next: Draft) => void }} props */
function AddProduct({ order, products, draft, setDraft }) {
  const t = useTranslations("dashboard.producer.orders.edit");
  const tFree = useTranslations("producer.detail.order_sheet.free_line");
  const tProducts = useTranslations("dashboard.producer.orders.products");
  const [writing, setWriting] = useState(false);
  const choices = addableLines(products, order, draft.added);
  const pick = (/** @type {string} */ key) => {
    const line = choices.find((c) => c.key === key);
    if (line) setDraft({ ...draft, added: [...draft.added, line] });
  };
  // A typed name that is on the menu: one more of a line the order has, or a new menu line.
  const held = order.items.filter((/** @type {any} */ l) => l.product_id && (l.options ?? []).length === 0);
  const menu = [
    ...held.map((/** @type {any} */ l) => ({ key: l.id, name: orderLineName(l), base: l.name, priceAgorot: l.unit_price_agorot })),
    ...[...draft.added, ...choices].map((c) => ({ key: c.key, name: c.name, base: products.find((p) => p.id === c.productId)?.name ?? c.name, priceAgorot: c.priceAgorot })),
  ];
  const fromMenu = (/** @type {{ key: string }} */ { key }, /** @type {number} */ qty) => {
    const has = draft.qtys[key] ?? draft.added.find((l) => l.key === key)?.qty ?? 0;
    if (has + qty > FREE_QTY_MAX) return false;
    if (key in draft.qtys) return setDraft({ ...draft, qtys: { ...draft.qtys, [key]: draft.qtys[key] + qty } });
    const there = draft.added.some((line) => line.key === key);
    const line = choices.find((c) => c.key === key);
    return setDraft({ ...draft, added: there || !line ? draft.added.map((l) => (l.key === key ? { ...l, qty: l.qty + qty } : l)) : [...draft.added, { ...line, qty }] });
  };
  return (
    <div className="space-y-2">
      {choices.length > 0 && (
        <Select label={<>{t("add_label")} <OptionalMark /></>} value="" onChange={(/** @type {any} */ e) => pick(e.target.value)} data-testid="order-edit-add">
          <option value="">{tProducts("pairs_add")}</option>
          {choices.map((c) => <option key={c.key} value={c.key}>{tFree("menu_option", { name: c.name, price: shekelsText(c.priceAgorot) })}</option>)}
        </Select>
      )}
      {writing ? (
        <FreeLineForm
          menu={menu}
          onMenu={fromMenu}
          onAdd={(line) => setDraft({ ...draft, free: [...draft.free, { ...line, id: `free-${draft.free.length}-${line.name}` }] })}
          onDone={() => setWriting(false)}
        />
      ) : (
        <AddButton size="small" onClick={() => setWriting(true)} data-testid="order-edit-free">
          {tFree("open")}
        </AddButton>
      )}
    </div>
  );
}

/** @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props */
export default function OrderEditDialog({ order: live, onClose, onDone }) {
  // The board refreshes behind the open form; the draft belongs to this one.
  const [order] = useState(live);
  const t = useTranslations("dashboard.producer.orders.edit");
  const tActions = useTranslations("dashboard.producer.orders.actions");
  const tCommon = useTranslations("common");
  // Closing keeps what was changed, unless the order itself changed meanwhile.
  const [form, setForm, forget] = useKeptDraft(`order-edit:${order.id}`, { draft: startDraft(order), price: "" });
  const { draft, price } = form;
  const setDraft = (/** @type {Draft} */ next) => setForm((old) => ({ ...old, draft: next }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [products, setProducts] = useState(/** @type {any[]} */ ([]));
  const [freeAbove, setFreeAbove] = useState(/** @type {number | null} */ (null));
  useEffect(() => {
    let mounted = true;
    // A menu that did not load leaves the hand-written line, which needs none.
    loadAddable(order.producer_id)
      .then((list) => mounted && setProducts(list))
      .catch(() => {
        // The hand-written line stays.
      });
    loadFreeAbove(order)
      .then((sum) => mounted && setFreeAbove(sum))
      .catch(() => {
        // The total shows the fee it has now; the saved order shows the new one.
      });
    return () => {
      mounted = false;
    };
  }, [order]);
  const asksPrice = needsFinalPrice(order, draft);
  const emptied = isEmptied(draft);

  const save = async (/** @type {any} */ e) => {
    e.preventDefault();
    if (busy) return;
    const typed = asksPrice ? agorotFromInput(price) : null;
    if (asksPrice && (typed === null || Number.isNaN(typed))) {
      setError(tActions("price_needed"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await editOrderLines(order.id, editBody(order, draft, typed));
      forget();
      onDone(saved);
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tActions("failed"));
      setBusy(false);
    }
  };

  return (
    <Dialog mobileSheet labelledBy="order-edit-title" size="sm" as="form" noValidate onSubmit={save} onClose={onClose} testId="order-edit-dialog">
      <div className="space-y-4">
        <WindowHead id="order-edit-title" title={t("title")} onClose={onClose} closeLabel={tCommon("aria.close")} closeTestId="order-edit-close" autofocusClose />
        <DraftLines order={order} draft={draft} setDraft={setDraft} />
        <AddProduct order={order} products={products} draft={draft} setDraft={setDraft} />
        {asksPrice ? (
          <Input label={t("final_price")} required startAdornment={MARKET.currencySymbol} helperText={t("final_price_help")} inputMode="decimal" value={price}
            onChange={(/** @type {any} */ e) => setForm((old) => ({ ...old, price: e.target.value }))} data-testid="order-edit-price" />
        ) : (
          <p className="font-bold text-text" aria-live="polite" data-testid="order-edit-total">
            {t("total_after", { total: shekelsText(totalAfter(order, draft, products, freeAbove)) })}
          </p>
        )}
        <p className="text-sm text-fg-muted">{emptied ? t("emptied") : t(siteTells(order) ? "will_tell" : updatesLive() ? "no_message_own" : "no_message")}</p>
        {error && <InlineMessage tone="error">{error}</InlineMessage>}
        <ActionRow>
          <Button type="submit" loading={busy} disabled={emptied || !isChanged(order, draft)} data-testid="order-edit-save">{t("save")}</Button>
        </ActionRow>
      </div>
    </Dialog>
  );
}
