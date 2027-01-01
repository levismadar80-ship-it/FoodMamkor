// @ts-check
"use client";

/**
 * Module:   BillingStatements
 * Purpose:  The business's monthly billing summaries: what was counted, what
 *           it comes to, and reporting a booking that did not take place
 *           (business terms §4 «dispute»). MEH-3180 stage 4.
 * Touches:  GET /producers/me/billing/statements and /{id};
 *           POST …/{id}/reports.
 * Does NOT: show before the first summary was sent, take payment, or say who
 *           booked: a booking is its item, date and amount.
 * Related:  backend/app/services/billing_report.py; the email that links here
 *           (services/billing_month.py `build_summary_email`);
 *           app/[locale]/producer/dashboard/billing/page.js.
 * History:  MEH-3180 (creation, 2026-12-24).
 *
 * States: no summary → nothing on the page · error with a retry · one · many;
 * each closed / open, and open while loading / failed / 0 / 1 / many bookings.
 */

import { useId, useRef, useState } from "react";
import { CaretDown } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";

import { useKeptDraft } from "@/lib/use-kept-draft";
import api from "@/lib/api";
import {
  MyBillingStatementProducersMeBillingStatementsStatementIdGetResponse as DetailOut,
  MyBillingStatementsProducersMeBillingStatementsGetResponse as ListOut,
} from "@/lib/generated/api.zod";
import { detailToMessage } from "@/lib/errors";
import { formatDate, monthName } from "@/lib/format-date";
import { formatAgorot } from "@/lib/money";
import SHARED from "@/lib/server-form-constants.json";
import { useKeyedRead, useOnRead } from "@/lib/use-keyed-read";
import { SkeletonRows } from "@/components/Skeleton";
import ActionRow from "@/components/ui/ActionRow";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import SectionHeading from "@/components/ui/SectionHeading";
import Textarea from "@/components/ui/Textarea";

/** @typedef {import("zod").infer<typeof DetailOut>} Detail */
/** @typedef {import("zod").infer<typeof ListOut>[number]} Summary */
/** @typedef {Detail["rows"][number]} Row */

/** A booking's item, or its kind when the item is gone. @param {{ row: { kind: string, name?: string | null } }} props */
export function BookingName({ row }) {
  const t = useTranslations();
  return row.name || t(`billing_kind.${row.kind}`);
}

