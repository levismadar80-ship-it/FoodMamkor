// @ts-check
"use client";

/**
 * Module:   OrderFiles
 * Purpose:  «הורדת קבצים» inside «סיכום החודש»: one period (a month or a
 *           whole year), as two CSV files: every order (products, group
 *           buys and surprise bags, cancelled ones too, with its status) and the payments for the accountant.
 * Touches:  GET /producers/me/product-orders/export via lib/order-export.js,
 *           read only when a button is pressed.
 * Does NOT: include sign-ups to workshops and events (said under the
 *           button; they have their own file in RegistrationsList), or a
 *           customer's phone and address. Issues no receipt.
 * Related:  components/dashboard/orders/OrderMonthCard.jsx
 * History:  MEH-3962 follow-up (creation, 25/12/2026) · group buys and surprise
 *           bags in the same file (25/12/2026)
 */

import ActionButton from "@/components/ui/ActionButton";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import Select from "@/components/ui/Select";
import { errorMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import { downloadCsv } from "@/lib/order-customers";
import { filePeriods, loadExport, ordersCsv } from "@/lib/order-export";
import useWeighedLine from "@/lib/use-weighed-line";
import { paymentsCsv } from "@/lib/order-month";
import { statusWord } from "@/lib/parcel";
import { GROUP_BUY_STATUSES } from "@/lib/server-lists";

// A join nobody marked says where its group stands.
const GROUP_STATES = new Set(GROUP_BUY_STATUSES);

/** The two files' texts, with the site's own words for a status and a method. */
function useCsvTexts() {
  const t = useTranslations("dashboard.producer.orders.month");
  const tOrders = useTranslations("dashboard.producer.orders");
  const tStatus = useTranslations("order_status.progress");
  const tMethods = useTranslations("dashboard.producer.payment_info.methods");
  const tKind = useTranslations("home.whats_on.type");
  const tItem = useTranslations("rescue.dashboard.item");
  const tGroup = useTranslations("my_orders.group_buy_status");
  const tBilling = useTranslations("billing_kind");
  const weighed = useWeighedLine();
  const locale = useLocale();
  const date = (/** @type {string} */ iso) => formatDate(iso, locale);
  return {
    /** @param {import("@/lib/order-export").OrdersExport} data */
    orders: (data) =>
      ordersCsv(data.orders, {
        headers: [
          t("files.csv.kind"), t("files.csv.due"), t("files.csv.sent"), t("csv.customer"), tStatus("label"),
          t("files.csv.source"), t("files.csv.items"), t("files.csv.total"), t("files.csv.paid"),
        ],
        date,
        kind: ({ kind, items }) => {
          if (kind === "product") return tBilling("product_order");
          // One leftover item sold like a bag (MEH-4421) is not a surprise bag.
          return kind === "rescue" && items[0]?.name ? tItem("kind_item") : tKind(kind);
        },
        customer: ({ customer_name, pickup_code }) =>
          customer_name ?? (pickup_code ? t("files.csv.code", { code: pickup_code }) : ""),
        status: ({ kind, status, fulfilment }) => {
          if (kind === "group_buy" && GROUP_STATES.has(status)) return tGroup(status);
          // A reserved bag needs no approval: it is an approved order.
          return tOrders(`status.${status === "reserved" ? "confirmed" : statusWord({ status, fulfilment })}`);
        },
        source: (key) => (key === "owner" ? tOrders("manual_badge") : t("files.csv.from_site")),
        item: ({ name: product, variant_name, qty, price_unit }) => {
          const bare = product ?? tKind("rescue");
          const name = variant_name ? t("top_variant", { name: bare, variant: variant_name }) : bare;
          return weighed({ price_unit, qty, name }) ?? t("files.csv.item", { name, qty });
        },
      }),
    /** @param {import("@/lib/order-export").OrdersExport} data */
    payments: (data) =>
      paymentsCsv(data.payments, {
        headers: [tOrders("payments.date"), t("csv.customer"), t("csv.order_day"), t("csv.method"), tOrders("payments.amount")],
        date,
        method: (key) => tMethods(key),
      }),
  };
}

/** @typedef {"orders" | "payments"} FileKind */

/** @type {FileKind[]} */
const BOTH_FILES = ["orders", "payments"];
/** @type {FileKind[]} */
const ORDERS_FILE = ["orders"];

/**
 * `alone`: the card is only this (a business with no product orders), so there
 * is one file, its button is the card's main action, and the card's own
 * heading already names it.
 * @param {{ month: string, current: string, alone?: boolean }} props the month on screen and today's month, YYYY-MM
 */
export default function OrderFiles({ month, current, alone = false }) {
  const t = useTranslations("dashboard.producer.orders.month");
  const tError = useTranslations("error");
  const locale = useLocale();
  const texts = useCsvTexts();
  // Nothing picked = the month on screen, also after it moves.
  const [picked, setPicked] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(/** @type {FileKind | null} */ (null));
  const [note, setNote] = useState(/** @type {{ period: string, kind: FileKind, text: string, failed: boolean } | null} */ (null));
  const period = picked ?? month;
  const { years, months } = filePeriods(current, month);

  /** @param {FileKind} kind */
  const download = async (kind) => {
    setBusy(kind);
    setNote(null);
    try {
      const data = await loadExport(period);
      if (data[kind].length === 0) setNote({ period, kind, text: t(`files.no_${kind}`), failed: false });
      else downloadCsv(texts[kind](data), `${kind}-${period}.csv`);
    } catch (err) {
      setNote({ period, kind, text: errorMessage(err, tError), failed: true });
    } finally {
      setBusy(null);
    }
  };

  // An answer about another period is not shown under this one.
  const shown = (/** @type {FileKind} */ kind, /** @type {boolean} */ failed) =>
    note?.kind === kind && note.period === period && note.failed === failed ? note.text : null;

  return (
    <div className={alone ? "space-y-4" : "space-y-4 border-t border-border pt-4"} data-testid="orders-files">
      {!alone && <Heading level={3} size={4}>{t("files.title")}</Heading>}
      <div className="sm:max-w-xs">
        {/* The answer belongs to the period it was asked for, so that stays put until it lands. */}
        <Select
          label={t("files.period")}
          value={period}
          onChange={(/** @type {import("react").ChangeEvent<HTMLSelectElement>} */ event) => setPicked(event.target.value)}
          disabled={busy !== null}
          data-testid="orders-files-period"
        >
          {years.map((year) => <option key={year} value={year}>{t("files.year", { year })}</option>)}
          {months.map((one) => <option key={one} value={one}>{formatDate(`${one}-01`, locale, "monthYear")}</option>)}
        </Select>
      </div>
      <div className={alone ? "sm:max-w-xs" : "grid gap-4 sm:grid-cols-2"}>
        {(alone ? ORDERS_FILE : BOTH_FILES).map((kind) => (
          <div key={kind} className="space-y-2">
            <ActionButton
              action="download"
              variant={alone ? "primary" : "outlined"}
              className="w-full"
              onClick={() => download(kind)}
              loading={busy === kind}
              disabled={busy !== null && busy !== kind}
              data-testid={`orders-files-${kind}`}
            >
              {t(`files.${kind}`)}
            </ActionButton>
            <p className="text-xs text-fg-muted">{t(`files.${kind}_note`)}</p>
            <div data-testid={`orders-files-${kind}-note`}>
              <p role="status" className="text-sm text-text">{shown(kind, false)}</p>
              {shown(kind, true) && <InlineMessage>{shown(kind, true)}</InlineMessage>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
