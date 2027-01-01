// @ts-check
"use client";

/**
 * Module:   HandoverListClient
 * Purpose:  One day's list for the person who hands the orders over. A pickup
 *           host: first name, pickup code, items, the sum to collect. A
 *           driver: name, phone, address with Waze / Google, items, the sum.
 * Touches:  lib/order-handover.js readHandoverList; reads the token from `#t=`
 *           and keeps it in memory only.
 * Does NOT: change an order (the business marks «נמסר» on its own board) or
 *           choose the fields: the server sends only what the holder may see.
 * Related:  components/dashboard/orders/HandoverLinkCard.jsx (makes the link),
 *           OrderDayRow.jsx (the owner's fuller row)
 * History:  MEH-4232 (creation, 22/12/2026);
 *           MEH-4467 (27/12/2026: the list reads itself again while it is open)
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowsClockwise, LinkBreak, Phone } from "@phosphor-icons/react";

import NavigateButton from "@/components/NavigateButton";
import { SkeletonList } from "@/components/Skeleton";
import StatusPage from "@/components/StatusPage";
import Button from "@/components/ui/Button";
import ExternalLink from "@/components/ui/ExternalLink";
import InlineMessage from "@/components/ui/InlineMessage";
import PageTitle from "@/components/ui/PageTitle";
import { addressLine } from "@/lib/address-line";
import { isolate } from "@/lib/bidi";
import { placeOnce } from "@/lib/pickup-point-name"; // MEH-4467
import { tokenFromHash } from "@/lib/buyer-order";
import { telHref } from "@/lib/contact-method";
import { deliveryNavLinks } from "@/lib/nav-links";
import { groupDay } from "@/lib/order-day";
import { giftPhoneText } from "@/lib/order-gift"; // MEH-4876
import { readHandoverList } from "@/lib/order-handover";
import { dayLabel, handoverOf, hhmm, localPhone, rangeEnds, shekelsText } from "@/lib/product-orders";
import { orderLineName } from "@/lib/product-variants";
import useWeighedLine from "@/lib/use-weighed-line";

// The holder looks at this page all day: an order added, cancelled or handed
// over since must not wait for a tap on «רענון הרשימה».
const CHECK_EVERY_MS = 60_000;

/** @param {{ order: any }} props */
function When({ order }) {
  const t = useTranslations("order_handover");
  const when = handoverOf(order);
  // A parcel has a dispatch day and no hour (MEH-4293).
  if (order.fulfilment === "shipping") return <span>{t("parcel")}</span>;
  if (when.open) return <span>{t("no_hour")}</span>;
  const { from, until } = rangeEnds(when.start, when.end);
  return <span>{`${from}–${until}`}</span>;
}

/** @param {{ order: any }} props */
function Items({ order }) {
  const t = useTranslations("order_status");
  const tOwn = useTranslations("order_handover");
  const weighed = useWeighedLine();
  if (order.is_custom) return <p className="text-sm text-text">{tOwn("custom", { guests: order.guests ?? 0 })}</p>;
  return (
    <ul className="text-sm text-text space-y-1">
      {order.items.map((/** @type {any} */ line, /** @type {number} */ index) => {
        const name = isolate(orderLineName(line));
        return <li key={index}>{weighed({ ...line, name }) ?? t("line", { qty: line.qty, name })}</li>;
      })}
    </ul>
  );
}