/** @param {{ name: string, children: import("react").ReactNode, strong?: boolean }} props */
function Amount({ name, children, strong = false }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${strong ? "border-t border-border-subtle pt-2 font-semibold" : ""}`}>
      <dt>{name}</dt>
      <dd className="numeric shrink-0">{children}</dd>
    </div>
  );
}

/** @param {{ summary: Summary }} props */
function Amounts({ summary }) {
  const t = useTranslations("dashboard.producer.billing.statements");
  return (
    <dl className="mt-3 space-y-2 text-sm text-text">
      <Amount name={t("counted", { count: summary.bookings })}>{formatAgorot(summary.value_agorot)}</Amount>
      {summary.commission_agorot > 0 && <Amount name={t("commission")}>{formatAgorot(summary.commission_agorot)}</Amount>}
      {summary.subscription_fee_agorot > 0 && <Amount name={t("fee")}>{formatAgorot(summary.subscription_fee_agorot)}</Amount>}
      {summary.adjustment_agorot < 0 && <Amount name={t("lowered")}>{formatAgorot(-summary.adjustment_agorot)}</Amount>}
      <Amount name={t("total")} strong>{formatAgorot(summary.total_agorot)}</Amount>
    </dl>
  );
}

/**
 * `onClose(true)`: the server refused, so the list behind may be out of date.
 * @param {{ row: Row, summaryId: string, onClose: (stale: boolean) => void, onSent: (detail: Detail) => void,
 *   fallbackFocus: () => HTMLElement | null }} props
 */
function ReportDialog({ row, summaryId, onClose, onSent, fallbackFocus }) {
  const t = useTranslations("dashboard.producer.billing.statements");
  const tReport = useTranslations("report");
  const locale = useLocale();
  const titleId = useId();
  const [reason, setReason, forgetReason] = useKeptDraft(`billing-report:${row.id}`, "");
  const [sending, setSending] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));

  const send = async (/** @type {import("react").FormEvent} */ event) => {
    event.preventDefault();
    if (!reason.trim()) {
      setMissing(true);
      /** @type {HTMLFormElement} */ (event.currentTarget).querySelector("textarea")?.focus();
      return;
    }
    setSending(true);
    setError(null);
    try {
      const answer = await api.post(`/producers/me/billing/statements/${summaryId}/reports`, { event_id: row.id, reason });
      forgetReason();
      onSent(DetailOut.parse(answer.data)); // rule 19
    } catch (/** @type {any} */ err) {
      setError(detailToMessage(err?.response?.data?.detail) ?? t("report_error"));
      setSending(false);
    }
  };

  const close = () => onClose(error !== null);
  return (
    <Dialog mobileSheet open onClose={close} dismissible={!sending} closeOnBackdrop={false} fallbackFocus={fallbackFocus} labelledBy={titleId} size="sm" testId="billing-report-dialog">
      <form onSubmit={send} noValidate>
        <Heading level={3} size={4} id={titleId}>{t("report_title")}</Heading>
        <p className="mt-2 break-words text-sm font-medium text-text">
          <BookingName row={row} />, {formatDate(row.counted_at, locale, "dateTime")}, {formatAgorot(row.value_agorot)}
        </p>
        <p className="mt-2 text-sm text-text">{t("report_body")}</p>
        <div className="mt-4">
          <Textarea
            className="resize-none"
            label={t("reason")}
            helperText={t("reason_hint")}
            error={missing ? t("reason_missing") : undefined}
            value={reason}
            maxLength={SHARED.field_max.BillingReportIn.reason}
            onChange={(/** @type {import("react").ChangeEvent<HTMLTextAreaElement>} */ e) => {
              setReason(e.target.value);
              setMissing(false);
            }}
          />
        </div>
        {error && <InlineMessage className="mt-3">{error}</InlineMessage>}
        <ActionRow className="mt-5">
          <Button type="submit" loading={sending}>{t("report_send")}</Button>
          <Button variant="outlined" onClick={() => { forgetReason(); close(); }} disabled={sending}>{tReport("cancel")}</Button>
        </ActionRow>
      </form>
    </Dialog>
  );
}

/** @param {{ row: Row, canReport: boolean, onReport: (row: Row) => void }} props */
function BookingRow({ row, canReport, onReport }) {
  const t = useTranslations("dashboard.producer.billing.statements");
  const locale = useLocale();
  const { report } = row;
  return (
    <li className="py-3 text-sm" data-testid="billing-booking">
      <div className="flex items-baseline justify-between gap-4 text-text">
        <span className="min-w-0 break-words font-medium"><BookingName row={row} /></span>
        <span className="numeric shrink-0">{formatAgorot(row.value_agorot)}</span>
      </div>
      {/* The report shares the row of the facts: a rare action, not a button per booking. */}
      <div className="mt-0.5 flex items-center justify-between gap-4 text-fg-muted">
        <div className="min-w-0">
          <p>{t("counted_on", { date: formatDate(row.counted_at, locale, "dateTime") })}</p>
          {row.commission_agorot > 0 && !row.cancelled && (
            <p>{t("row_commission", { amount: formatAgorot(row.commission_agorot) })}</p>
          )}
        </div>
        {canReport && !report && !row.cancelled && (
          <Button variant="text" size="sm" className="-me-3 shrink-0" onClick={() => onReport(row)} data-testid="billing-report-open">
            {t("report_open")}
          </Button>
        )}
      </div>
      {report && <p className="mt-1 text-text" data-testid="billing-report-status">{t(`report.${report.status}`)}</p>}
      {report?.answer && <p className="mt-1 break-words text-text">{t("answer", { answer: report.answer })}</p>}
      {row.cancelled && !report && <p className="mt-1 text-text">{t("cancelled")}</p>}
    </li>
  );
}

/** @param {{ summary: Summary, onChange: (summary: Summary) => void, onRead?: () => void }} props */
function Bookings({ summary, onChange, onRead }) {
  const t = useTranslations("dashboard.producer.billing.statements");
  const tDash = useTranslations("dashboard.producer");
  const [attempt, setAttempt] = useState(0);
  const [reporting, setReporting] = useState(/** @type {Row | null} */ (null));
  const list = useRef(/** @type {HTMLUListElement | null} */ (null));
  const read = useKeyedRead(`${summary.id}|${attempt}`, () =>
    api.get(`/producers/me/billing/statements/${summary.id}`).then((r) => DetailOut.parse(r.data)),
  );
  useOnRead(read.loading, onRead);
  if (read.error) return <ListLoadError message={t("load_error")} onRetry={() => setAttempt((n) => n + 1)} testId="billing-bookings-error" />;
  if (!read.data) return <SkeletonRows lines={2} label={tDash("loading_data")} testId="billing-bookings-loading" />;
  const { rows, ...fresh } = read.data;
  if (rows.length === 0) return <p className="text-sm text-text">{t("no_bookings")}</p>;
  return (
    <>
      <ul ref={list} tabIndex={-1} className="divide-y divide-border-subtle focus:outline-none" data-testid="billing-bookings">
        {rows.map((row) => (
          <BookingRow key={row.id} row={row} canReport={fresh.can_report} onReport={setReporting} />
        ))}
      </ul>
      {reporting && (
        <ReportDialog
          row={reporting}
          summaryId={summary.id}
          fallbackFocus={() => list.current}
          onClose={(stale) => {
            setReporting(null);
            if (stale) setAttempt((n) => n + 1);
          }}
          onSent={(detail) => {
            read.setData(detail);
            onChange(detail);
            setReporting(null);
          }}
        />
      )}
    </>
  );
}

/** @param {Summary} summary the newest one, while a booking in it can still be reported */
const opensItself = (summary) => summary.can_report && summary.bookings > 0;

/** @param {{ summary: Summary, startOpen: boolean, onChange: (summary: Summary) => void, onRead?: () => void }} props */
function SummaryCard({ summary, startOpen, onChange, onRead }) {
  const t = useTranslations("dashboard.producer.billing.statements");
  const locale = useLocale();
  const listId = useId();
  const [open, setOpen] = useState(startOpen);
  const month = monthName(summary.month, locale);
  return (
    <Card as="li" data-testid="billing-summary">
      <Heading level={3} size={4}>{month}</Heading>
      <p className="mt-1 text-sm text-text">{t(`status.${summary.status}`)}</p>
      {summary.can_report && (
        <p className="mt-1 text-sm text-text" data-testid="billing-report-until">
          {t("report_until", { until: formatDate(summary.report_until, locale) })}
        </p>
      )}
      <Amounts summary={summary} />
      {summary.bookings > 0 && summary.value_agorot < summary.threshold_agorot && (
        <p className="mt-2 text-sm text-fg-muted">{t("under", { amount: formatAgorot(summary.threshold_agorot) })}</p>
      )}
      {summary.bookings > 0 && (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="-ms-3 mt-2"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((now) => !now)}
            trailingIcon={<CaretDown size={16} aria-hidden="true" className={`text-primary transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />}
            data-testid="billing-bookings-toggle"
          >
            {t(open ? "hide" : "show")}
            <span className="sr-only">{` ${month}`}</span>
          </Button>
          <div id={listId}>{open && <Bookings summary={summary} onChange={onChange} onRead={onRead} />}</div>
        </>
      )}
    </Card>
  );
}

