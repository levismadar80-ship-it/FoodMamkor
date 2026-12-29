// @ts-check
"use client";

/**
 * Module:   OrderCalendarFeedCard
 * Purpose:  «ההזמנות ביומן שלכם» in the orders settings: the owner makes a
 *           private link and adds it to Google Calendar or her iPhone, and her
 *           confirmed orders appear there (time, first name, items).
 * Touches:  /producers/me/orders-calendar via lib/order-feed.js.
 * Does NOT: show to order staff (the page mounts it for the owner only, and
 *           the route refuses staff), or keep the link: it is shown once,
 *           when made; only its hash is stored.
 * Related:  components/dashboard/orders/OrderMonthCard.jsx (the same card
 *           shape), backend/app/services/product_order_feed.py
 * History:  MEH-3962 (creation, 09/12/2026; Google Calendar's «secret address
 *           in iCal format»)
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { CalendarPlus, Copy } from "@phosphor-icons/react";
import ActionRow from "@/components/ui/ActionRow";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import SmallTitle from "@/components/ui/SmallTitle";
import { copyText } from "@/lib/clipboard";
import { showErrorToast } from "@/lib/errors";
import { googleHref, webcalHref } from "@/lib/calendar-links";
import { createFeed, deleteFeed, loadFeedState } from "@/lib/order-feed";
import { useAskFirst } from "@/lib/use-ask-first";
import { showToast } from "@/lib/toast";

/** @param {{ url: string }} props */
function FreshLink({ url }) {
  const t = useTranslations("dashboard.producer.orders.feed");
  const tCommon = useTranslations("common");
  const copy = async () => {
    if (await copyText(url)) showToast.success(t("copied"));
  };
  return (
    <div className="space-y-2" data-testid="orders-feed-link">
      <SmallTitle>{t("link_label")}</SmallTitle>
      {/* The link is the key to her orders: Clarity records page text unless told not to (MEH-3962). */}
      <p dir="ltr" className="[overflow-wrap:anywhere] rounded-md bg-background p-2 text-xs text-text" data-clarity-mask="true" data-testid="orders-feed-url">{url}</p>
      <ActionRow>
        <Button variant="outlined" size="sm" onClick={copy} leadingIcon={<Copy size={18} aria-hidden="true" />} data-testid="orders-feed-copy">
          {t("copy")}
        </Button>
        <Button variant="outlined" size="sm" onClick={() => window.open(googleHref(url), "_blank", "noopener")} leadingIcon={<CalendarPlus size={18} aria-hidden="true" />} data-testid="orders-feed-google">
          {tCommon("add_to_google_calendar")}
        </Button>
        <Button variant="outlined" size="sm" onClick={() => { window.location.href = webcalHref(url); }} leadingIcon={<CalendarPlus size={18} aria-hidden="true" />} data-testid="orders-feed-iphone">
          {tCommon("add_to_iphone_calendar")}
        </Button>
      </ActionRow>
      <p className="text-xs text-fg-muted">{t("private_note")}</p>
    </div>
  );
}

/** @param {{ active: boolean, url: string | null, busy: boolean, make: () => void, remake: () => void, stop: () => void }} props */
function FeedBody({ active, url, busy, make, remake, stop }) {
  const t = useTranslations("dashboard.producer.orders.feed");
  if (url) return <FreshLink url={url} />;
  if (!active) {
    return (
      <Button size="sm" onClick={make} busy={busy} data-testid="orders-feed-make">{t("make")}</Button>
    );
  }
  return (
    <div className="space-y-2" data-testid="orders-feed-active">
      <p className="text-sm text-text">{t("active")}</p>
      <ActionRow>
        <Button variant="outlined" size="sm" onClick={remake} busy={busy} data-testid="orders-feed-remake">{t("remake")}</Button>
        <Button variant="outlined" size="sm" onClick={stop} busy={busy} data-testid="orders-feed-stop">{t("stop")}</Button>
      </ActionRow>
    </div>
  );
}

export default function OrderCalendarFeedCard() {
  const t = useTranslations("dashboard.producer.orders.feed");
  const tOrders = useTranslations("dashboard.producer.orders");
  const tError = useTranslations("error");
  const tAsk = useTranslations("ask_first");
  const { ask, question } = useAskFirst();
  const [active, setActive] = useState(/** @type {boolean | null} */ (null));
  const [url, setUrl] = useState(/** @type {string | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    loadFeedState()
      .then((got) => live && setActive(got.active))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);

  /** @param {Promise<void>} work */
  const settle = (work) => {
    setBusy(true);
    return work.catch((err) => showErrorToast(err, tError)).finally(() => setBusy(false));
  };
  const make = () => settle(createFeed().then((made) => { setUrl(made); setActive(true); }));
  const stop = () => settle(deleteFeed().then(() => { setUrl(null); setActive(false); }));

  // The card appears once its state is known; a retry keeps it on screen.
  if (active === null && !failed && attempt === 0) return null;
  return (
    <Card as="section" className="space-y-3" aria-labelledby="orders-feed-title" data-testid="orders-feed">
      <Heading level={2} size={4} id="orders-feed-title">{t("title")}</Heading>
      <p className="text-sm text-fg-muted">{t("intro")}</p>
      {failed ? (
        <div className="space-y-2" data-testid="orders-feed-error">
          <InlineMessage>{tOrders("load_error")}</InlineMessage>
          <Button variant="outlined" size="sm" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>{tOrders("retry")}</Button>
        </div>
      ) : (
        <FeedBody active={Boolean(active)} url={url} busy={busy || active === null}
          make={make}
          remake={() => ask({ title: tAsk("link.remake_title"), body: tAsk("link.calendar_remake_body"), confirm: t("remake"), danger: false, run: make })}
          stop={() => ask({ title: tAsk("link.stop_title"), body: tAsk("link.calendar_stop_body"), confirm: t("stop"), run: stop })} />
      )}
      <p className="text-xs text-fg-muted">{t("sync_note")}</p>
      {question}
    </Card>
  );
}
