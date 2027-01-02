// @ts-check
"use client";

/**
 * Module:   PrepSoldOut
 * Purpose:  «לסמן שאזל» in the ⋮ of a product row of «מה להכין» (a rare
 *           action, Sapir 01/01/2027; MEH-4296): after one
 *           confirming tap, the product comes off every open order of that
 *           day (the total goes down) and an order that held only it is
 *           closed with the usual message. The result says what changed, and
 *           for the orders she had already confirmed it offers a WhatsApp
 *           text to each customer, since no message template covers a line
 *           taken off an order; how many also get the site's email (MEH-4467).
 * Touches:  POST /producers/me/product-orders/sold-out (lib/product-orders.js).
 * Does NOT: decide which orders change — the server does, on the Israel day
 *           (services/product_order_sold_out.py); send the WhatsApp itself.
 * Does NOT: keep the result in the row: the row goes when its orders do, so
 *           OrderPrepList holds the result (SoldOutResult) above the list.
 * Related:  OrderPrepList.jsx (the rows), OrderQuickReplies.jsx (the same wa.me form)
 * History:  MEH-4296 (creation, 16/12/2026); MEH-4875 (orders whose buyer asked for a word first)
 */

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { WhatsappLogo } from "@phosphor-icons/react";

import AdminRowMenu from "@/components/admin/AdminRowMenu";
import { PrivateName } from "@/components/PrivateScreen";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Link from "@/components/ui/Link";
import RunsOutLine from "./RunsOutLine";
import { useOptionalAuth } from "@/lib/auth-context";
import { getWhatsAppChatHref, getWhatsAppHref } from "@/lib/utils";
import { replyName } from "@/lib/order-reminder";
import { hyphenBeforeLatin } from "@/lib/latin-prefix";
import { shekelsText, soldOutForDay, toPayAgorot } from "@/lib/product-orders";
import { uiNames } from "@/components/ui/UiNames";
import { siteTells, updatesLive } from "@/lib/order-updates";  // MEH-4467

const CHAT_LINK = "inline-flex items-center gap-1.5 min-h-touch text-sm font-medium no-underline";

/** @param {{ order: any, product: string, dayName: string }} props */
function TellCustomer({ order, product, dayName }) {
  const t = useTranslations("dashboard.producer.orders.sold_out");
  if (!order.customer_phone) return null;
  const text = t("tell_text", { name: replyName(order.customer_name), product, day: dayName, total: shekelsText(toPayAgorot(order)) });
  return (
    <li>
      <Link
        href={getWhatsAppHref(order.customer_phone, text)}
        target="_blank"
        rel="noopener noreferrer"
        className={CHAT_LINK}
        data-testid="sold-out-tell"
      >
        <WhatsappLogo size={16} aria-hidden="true" />
        {hyphenBeforeLatin(t("tell_link", { name: order.customer_name }))}
      </Link>
    </li>
  );
}

/**
 * MEH-4875: an order left as it was, because its buyer asked for a word first
 * or for something similar. The product comes off only on her own tap.
 * @param {{ order: any, product: string, onTakeOff: (order: any) => Promise<void> }} props
 */