/** @param {{ onRead?: () => void }} props onRead: what opens with the page, or its failure, has arrived */
export default function BillingStatements({ onRead }) {
  const t = useTranslations("dashboard.producer.billing.statements");
  const tDash = useTranslations("dashboard.producer");
  const titleId = useId();
  const [attempt, setAttempt] = useState(0);
  const read = useKeyedRead(`${attempt}`, () => api.get("/producers/me/billing/statements").then((r) => ListOut.parse(r.data)));
  // A summary that opens by itself has a list of its own to wait for.
  const opens = Boolean(read.data?.[0] && opensItself(read.data[0]));
  useOnRead(read.loading || opens, onRead);
  if (read.error) return <ListLoadError message={t("load_error")} onRetry={() => setAttempt((n) => n + 1)} testId="billing-summaries-error" className="mt-8" />;
  if (!read.data) return <div className="mt-8"><SkeletonRows lines={2} label={tDash("loading_data")} testId="billing-statements-loading" /></div>;
  if (read.data.length === 0) return null;
  const change = (/** @type {Summary} */ next) =>
    read.setData((now) => (now ?? []).map((s) => (s.id === next.id ? next : s)));
  return (
    <section className="mt-8" aria-labelledby={titleId} data-testid="billing-summaries">
      <SectionHeading id={titleId} size="tool" className="mb-3">{t("title")}</SectionHeading>
      {read.data.some((summary) => summary.total_agorot > 0) && (
        <p className="mb-3 text-sm text-text" data-testid="billing-not-a-receipt">{t("not_a_receipt")}</p>
      )}
      <ul className="space-y-3">
        {read.data.map((summary, index) => (
          <SummaryCard key={summary.id} summary={summary} startOpen={index === 0 && opensItself(summary)} onChange={change} onRead={index === 0 ? onRead : undefined} />
        ))}
      </ul>
    </section>
  );
}