/** @param {{ order: any }} props */
function Reach({ order }) {
  const t = useTranslations("order_handover");
  const tGift = useTranslations("order_status.gift");
  const address = addressLine(order.delivery_address, order.delivery_city);
  const links = deliveryNavLinks(order.delivery_address, order.delivery_city);
  return (
    <>
      {address && <p className="text-sm text-text" data-testid="handover-address">{isolate(address)}</p>}
      <NavigateButton links={links} testId="handover-nav" place={isolate(address)} className="w-full sm:w-auto" />
      {order.customer_phone && (
        <ExternalLink href={telHref(`+${order.customer_phone}`)} className="inline-flex items-center gap-1.5 min-h-touch text-sm font-semibold text-primary focus-ring rounded-sm" data-testid="handover-call">
          <Phone size={16} aria-hidden="true" />
          {order.is_gift ? tGift("call") : t("call")}
          <span dir="ltr">{order.is_gift ? giftPhoneText(order.customer_phone) : localPhone(order.customer_phone)}</span>
        </ExternalLink>
      )}
    </>
  );
}

/** @param {{ order: any, pickup: boolean }} props */
function HandoverRow({ order, pickup }) {
  const t = useTranslations("order_handover");
  const tGift = useTranslations("order_status.gift");
  return (
    <li className="py-4 space-y-2" data-testid="handover-row">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-text [overflow-wrap:anywhere]">{order.customer_name}</p>
          <p className="text-sm text-fg-muted"><When order={order} /></p>
        </div>
        {order.pickup_code && (
          <p className="shrink-0 text-end" data-testid="handover-code">
            <span className="block text-xs text-fg-muted">{t("code")}</span>
            <span className="text-xl font-bold tabular-nums text-primary" dir="ltr">{order.pickup_code}</span>
          </p>
        )}
      </div>
      <Items order={order} />
      {/* A paid order says so: silence would read as a missing sum. */}
      {/* MEH-4876: a gift is paid by whoever ordered it, never at the door. */}
      {order.is_gift ? (
        <p className="text-sm font-semibold text-text" data-testid="handover-gift">{tGift("driver")}</p>
      ) : order.collect_agorot == null ? (
        <p className="text-sm text-fg-muted" data-testid="handover-paid">{t("paid")}</p>
      ) : (
        <p className="text-sm font-semibold text-text" data-testid="handover-collect">
          {t(order.collect_is_estimate ? "collect_estimate" : "collect", { total: shekelsText(order.collect_agorot) })}
        </p>
      )}
      {!pickup && <Reach order={order} />}
    </li>
  );
}

/** @param {{ list: any, busy: boolean, onRefresh: () => void }} props */
function HandoverList({ list, busy, onRefresh }) {
  const t = useTranslations("order_handover");
  const locale = useLocale();
  const pickup = list.fulfilment === "pickup";
  // The day sheet's own split and order (deliveries by city, then street).
  const split = groupDay(list.orders, list.day);
  const orders = [...split.pickups, ...split.deliveries].flatMap((group) => group.orders);
  const day = dayLabel(`${list.day}T12:00:00Z`, locale);
  return (
    // Buyers' names, phones and addresses: Clarity records page text unless told not to.
    <div className="space-y-4" data-clarity-mask="true" data-testid="handover-list">
      <div>
        <PageTitle kind="tool">{t(pickup ? "heading_pickup" : "heading_delivery", { day })}</PageTitle>
        <p className="text-sm text-fg-muted">{[list.business_name, placeOnce(list.place_label)].filter(Boolean).map(isolate).join(" · ")}</p>
      </div>
      {orders.length === 0 ? (
        <p className="text-fg-muted" data-testid="handover-empty">{t("empty")}</p>
      ) : (
        <>
          <p className="text-sm text-text" data-testid="handover-count">{t("count", { count: orders.length })}</p>
          {pickup && orders.some((order) => order.pickup_code) && <p className="text-sm text-fg-muted">{t("code_hint")}</p>}
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface px-4">
            {orders.map((order, index) => <HandoverRow key={index} order={order} pickup={pickup} />)}
          </ul>
        </>
      )}
      <Button variant="outlined" size="sm" onClick={onRefresh} busy={busy} leadingIcon={<ArrowsClockwise size={18} aria-hidden="true" />} data-testid="handover-refresh">
        {t("refresh")}
      </Button>
      <p className="text-xs text-fg-muted">{t("live_note", { day: dayLabel(list.expires_at, locale), time: hhmm(list.expires_at) })}</p>
    </div>
  );
}

