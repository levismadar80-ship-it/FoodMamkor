// @ts-check
"use client";

/**
 * Module:   FreeLines
 * Purpose:  The owner adds to an order she took by phone or WhatsApp a line
 *           that is not on her menu («פריט שלא בתפריט»): a name, a quantity
 *           and the price she agreed (MEH-4518). The list of lines added so
 *           far, each with its own remove, and a form that opens on a tap.
 * Touches:  lib/manual-free-lines.js (the store the order bar counts and the
 *           sheet sends). No request of its own.
 * Does NOT: send or price the order (components/public/OrderSheet.jsx does,
 *           through the owner's quote route), or show to a buyer: rendered
 *           only on /producer/dashboard/orders/new and in its order sheet.
 * Related:  backend/app/schemas/product_order_owner_add.py (the same bounds)
 * History:  MEH-4518 (creation, stage B)
 */

import { RowAction, AddButton } from "@/components/ui/ActionButton";
import { surfaceLook } from "@/components/ui/surface-look";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import ActionRow from "@/components/ui/ActionRow";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import { isolate } from "@/lib/bidi";
import { formatAgorot } from "@/lib/money";
import { shekelsText } from "@/lib/product-orders";
import { unreadNumberIn } from "@/lib/number-comma";
import { FREE_NAME_MAX, FREE_QTY_MAX, addFreeLine, readFreeLine, removeFreeLine } from "@/lib/manual-free-lines";
import { menuMatches, menuRows } from "@/lib/menu-match";
import { MAX_LINES } from "@/lib/order-cart-picks";
import { MARKET } from "@/lib/site-region";

/** @typedef {import("@/lib/manual-free-lines").FreeLine} FreeLine */
/** @typedef {import("@/lib/menu-match").MenuRow} MenuRow */

const BLANK = { name: "", qty: "1", price: "" };

/** @param {{ line: FreeLine }} props */
function FreeLineRow({ line }) {
  const t = useTranslations("producer.detail.order_sheet.free_line");
  return (
    <li className="flex items-center gap-3 py-2" data-testid="free-line">
      <span className="flex-1 min-w-0">
        <span className="block text-text">{line.name}</span>
        <span className="block text-xs text-fg-muted">
          {t("row", { qty: line.qty, price: formatAgorot(line.priceAgorot) })}
        </span>
      </span>
      <RowAction action="delete" label={t("remove", { name: line.name })} onClick={() => removeFreeLine(line.id)} data-testid="free-line-remove" />
    </li>
  );
}

/**
 * The three fields and «הוספה להזמנה». Inside the order sheet it sits in the
 * sheet's own <form>, so Enter adds the line instead of sending the order.
 * `onAdd` takes the line instead of the store (OrderEditDialog.jsx keeps its own).
 * `menu`: a typed name that is on it is offered from there (lib/menu-match.js);
 * `onMenu` adds that row, with the quantity typed, or returns false when the
 * line would pass FREE_QTY_MAX: the form stays open and says the limit.
 * @param {{ onDone: () => void, onAdd?: (line: Omit<FreeLine, "id">) => void, menu?: MenuRow[], onMenu?: (row: MenuRow, qty: number) => boolean | void }} props
 */
