// @ts-check
"use client";

/**
 * Module:   HandoverLinkCard
 * Purpose:  On one place's own list (the filtered day sheet): the owner makes
 *           a link to that list and sends it to whoever hands the orders over,
 *           a pickup host or a driver, who opens it without an account.
 * Touches:  lib/order-handover.js (read / make / stop the link).
 * Does NOT: send anything itself: WhatsApp opens with the text and she picks
 *           the person. Does NOT keep the link: it is shown once, when made.
 *           The page mounts it for the owner only (the route refuses staff).
 * Related:  OrderCalendarFeedCard.jsx (the same make / remake / stop shape),
 *           app/[locale]/order/handover (what the link opens)
 * History:  MEH-4232 (creation, 22/12/2026)
 */

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Copy, WhatsappLogo } from "@phosphor-icons/react";
import ActionRow from "@/components/ui/ActionRow";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import { SkeletonBlock } from "@/components/Skeleton";
import { copyText } from "@/lib/clipboard";
import { showErrorToast } from "@/lib/errors";
import { createHandoverLink, deleteHandoverLink, loadHandoverLink } from "@/lib/order-handover";
import { dayLabel, hhmm } from "@/lib/product-orders";
import { useAskFirst } from "@/lib/use-ask-first";
import { showToast } from "@/lib/toast";
import { getWhatsAppHref } from "@/lib/utils";

/** @typedef {import("@/lib/order-handover").HandoverList} HandoverList */

/** @param {{ url: string, list: HandoverList }} props */
function NewHandoverLink({ url, list }) {
  const t = useTranslations("dashboard.producer.orders.day.handover");
  const tShare = useTranslations("dashboard.producer.share_message");
  const locale = useLocale();
  // The date, never «היום»: the message is read later too.
  const values = { day: dayLabel(`${list.day}T12:00:00Z`, locale), link: url };
  const text = t(list.fulfilment === "pickup" ? "message_pickup" : "message_delivery", values);
  const copy = async () => {
    if (await copyText(url)) showToast.success(t("copied"));
    else showToast.error(tShare("copy_failed"));
  };
  return (
    <div className="space-y-3" data-testid="handover-link-fresh">
      {/* The link opens buyers' details: Clarity records page text unless told not to. */}
      <p dir="ltr" className="[overflow-wrap:anywhere] rounded-md bg-background p-2 text-xs text-text" data-clarity-mask="true" data-testid="handover-link-url">{url}</p>
      <ActionRow>
        <Button size="sm" onClick={() => window.open(getWhatsAppHref("", text), "_blank", "noopener,noreferrer")} leadingIcon={<WhatsappLogo size={18} aria-hidden="true" />} data-testid="handover-link-whatsapp">
          {tShare("send")}
        </Button>
        <Button variant="outlined" size="sm" onClick={copy} leadingIcon={<Copy size={18} aria-hidden="true" />} data-testid="handover-link-copy">
          {t("copy")}
        </Button>
      </ActionRow>
      <p className="text-xs text-fg-muted">{t("once")}</p>
    </div>
  );
}

/** Mount it with a `key` per list, so another list starts clean. It stands from
 * the start, with a bar for the button: coming in with the answer, it pushed the
 * day's orders 220 px down after they were on screen (e2e flows/73, 30/12).
 * @param {{ list: HandoverList }} props */
export default function HandoverLinkCard({ list }) {
  const t = useTranslations("dashboard.producer.orders.day.handover");
  // «יצירת קישור חדש» / «הפסקת הקישור» live once, under the calendar link.
  const tFeed = useTranslations("dashboard.producer.orders.feed");
  const tError = useTranslations("error");
  const tAsk = useTranslations("ask_first");
  const { ask, question } = useAskFirst();
  const locale = useLocale();
  const [until, setUntil] = useState(/** @type {string | null} */ (null));
  const [url, setUrl] = useState(/** @type {string | null} */ (null));
  const [known, setKnown] = useState(false);
  const [busy, setBusy] = useState(false);
  const card = useRef(/** @type {HTMLElement | null} */ (null));
  const { day, fulfilment, place } = list;

  useEffect(() => {
    let live = true;
    loadHandoverLink({ day, fulfilment, place })
      .then((got) => live && setUntil(got.active ? (got.expires_at ?? null) : null))
      // Unknown state: she can still make a link, which replaces any old one.
      .catch(() => {})
      .finally(() => live && setKnown(true));
    return () => {
      live = false;
    };
  }, [day, fulfilment, place]);

  /** @param {Promise<void>} work */
  const settle = (work) => {
    setBusy(true);
    // The pressed button is gone once it worked: focus goes to the card, not to the page's top.
    return work.then(() => card.current?.focus()).catch((err) => showErrorToast(err, tError)).finally(() => setBusy(false));
  };
  const make = () => settle(createHandoverLink(list).then((made) => { setUrl(made.url); setUntil(made.expires_at); }));
  const stop = () => settle(deleteHandoverLink(list).then(() => { setUrl(null); setUntil(null); }));
  const first = known ? <Button size="sm" onClick={make} busy={busy} data-testid="handover-link-make">{t("make")}</Button> : <SkeletonBlock watch className="block h-11 w-36 rounded-full" data-testid="handover-link-wait" />;

  return (
    <Card as="section" ref={card} tabIndex={-1} className="focus-ring space-y-3 print:hidden" aria-labelledby="handover-link-title" data-testid="handover-link">
      <Heading level={2} size={4} id="handover-link-title">{t(fulfilment === "pickup" ? "title_pickup" : "title_delivery")}</Heading>
      <p className="text-sm text-fg-muted">{t(fulfilment === "pickup" ? "body_pickup" : "body_delivery")}</p>
      {url && <NewHandoverLink url={url} list={list} />}
      {until ? (
        <div className="space-y-2" data-testid="handover-link-active">
          <p className="text-sm text-text">{t("active", { day: dayLabel(until, locale), time: hhmm(until) })}</p>
          <ActionRow className="[&>:only-child]:justify-self-start">
            {!url && <Button variant="outlined" size="sm" onClick={() => ask({ title: tAsk("link.remake_title"), body: tAsk("link.list_remake_body"), confirm: tFeed("remake"), danger: false, run: make })} busy={busy} data-testid="handover-link-remake">{tFeed("remake")}</Button>}
            <Button variant="outlined" size="sm" onClick={() => ask({ title: tAsk("link.stop_title"), body: tAsk("link.list_body"), confirm: tFeed("stop"), run: stop })} busy={busy} data-testid="handover-link-stop">{tFeed("stop")}</Button>
          </ActionRow>
          {!url && <p className="text-xs text-fg-muted">{t("replace_note")}</p>}
        </div>
      ) : first}
      {question}
    </Card>
  );
}
