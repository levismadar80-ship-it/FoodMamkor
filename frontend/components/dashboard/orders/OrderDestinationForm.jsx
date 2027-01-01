// @ts-check
"use client";
/**
 * Module:   OrderDestinationForm
 * Purpose:  The add form of «לשלוח הזמנות גם למישהו נוסף» (WhatsApp or email,
 *           an optional name, which orders they get and when), and what the owner does next once it is added:
 *           forward the confirm link from her own WhatsApp, or wait for the
 *           confirm email to be clicked.
 * Touches:  POST /producers/me/order-destinations (via lib/order-destinations).
 * Does NOT: list or remove addresses (OrderDestinationsCard.jsx), or send the
 *           WhatsApp message itself: the owner sends it from her phone
 *           (ShareMessageActions opens her WhatsApp on that number).
 * Related:  components/ShareMessageActions.jsx, lib/order-destinations.js
 * History:  MEH-4432 (creation, 08/12/2026) · MEH-4467 (one point only, or a backup, 26/12)
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import ActionRow from "@/components/ui/ActionRow";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import PillChoice from "@/components/ui/PillChoice";
import ShareMessageActions from "@/components/ShareMessageActions";
import { CHANNEL_ICONS } from "@/lib/channel-icons";
import { iconOptions } from "@/lib/choice-icons";
import { SITE_URL } from "@/lib/env";
import { errorMessage } from "@/lib/errors";
import { addDestination, BACKUP_STEP } from "@/lib/order-destinations";
import { orderGroups, scopeBody } from "@/lib/order-scope";
import SHARED from "@/lib/server-form-constants.json";

import OrderScopeSelect from "./OrderScopeSelect";
import OrderSendWhenSelect from "./OrderSendWhenSelect";

/**
 * The owner's sentence for a refused call: a daily cap gets its own line
 * (the shared «נסו שוב בעוד כמה דקות» would be wrong for a 10-a-day limit).
 * @param {any} err
 * @param {(key: string) => string} t this card's translator
 * @param {(key: string) => string} tError the `error` translator
 */
export function destinationError(err, t, tError) {
  return err?.response?.status === 429 ? t("too_many") : errorMessage(err, tError);
}

/**
 * What to do after an add or a fresh request: WhatsApp → the message to
 * forward (or, when we could not build the link, try again later); email →
 * sent, or not sent now.
 * @param {{ started: import("@/lib/order-destinations").DestinationStarted }} props
 */
export function NextStep({ started }) {
  const t = useTranslations("dashboard.producer.orders.destinations");
  const dest = started.destination;
  if (dest.channel === "whatsapp") {
    if (!started.verify_link) {
      return <InlineMessage tone="info" data-testid="destinations-next-nolink">{t("wa_no_link")}</InlineMessage>;
    }
    return (
      <div role="status" className="space-y-2 rounded-md bg-background p-3" data-testid="destinations-next-whatsapp">
        <p className="text-sm text-text">{t("wa_after")}</p>
        <ShareMessageActions text={t("forward_message", { link: started.verify_link, privacy: `${SITE_URL}/privacy` })} phone={dest.address} testIdPrefix="destinations-share" />
      </div>
    );
  }
  const sent = Boolean(started.email_sent);
  return (
    <InlineMessage tone={sent ? "success" : "info"} data-testid="destinations-next-email">
      {sent ? t("email_after", { address: dest.address }) : t("email_not_sent")}
    </InlineMessage>
  );
}

/** @param {{ groups?: import("@/lib/order-scope").OrderGroups, onAdded: (s: import("@/lib/order-destinations").DestinationStarted) => void, onCancel: () => void }} props */
export default function OrderDestinationForm({ groups = orderGroups({}), onAdded, onCancel }) {
  const t = useTranslations("dashboard.producer.orders.destinations");
  const tError = useTranslations("error");
  const tOrders = useTranslations("dashboard.producer.orders");
  const tChannel = useTranslations("dashboard.producer.orders.customer_messages.channels");
  const [channel, setChannel] = useState(/** @type {"whatsapp" | "email"} */ ("whatsapp"));
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [scope, setScope] = useState("all");
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wa = channel === "whatsapp";

  /** @param {import("react").FormEvent} e */
  const submit = (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    addDestination({ channel, address, label, ...scopeBody(scope), ...(step === BACKUP_STEP && { step }) })
      .then(onAdded)
      .catch((err) => setError(destinationError(err, t, tError)))
      .finally(() => setBusy(false));
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-md border border-border p-3" data-testid="destinations-form">
      <p className="text-sm text-fg-muted">{t("form.duty")}</p>
      <PillChoice
        layout="tiles"
        label={t("form.channel")}
        value={channel}
        onChange={(v) => { setChannel(v === "email" ? "email" : "whatsapp"); setAddress(""); }}
        testId="destinations-channel"
        options={iconOptions(["whatsapp", "email"], CHANNEL_ICONS, (c) => tChannel(c))}
      />
      <Input
        type={wa ? "tel" : "email"}
        dir="ltr"
        required
        minLength={3}
        label={t(wa ? "form.phone_label" : "form.email_label")}
        placeholder={wa ? "050-1234567" : "name@example.com"}
        value={address}
        onChange={(e) => setAddress(e.target.value)}
        data-testid="destinations-address"
      />
      <Input label={t("form.label_label")} placeholder={t("form.label_placeholder")} {...serverTextLimit(SHARED.field_max.OrderDestinationCreate.label)} value={label} onChange={(e) => setLabel(e.target.value)} data-testid="destinations-label" />
      <OrderScopeSelect groups={groups} value={scope} onChange={setScope} data-testid="destinations-point" />
      <OrderSendWhenSelect value={step} onChange={setStep} data-testid="destinations-form-when" />
      {error && <InlineMessage>{error}</InlineMessage>}
      <ActionRow>
        <Button type="submit" size="sm" loading={busy} data-testid="destinations-submit">{t("form.submit")}</Button>
        <Button type="button" variant="outlined" size="sm" onClick={onCancel}>{tOrders("staff_leave_cancel")}</Button>
      </ActionRow>
    </form>
  );
}