export function FreeLineForm({ onDone, onAdd = addFreeLine, menu = [], onMenu }) {
  const t = useTranslations("producer.detail.order_sheet.free_line");
  const tUnits = useTranslations("producer.offer.units");
  const tCommon = useTranslations("reviews"); // «ביטול», a public namespace (messages-hygiene: reuse, not a copy)
  const [typed, setTyped] = useState(BLANK);
  const [error, setError] = useState(/** @type {"name" | "qty" | "price" | null} */ (null));
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  const add = () => {
    // An unreadable price has the value "", which would be added as 0.
    if (unreadNumberIn(box.current)) return;
    const read = readFreeLine(typed);
    if ("error" in read) {
      setError(read.error);
      return;
    }
    onAdd(read.line);
    setTyped(BLANK);
    setError(null);
    onDone();
  };
  const found = onMenu ? menuMatches(typed.name, menu) : [];
  const addFromMenu = (/** @type {MenuRow} */ row) => {
    const qty = Number(typed.qty);
    if (onMenu?.(row, Number.isInteger(qty) && qty >= 1 && qty <= FREE_QTY_MAX ? qty : 1) === false) {
      setError("qty"); // with what the order already has it passes the limit, and nothing was added
      return;
    }
    setTyped(BLANK);
    onDone();
  };
  /** @param {import("react").KeyboardEvent} e */
  const enterAdds = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    add();
  };
  /** @param {keyof typeof BLANK} field @param {string} value */
  const type = (field, value) => setTyped((old) => ({ ...old, [field]: value }));
  return (
    <div ref={box} className={`${surfaceLook("line", "card")} space-y-3 p-3`} data-testid="free-line-form">
      <Input label={t("name")} placeholder={t("name_example")} maxLength={FREE_NAME_MAX} value={typed.name} onChange={(e) => type("name", e.target.value)} error={error === "name" ? t("error_name") : undefined} onKeyDown={enterAdds} data-testid="free-line-name" />
      {found.length > 0 && (
          <InlineMessage as="div" tone="success" variant="box" className="space-y-1 rounded-md p-3" data-testid="free-line-on-menu">
            <p className="text-text">{found.length === 1 ? t("on_menu", { name: isolate(found[0].name), price: shekelsText(found[0].priceAgorot) }) : t("on_menu_many", { name: isolate(found[0].base) })}</p>
            {found.map((row) => (
              <Button key={row.key} type="button" variant="text" size="sm" className="-mx-2 !px-2" onClick={() => addFromMenu(row)} data-testid="free-line-from-menu">
                {found.length === 1 ? t("from_menu") : t("menu_option", { name: row.name, price: shekelsText(row.priceAgorot) })}
              </Button>
            ))}
          </InlineMessage>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Input label={tUnits("units")} type="number" inputMode="numeric" min={1} max={FREE_QTY_MAX} value={typed.qty} onChange={(e) => type("qty", e.target.value)} error={error === "qty" ? t("error_qty", { max: FREE_QTY_MAX }) : undefined} onKeyDown={enterAdds} data-testid="free-line-qty" />
        <Input label={t("price")} startAdornment={MARKET.currencySymbol} type="number" inputMode="decimal" min={0} step="0.01" placeholder="0" value={typed.price} onChange={(e) => type("price", e.target.value)} error={error === "price" ? t("error_price") : undefined} onKeyDown={enterAdds} data-testid="free-line-price" />
      </div>
      <p className="text-sm text-fg-muted">{t("only_here")}</p>
      <ActionRow>
        <Button type="button" size="sm" onClick={add} data-testid="free-line-add">{t("add")}</Button>
        <Button type="button" size="sm" variant="outlined" onClick={onDone} data-testid="free-line-cancel">{tCommon("cancel")}</Button>
      </ActionRow>
    </div>
  );
}

/**
 * The owner's free lines and the way to add one. `hint` (on the page, before
 * any product is picked) says what the button is for.
 * @param {{ lines: FreeLine[], hint?: boolean, products?: any[], picks?: Record<string, number>, onChange?: (key: string, qty: number) => void }} props
 *   products, picks, onChange: the order menu and the cart, for a typed name that is on the menu.
 */
export default function FreeLines({ lines, hint = false, products = [], picks = {}, onChange }) {
  const t = useTranslations("producer.detail.order_sheet.free_line");
  const [open, setOpen] = useState(false);
  // A full cart takes no new menu line, so the typed name stays a free line.
  const full = Object.keys(picks).length >= MAX_LINES;
  const menu = menuRows(products).filter((row) => row.key in picks || !full);
  const addRow = (/** @type {MenuRow} */ row, /** @type {number} */ qty) => {
    const total = (picks[row.key] ?? 0) + qty;
    if (total > FREE_QTY_MAX) return false;
    onChange?.(row.key, total);
  };
  return (
    <section className="space-y-2" data-testid="free-lines" data-count={lines.length}>
      {lines.length > 0 && (
        <ul className="divide-y divide-border-subtle text-sm" aria-label={t("list_label")}>
          {lines.map((line) => <FreeLineRow key={line.id} line={line} />)}
        </ul>
      )}
      {hint && !open && lines.length === 0 && <p className="text-sm text-fg-muted">{t("hint")}</p>}
      {open ? (
        <FreeLineForm onDone={() => setOpen(false)} menu={menu} onMenu={onChange && addRow} />
      ) : (
        <AddButton size="small" onClick={() => setOpen(true)} data-testid="free-line-open">
          {t("open")}
        </AddButton>
      )}
    </section>
  );
}