// 422: a token that no list could have.
const LINK_GONE = new Set([404, 410, 422]);

export default function HandoverListClient() {
  const t = useTranslations("order_handover");
  const token = useRef(/** @type {string | null} */ (null));
  const [state, setState] = useState(/** @type {{ list: any, dead: boolean, failed: boolean, busy: boolean }} */ ({ list: null, dead: false, failed: false, busy: true }));

  // The newest read wins: a slow answer for an older link never lands on top.
  const turn = useRef(0);

  const load = useCallback(() => {
    const raw = token.current;
    const mine = ++turn.current;
    /** @param {(was: any) => any} next */
    const settle = (next) => { if (mine === turn.current) setState(next); };
    if (!raw) return Promise.resolve().then(() => settle(() => ({ list: null, dead: true, failed: false, busy: false })));
    return readHandoverList(raw)
      .then((list) => settle(() => ({ list, dead: false, failed: false, busy: false })))
      .catch((err) => {
        const code = err?.response?.status;
        // 404: stopped, expired, replaced or never a link. A list already on
        // screen goes too: its link no longer opens it.
        // Any other refusal passes, and the list is read again by itself: it
        // must not take the addresses from a driver on the way.
        const dead = LINK_GONE.has(code);
        settle((was) => ({ list: dead ? null : was.list, dead, failed: !dead, busy: false }));
      });
  }, []);

  useEffect(() => {
    token.current = tokenFromHash(window.location.hash);
    load();
    // A second link opened in the same tab changes only the hash. A hash with
    // no token is the skip link (#main-content): the list stays.
    const reopen = () => {
      const next = tokenFromHash(window.location.hash);
      if (!next || next === token.current) return;
      token.current = next;
      setState({ list: null, dead: false, failed: false, busy: true });
      load();
    };
    window.addEventListener("hashchange", reopen);
    return () => window.removeEventListener("hashchange", reopen);
  }, [load]);

  // A read that fails keeps the list and says it did not load; the next one
  // that works clears it. A link that stopped working ends the checks.
  const shown = Boolean(state.list);
  useEffect(() => {
    if (!shown) return undefined;
    const check = () => {
      if (document.visibilityState === "visible") void load();
    };
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [shown, load]);

  const refresh = () => {
    setState((was) => ({ ...was, busy: true }));
    load();
  };
  return (
    <div className="max-w-xl mx-auto px-4 py-8 space-y-6" data-testid="handover-page" aria-busy={state.busy}>
      {!state.list && !state.dead && <PageTitle kind="tool">{t("title")}</PageTitle>}
      {state.failed && (
        <div className="space-y-2" data-testid="handover-failed">
          <InlineMessage tone="error">{t("failed")}</InlineMessage>
          {!state.list && <Button variant="outlined" size="sm" onClick={refresh} busy={state.busy} leadingIcon={<ArrowsClockwise size={18} aria-hidden="true" />} data-testid="handover-retry">{t("refresh")}</Button>}
        </div>
      )}
      {/* Always mounted, so a list that dies on refresh is read out. StatusPage
          brings its own side padding, so this page's is taken back. */}
      <div role="status" className="-mx-4">
        {state.dead && (
          <StatusPage
            icon={LinkBreak}
            title={t("dead_title")}
            body={t("dead_body")}
            primary={{ href: "/", label: t("home") }}
            testid="handover-dead"
          />
        )}
      </div>
      {state.list && <HandoverList list={state.list} busy={state.busy} onRefresh={refresh} />}
      {!state.list && !state.dead && !state.failed && (
        // data-route-loader: the footer waits while this shows (MEH-3878).
        <div data-route-loader="">
          <SkeletonList count={3} />
        </div>
      )}
    </div>
  );
}
