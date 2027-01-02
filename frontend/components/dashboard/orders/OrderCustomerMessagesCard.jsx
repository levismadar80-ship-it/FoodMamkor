// @ts-check
"use client";

/**
 * Module:   OrderCustomerMessagesCard
 * Purpose:  «מה הלקוחות מקבלים» in the «הזמנות» tab: a closed card that, when
 *           opened, shows the order as a timeline: one step per moment, its
 *           channels as chips; each step opens the exact texts sent then, each under its channel, for a
 *           sample order (grouping: lib/customer-message-steps.js).
 * Touches:  GET /producers/me/product-orders/customer-messages (first open only).
 * Does NOT: send or edit a message, and holds no message text of its own: the
 *           server renders it from the bodies it sends
 *           (backend/app/services/product_order_customer_messages.py).
 * Related:  OrderCustomersCard.jsx (the «לקוחות» tab since MEH-4464), lib/order-customers.js
 * History:  MEH-4034 (creation; Shopify «customer notifications» preview);
 *           MEH-4034 timeline, 04/12/2026 (9 flat rows → steps, Sapir)
 */

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { EnvelopeSimple, WhatsappLogo } from "@phosphor-icons/react";

import ListLoadError from "@/components/ui/ListLoadError";
import { LABEL, surfaceLook } from "@/components/ui/surface-look";
import Box from "@/components/ui/Box";
import Card from "@/components/ui/Card";
import ShowMore from "@/components/ui/ShowMore";
import { groupCustomerMessages } from "@/lib/customer-message-steps";
import { loadCustomerMessages } from "@/lib/order-customers";
import SHARED from "@/lib/server-constants.json";
import { SkeletonRows } from "@/components/Skeleton";
import { uiNames } from "@/components/ui/UiNames";

const STEP_DOT = "absolute start-0 top-3 grid h-5 w-5 place-items-center rounded-full border-2 border-primary bg-surface text-2xs font-bold text-primary";

/**
 * A channel as a small chip with its icon.
 * @param {{ channel: string }} props
 */
function ChannelChip({ channel }) {
  const t = useTranslations("dashboard.producer.orders.customer_messages.channels");
  const wa = channel === "whatsapp";
  const Icon = wa ? WhatsappLogo : EnvelopeSimple;
  return (
    <span className={`${surfaceLook("cream", "round", "none")} ${LABEL.sm} gap-1 whitespace-nowrap text-text`} data-testid="customer-messages-chip">
      <Icon size={12} weight="fill" className={wa ? "text-whatsapp" : "text-primary"} aria-hidden="true" />
      {t(wa ? "whatsapp" : "email")}
    </span>
  );
}

/**
 * One step of the order: its title opens the messages sent at that moment.
 * @param {{ step: import("@/lib/customer-message-steps").MessageStep, n: number | null }} props
 */
function StepRow({ step, n }) {
  const t = useTranslations("dashboard.producer.orders.customer_messages.steps");
  const textId = useId();
  const [open, setOpen] = useState(false);
  const channels = [...new Set(step.messages.map((m) => m.channel))];
  return (
    <li className="relative ps-8 pb-2" data-testid="customer-messages-row" data-step={step.key}>
      <span className={`${STEP_DOT} ${step.side ? "border-dashed" : ""}`} aria-hidden="true">{n ?? ""}</span>
      <ShowMore size="inline" label={t(`${step.key}.title`)} expanded={open} onClick={() => setOpen(!open)} aria-controls={textId} />
      <p className="-mt-2 text-xs text-fg-muted">{uiNames(t(`${step.key}.when`))}</p>
      {!open && (
        <div className="mt-1 flex flex-wrap gap-1">
          {channels.map((c) => <ChannelChip key={c} channel={c} />)}
        </div>
      )}
      <div id={textId} hidden={!open} className="mt-2 space-y-2">
        {step.messages.map((m) => (
          <div key={`${m.kind}-${m.channel}`} data-testid="customer-messages-text">
            <ChannelChip channel={m.channel} />
            <Box as="p" tone="cream" bare className="mt-1 whitespace-pre-line break-words p-3 text-sm text-text">{m.text}</Box>
          </div>
        ))}
      </div>
    </li>
  );
}

/** @param {{ messages: import("@/lib/order-customers").CustomerMessage[] }} props */
function MessageSteps({ messages }) {
  const t = useTranslations("dashboard.producer.orders.customer_messages");
  const steps = groupCustomerMessages(messages);
  const main = steps.filter((s) => !s.side);
  const side = steps.filter((s) => s.side);
  return (
    <div data-testid="customer-messages-rows">
      <ol className="relative before:absolute before:start-[9px] before:top-4 before:bottom-4 before:w-0.5 before:bg-primary/30">
        {main.map((s, i) => <StepRow key={s.key} step={s} n={i + 1} />)}
      </ol>
      {side.length > 0 && (
        <>
          <p className="mt-2 mb-1 text-xs font-semibold text-fg-muted" data-testid="customer-messages-side">{t("side_heading")}</p>
          <ul>
            {side.map((s) => <StepRow key={s.key} step={s} n={null} />)}
          </ul>
        </>
      )}
      <p className="mt-3 border-t border-border pt-3 text-xs text-fg-muted">{t(SHARED.order_review_whatsapp_live ? "footnote_review_whatsapp" : "footnote")}</p>
    </div>
  );
}

export default function OrderCustomerMessagesCard() {
  const t = useTranslations("dashboard.producer.orders.customer_messages");
  const tA11y = useTranslations("a11y");
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState(
    /** @type {{ messages?: import("@/lib/order-customers").CustomerMessage[], failed?: boolean }} */ ({}),
  );
  const inFlight = useRef(false);

  const load = () => {
    if (state.messages || inFlight.current) return;
    inFlight.current = true;
    setState({});
    loadCustomerMessages()
      .then((messages) => setState({ messages }))
      .catch(() => setState({ failed: true }))
      .finally(() => {
        inFlight.current = false;
      });
  };
  const toggle = () => {
    setOpen(!open);
    if (!open) load();
  };

  return (
    <Card as="section" data-testid="customer-messages">
      <ShowMore size="inline" label={t("title")} expanded={open} onClick={toggle} aria-controls={panelId} />
      <div id={panelId} className="pt-2 space-y-3" hidden={!open}>
        {open && <p className="text-sm text-fg-muted">{t("intro")}</p>}
        {open && state.failed && <ListLoadError inline message={t("failed")} onRetry={load} testId="customer-messages-load-error" />}
        {open && !state.failed && !state.messages && (
          <SkeletonRows count={3} lines={2} rowClassName="py-1" className="" label={tA11y("loading")} />
        )}
        {open && state.messages && <MessageSteps messages={state.messages} />}
      </div>
    </Card>
  );
}
