// @ts-check
"use client";

/**
 * Module:   OrderCustomersCard
 * Purpose:  «הלקוחות שלכם» in the «לקוחות» tab of orders: who ordered through the site,
 *           how many times and when last, «לקוח חוזר» from two orders, and a
 *           CSV download so the business keeps its own list (always the whole
 *           list). «לא הזמינו מזמן» narrows what is shown.
 * Touches:  GET /producers/me/product-orders/customers (lib/order-customers.js).
 * Does NOT: offer a message to someone who has not ordered lately: buyers gave
 *           their details for the order only, and an advertisement needs their
 *           consent (section 30A of the Communications Law). Does NOT:
 *           show the phone on screen — each order card already does; the
 *           phone is in the CSV. Does NOT show a list that did not load as
 *           «no customers»: it says so, with «נסו שוב» (MEH-4467).
 * Related:  backend/app/services/product_order_customers.py (who counts)
 * History:  MEH-3561 (creation); MEH-4038 (a private note per customer);
 *           Refs MEH-3962 («לא הזמינו מזמן», 26/12/2026)
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DownloadSimple } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import ListLoadError from "@/components/ui/ListLoadError";
import PillChoice from "@/components/ui/PillChoice";
import ShowMore from "@/components/ui/ShowMore";
import { formatDate } from "@/lib/format-date";
import { israelToday } from "@/lib/israel-date";
import { LAPSED_DAYS, REPEAT_FROM, customersCsv, downloadCsv, lapsedCustomers, loadCustomers } from "@/lib/order-customers";
import { isolate } from "@/lib/bidi";  // MEH-3978
import { shekelsText } from "@/lib/product-orders";  // Refs MEH-3962
import { saveCustomerNote } from "@/lib/owner-notes";  // MEH-4038
import OwnerNoteField from "./OwnerNoteField";

export const FIRST_ROWS = 10;

export default function OrderCustomersCard() {
  const t = useTranslations("dashboard.producer.orders.customers");
  const tError = useTranslations("dashboard.producer.section_errors");
  const locale = useLocale();
  const [customers, setCustomers] = useState(/** @type {import("@/lib/order-customers").Customer[] | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [view, setView] = useState("everyone");

  useEffect(() => {
    let live = true;
    loadCustomers()
      .then((rows) => live && setCustomers(rows))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  const retry = () =>
    loadCustomers()
      .then((rows) => {
        setCustomers(rows);
        setFailed(false);
      })
      .catch(() => { /* the error message is still on screen with its retry button */ }); // the message is still on screen

  if (failed) {
    return (
      <Card as="section" className="space-y-3" aria-labelledby="orders-customers-title">
        <Heading level={2} size={4} id="orders-customers-title">{t("title")}</Heading>
        <ListLoadError inline message={tError("tools")} onRetry={retry} testId="orders-customers-load-error" />
      </Card>
    );
  }
  if (customers === null) return null;
  /** MEH-4038: save one customer's note and keep the list in step. */
  const saveNote = async (/** @type {string} */ phone, /** @type {string} */ text, /** @type {string | null} */ opened) => {
    const saved = await saveCustomerNote(phone, text, opened);
    // guard-ok: the phone of the row itself
    setCustomers((rows) => (rows ?? []).map((c) => (c.phone === phone ? { ...c, note: saved.note } : c)));
    return saved.note;
  };
  const date = (/** @type {string} */ iso) => formatDate(iso, locale);
  const lapsed = lapsedCustomers(customers);
  // With nobody to show there is no choice, and the whole list stays.
  const listed = view === "lapsed" && lapsed.length > 0 ? lapsed : customers;
  const shown = all ? listed : listed.slice(0, FIRST_ROWS);
  const choose = (/** @type {string} */ next) => {
    setView(next);
    setAll(false);
  };
  const download = () =>
    downloadCsv(
      customersCsv(customers, [t("csv.name"), t("csv.phone"), t("csv.orders"), t("csv.last"), t("csv.total")], date),
      // eslint-disable-next-line no-restricted-syntax -- MEH-3861: the file name, built in the download handler
      `customers-${israelToday()}.csv`,
    );

  return (
    <Card as="section"
      className="space-y-3"
      aria-labelledby="orders-customers-title"
      data-testid="orders-customers"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading level={2} size={4} id="orders-customers-title">{t("title")}</Heading>
        {customers.length > 0 && (
          <Button
            variant="outlined"
            size="sm"
            onClick={download}
            leadingIcon={<DownloadSimple size={18} aria-hidden="true" />}
            data-testid="orders-customers-csv"
          >
            {t("download")}
          </Button>
        )}
      </div>
      {customers.length === 0 ? (
        <p className="text-sm text-fg-muted" data-testid="orders-customers-empty">{t("empty")}</p>
      ) : (
        <>
          {lapsed.length > 0 && (
            <PillChoice hideLabel label={t("view")} value={view} onChange={choose} testId="orders-customers-view"
              options={[{ value: "everyone", label: t("everyone") }, { value: "lapsed", label: t("lapsed", { count: lapsed.length }) }]} />
          )}
          {view === "lapsed" && <p className="text-sm text-fg-muted" data-testid="orders-customers-lapsed-help">{t("lapsed_help", { days: LAPSED_DAYS })}</p>}
          <ul id="orders-customers-list" className="divide-y divide-border">
            {shown.map((c) => (
              <li key={c.phone} className="py-2 text-sm text-text space-y-1" data-testid="orders-customers-row">
                <div className="flex flex-wrap items-center gap-2">
                  <span>{t("row", { name: isolate(c.name), count: c.order_count, date: date(c.last_order_at) })}</span>
                  {c.total_agorot > 0 && (
                    <span className="text-fg-muted" data-testid="orders-customers-total">{t("total", { total: shekelsText(c.total_agorot) })}</span>
                  )}
                  {c.no_show_count > 0 && (
                    <span className="rounded-full bg-warning-50 text-warning-700 text-compact font-semibold px-2 py-0.5" data-testid="orders-customers-no-shows">{t("no_show_count", { count: c.no_show_count })}</span>
                  )}
                  {c.order_count >= REPEAT_FROM && (
                    <span className="rounded-full bg-primary/10 text-primary-dark text-compact font-semibold px-2 py-0.5" data-testid="orders-customers-repeat">
                      {t("repeat")}
                    </span>
                  )}
                </div>
                <OwnerNoteField kind="customer" note={c.note ?? null} onSave={(text, opened) => saveNote(c.phone, text, opened)} />
              </li>
            ))}
          </ul>
          {listed.length > FIRST_ROWS && (
            <ShowMore
              size="inline"
              expanded={all}
              onClick={() => setAll(!all)}
              label={all ? t("show_less") : t("show_more", { count: listed.length - FIRST_ROWS })}
              aria-controls="orders-customers-list"
              data-testid="orders-customers-more"
            />
          )}
        </>
      )}
      <p className="text-xs text-fg-muted">{t("note")}</p>
    </Card>
  );
}