function AskedOrder({ order, product, onTakeOff }) {
  const t = useTranslations("dashboard.producer.orders.sold_out");
  const tOrders = useTranslations("dashboard.producer.orders");
  const labelId = useId();
  const [stage, setStage] = useState(/** @type {"idle" | "busy" | "failed"} */ ("idle"));
  async function run() {
    setStage("busy");
    try {
      await onTakeOff(order);
    } catch {
      setStage("failed");
    }
  }
  return (
    <li className="space-y-1" data-testid="sold-out-asked">
      <p className="font-medium">{order.customer_name}</p>
      <RunsOutLine order={order} />
      {stage === "failed" && <InlineMessage tone="error">{tOrders("actions.failed")}</InlineMessage>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {order.customer_phone && (
          <Link href={getWhatsAppChatHref(order.customer_phone)} target="_blank" rel="noopener noreferrer" className={CHAT_LINK}>
            <WhatsappLogo size={16} aria-hidden="true" />
            {hyphenBeforeLatin(t("tell_link", { name: order.customer_name }))}
          </Link>
        )}
        <Button type="button" variant="outlined" size="sm" onClick={run} busy={stage === "busy"} aria-labelledby={labelId} data-testid="sold-out-asked-yes">{t("asked_yes")}</Button>
        <PrivateName id={labelId}>{t("asked_yes_label", { name: product, customer: order.customer_name })}</PrivateName>
      </div>
    </li>
  );
}

/**
 * What «נגמר» did, held by OrderPrepList so it stays after the rows re-read.
 * @param {{ done: { result: any, name: string, dayName: string }, onTakeOff: (order: any) => Promise<void>, onClose: () => void }} props
 */
export function SoldOutResult({ done, onTakeOff, onClose }) {
  const t = useTranslations("dashboard.producer.orders.sold_out");
  const tDash = useTranslations("dashboard.producer");
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  const { result, name, dayName } = done;
  // The site messages only a buyer who ordered on it, never one the business added itself.
  const own = result.closed.filter((/** @type {any} */ order) => order.source === "owner").length;
  const told = result.closed.length - own;
  const asked = result.asked ?? []; // MEH-4875; missing until the server has it
  // Also when an asked order's row goes: its button had the focus.
  useEffect(() => box.current?.focus(), [asked.length]);
  const nothing = result.changed.length + result.closed.length + result.skipped + asked.length === 0;
  // A waiting order's buyer sees the new lines when she confirms it; a confirmed one
  // needs her word now, unless the site tells that buyer (MEH-4467).
  const tell = result.changed.filter((/** @type {any} */ order) => order.status !== "pending" && !siteTells(order));
  return (
    <div ref={box} tabIndex={-1} className="space-y-2 rounded-md border border-border p-3 text-sm focus-ring" data-testid="sold-out-result">
      {nothing && <p>{t("none", { name })}</p>}
      {result.changed.length > 0 && <p>{t("changed", { count: result.changed.length, name })}</p>}
      {told > 0 && <p>{t("closed", { count: told, name })}</p>}
      {own > 0 && <p>{t("closed_own", { count: own, name })}</p>}
      {result.skipped > 0 && <p>{t("skipped", { count: result.skipped, name })}</p>}
      {asked.length > 0 && (
        <>
          <p>{t("asked", { count: asked.length, name })}</p>
          <ul className="space-y-3">
            {asked.map((/** @type {any} */ order) => <AskedOrder key={order.id} order={order} product={name} onTakeOff={onTakeOff} />)}
          </ul>
        </>
      )}
      <p className="text-fg-muted">{uiNames(t(result.marked ? "marked" : "not_marked", { name }))}</p>
      {updatesLive() && result.emailed > 0 && <p data-testid="sold-out-emailed">{t("told", { count: result.emailed })}</p>}
      {tell.length > 0 && (
        <>
          <p className="font-semibold">{t(updatesLive() ? "tell_title_own" : "tell_title", { count: tell.length })}</p>
          <ul>
            {tell.map((/** @type {any} */ order) => <TellCustomer key={order.id} order={order} product={name} dayName={dayName} />)}
          </ul>
          {/* MEH-4467: missing until the server has it. */}
          {!updatesLive() && result.emailed > 0 && <p className="text-fg-muted" data-testid="sold-out-emailed">{t("emailed", { count: result.emailed })}</p>}
        </>
      )}
      <Button type="button" variant="outlined" size="sm" onClick={onClose} data-testid="sold-out-close">{tDash("whats_new.card_close")}</Button>
    </div>
  );
}

/**
 * @param {{ productId: string, name: string, day: string, dayName: string, onDone: (result: any) => void }} props
 */
export default function PrepSoldOut({ productId, name, day, dayName, onDone }) {
  const t = useTranslations("dashboard.producer.orders.sold_out");
  const tOrders = useTranslations("dashboard.producer.orders");
  const tBack = useTranslations("common");
  const tMenu = useTranslations("dashboard.producer.questions"); // «אפשרויות עבור», one wording for every ⋮
  const owner = useOptionalAuth()?.user?.role === "producer";
  const [stage, setStage] = useState(/** @type {"idle" | "ask" | "busy"} */ ("idle"));
  const [failed, setFailed] = useState(false);
  // Focus follows the step: the question's first button, then back to «נגמר».
  const here = useRef(/** @type {any} */ (null));
  const asked = stage !== "idle";
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current && !asked) return;
    moved.current = true;
    here.current?.querySelector("button")?.focus();
  }, [asked]);

  async function run() {
    setStage("busy");
    setFailed(false);
    try {
      onDone(await soldOutForDay(productId, day));
      setStage("idle");
    } catch {
      setFailed(true);
      setStage("ask");
    }
  }

  if (!asked) {
    return (
      <span ref={here} className="shrink-0" data-testid="sold-out-menu">
        <AdminRowMenu
          touch
          ariaLabel={tMenu("menu_aria", { item: name })}
          items={[{ key: "sold_out", label: tOrders("products.bulk_sold_out"), onSelect: () => setStage("ask"), testId: "sold-out-open" }]}
        />
      </span>
    );
  }
  return (
    <div ref={here} className="w-full space-y-2 rounded-md border border-border p-3 text-sm" data-testid="sold-out-ask">
      <p>{t("confirm", { name, day: dayName })}{owner && <> {uiNames(t("confirm_menu"))}</>}</p>
      {failed && <InlineMessage tone="error">{tOrders("actions.failed")}</InlineMessage>}
      <ActionRow>
        <Button type="button" variant="danger" size="sm" onClick={run} busy={stage === "busy"} data-testid="sold-out-yes">{t("yes")}</Button>
        <Button type="button" variant="outlined" size="sm" onClick={() => setStage("idle")} disabled={stage === "busy"} data-testid="sold-out-no">{tBack("back")}</Button>
      </ActionRow>
    </div>
  );
}
