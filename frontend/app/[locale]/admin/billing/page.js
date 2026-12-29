// @ts-check
"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Receipt } from "@phosphor-icons/react";
import api from "@/lib/api";
import { AdminBillingOverviewAdminBillingOverviewGetResponse as OverviewOut } from "@/lib/generated/api.zod";
import { monthName } from "@/lib/format-date";
import { SkeletonTiles } from "@/components/Skeleton";
import BackLink from "@/components/ui/BackLink";
import Heading from "@/components/ui/Heading";
import BillingYearCard from "@/components/admin/BillingYearCard";
import BillingCsvButton from "@/components/admin/BillingCsvButton";
import BillingNoticeAction from "@/components/admin/BillingNoticeAction";
import BillingSignals from "@/components/admin/BillingSignals";
import BillingStatementsAdmin from "@/components/admin/BillingStatementsAdmin";
import { formatAgorot } from "@/lib/money";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import { AdminPagedList } from "@/components/admin/AdminPaged";

/**
 * Module:   admin/billing/page
 * Purpose:  MEH-3182 — the admin's read-only view of the billing ledger: how
 *           many businesses passed the results threshold this month, how many
 *           did so two months in a row (the signal to start billing), what
 *           the month WOULD bring in, and the list of businesses behind it.
 * Touches:  GET /admin/billing/overview (read only).
 * Does NOT: charge, change a business's state or hold a price. Every number
 *           comes from the server; the price list is ADR-042 / lib/pricing.js.
 *           Actions: a CSV of a month (MEH-3189, read only) and, once
 *           notices are opened (MEH-3180), the written notice to one business
 *           (components/admin/BillingNoticeAction.jsx), answering reports and
 *           lowering a summary (components/admin/BillingStatementsAdmin.jsx);
 *           what is worth a look is components/admin/BillingSignals.jsx.
 * Related:  backend/app/services/billing_summary.py · admin/AdminLayoutClient.jsx
 *           (the «חיוב» nav entry).
 * History:  MEH-3182 (creation, 2026-11-14); the six-month history (shadow
 *           billing) the same day; MEH-3189 the year-vs-ceiling card.
 *
 * Wording (Sapir, 14/11): every number is a full sentence a new admin can
 * read cold. No «סף», no bare tiles; the amount is always spelled out.
 *
 * States (5-state rule): loading · error · 0 businesses · 1 · many. A row is
 * a card, not a table, so the list reads the same on a phone.
 */

/** An amount inside a sentence, kept left-to-right. @param {number} agorot */
const amountOf = (agorot) =>
  function Amount() {
    return <span>{formatAgorot(agorot)}</span>;
  };

const CARD = "rounded-lg border border-border bg-surface p-4";

/**
 * The one answer of the screen, as a headline with no box: is charging on, and
 * if not, is it time. The boxes below hold the numbers.
 * @param {{ data: any, charging: boolean }} props
 */
function ReadyCard({ data, charging }) {
  const t = useTranslations("admin.billing");
  const count = data.businesses_over_two_months;
  const goal = data.start_billing_businesses;
  const least = data.start_billing_min_commission_agorot;
  return (
    <section
      className="mb-8"
      aria-labelledby="admin-billing-ready-title"
      data-testid="admin-billing-ready"
    >
      <h2 id="admin-billing-ready-title" className="text-sm text-fg-muted">
        {t("ready_title")}
      </h2>
      <p
        className="mt-1 text-3xl font-bold text-text"
        data-testid="admin-billing-ready-answer"
      >
        {data.start_ready ? t("ready_yes") : t("ready_no")}
      </p>
      <p
        className="mt-2 text-sm text-text"
        data-testid="admin-billing-threshold"
      >
        {t.rich("ready_rule", {
          goal,
          months: data.start_billing_months,
          amount: amountOf(data.threshold_agorot),
        })}
      </p>
      <div
        className="mt-3 h-2 max-w-md overflow-hidden rounded-full bg-border"
        aria-hidden="true"
      >
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: `${Math.min(100, (count / goal) * 100)}%` }}
        />
      </div>
      <p
        className="mt-2 text-sm font-medium text-text"
        data-testid="admin-billing-two-months"
      >
        {t("ready_progress", { count, goal })}
      </p>
      <p className="mt-2 text-sm text-text" data-testid="admin-billing-expected">
        {t.rich("ready_expected", { amount: amountOf(data.expected_commission_agorot) })}
        {least !== null && <> {t.rich("ready_least", { amount: amountOf(least) })}</>}
      </p>
      <p className="mt-4 text-sm text-fg-muted" role="status" data-testid="admin-billing-switch">
        <span className="font-semibold text-text">{charging ? t("switch_on_title") : t("switch_off_title")}</span>{" "}
        {charging ? t("switch_on_body") : t("switch_off_body")}
      </p>
    </section>
  );
}

/** @param {{ data: any }} props */
function MonthCard({ data }) {
  const t = useTranslations("admin.billing");
  const locale = useLocale();
  return (
    <section
      className={`${CARD} mb-8`}
      aria-labelledby="admin-billing-month-title"
    >
      <Heading level={2} size={4} id="admin-billing-month-title">
        {t("month_title", { month: monthName(data.month, locale) })}
      </Heading>
      <dl className="mt-3 space-y-3 text-sm">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-fg-muted">
            {t.rich("month_over_label", {
              amount: amountOf(data.threshold_agorot),
            })}
          </dt>
          <dd
            className="numeric shrink-0 text-lg font-bold text-text"
            data-testid="admin-billing-over"
          >
            {data.businesses_over_threshold}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-fg-muted">{t("month_would_label")}</dt>
          <dd
            className="numeric shrink-0 text-lg font-bold text-text"
            data-testid="admin-billing-would-pay"
          >
            {formatAgorot(data.would_pay_total_agorot)}
          </dd>
        </div>
      </dl>
      {/* MEH-3189: the month as a file for the bookkeeper. */}
      <div className="mt-4">
        <BillingCsvButton month={data.month} />
      </div>
    </section>
  );
}

/** @param {{ row: any, threshold: number, noticesOpen: boolean, noticeDays: number, onNoticeSent: (producerId: string, endsOn: string) => void }} props */
function BusinessRow({ row, threshold, noticesOpen, noticeDays, onNoticeSent }) {
  const t = useTranslations("admin.billing");
  return (
    <li className={CARD} data-testid="admin-billing-row">
      <Heading level={3} size={4} className="break-words">{row.name}</Heading>
      <p className="mt-1 text-sm text-fg-muted">
        {t.rich("row_bookings", {
          count: row.bookings,
          amount: amountOf(row.value_agorot),
        })}
      </p>
      <p className="mt-1 text-sm text-text">
        {row.over_threshold
          ? t.rich("row_over", {
              months: row.months_over_in_a_row,
              amount: amountOf(threshold),
            })
          : t.rich("row_under", { amount: amountOf(threshold) })}
      </p>
      {row.over_threshold ? (
        <p className="mt-1 text-sm font-medium text-text">
          {t.rich("row_would_pay", { amount: amountOf(row.would_pay_agorot) })}
        </p>
      ) : null}
      {/* MEH-3180: the written notice before a business is charged. */}
      <BillingNoticeAction
        producerId={row.producer_id}
        name={row.name}
        state={row.billing_state}
        endsOn={row.notice_ends_on}
        open={noticesOpen}
        days={noticeDays}
        onSent={(endsOn) => onNoticeSent(row.producer_id, endsOn)}
      />
    </li>
  );
}

/** @param {{ past: any, threshold: number }} props */
function HistoryMonth({ past, threshold }) {
  const t = useTranslations("admin.billing");
  const locale = useLocale();
  /** @type {import("react").ReactNode} */
  let line = t("history_none");
  if (past.businesses > 0) {
    line =
      past.businesses_over_threshold === 0
        ? t.rich("history_nobody", { amount: amountOf(threshold) })
        : t.rich("history_line", {
            over: past.businesses_over_threshold,
            amount: amountOf(past.would_pay_total_agorot),
          });
  }
  return (
    <li className="px-4 py-3 text-sm" data-testid="admin-billing-history-month">
      <p className="font-medium text-text">{monthName(past.month, locale)}</p>
      <p className="mt-0.5 text-fg-muted">{line}</p>
      {past.businesses > 0 ? (
        <div className="mt-2">
          <BillingCsvButton month={past.month} />
        </div>
      ) : null}
    </li>
  );
}

export default function AdminBillingPage() {
  const t = useTranslations("admin");
  const [data, setData] = useState(/** @type {any} */ (null));
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    api
      .get("/admin/billing/overview")
      .then((r) => {
        // Rule 19: an answer missing a field (an older server) is an error,
        // never a half-filled screen.
        const parsed = OverviewOut.safeParse(r.data);
        if (parsed.success) setData(parsed.data);
        else setLoadError(true);
      })
      .catch(() => setLoadError(true));
  }, [attempt]);

  const retry = () => {
    setLoadError(false);
    setAttempt((n) => n + 1);
  };

  // Kept in the list, not in the row: AdminPagedList unmounts a row on a page turn.
  const noticeSent = (/** @type {string} */ producerId, /** @type {string} */ endsOn) =>
    setData((/** @type {any} */ now) => ({
      ...now,
      rows: now.rows.map((/** @type {any} */ row) =>
        row.producer_id === producerId ? { ...row, billing_state: "notice", notice_ends_on: endsOn } : row,
      ),
    }));

  const header = (
    <div className="mb-6">
      <BackLink href="/admin" label={t("common.back_to_dashboard")} />
      <PageTitle kind="tool" className="mt-1">
        {t("billing.title")}
      </PageTitle>
      <p className="mt-1 text-sm text-fg-muted">{t("billing.lead")}</p>
    </div>
  );

  if (loadError) {
    return (
      <div>
        {header}
        <AdminLoadError message={t("billing.load_error")} onRetry={retry} testId="admin-billing-error" />
      </div>
    );
  }
  if (!data) {
    return (
      <div>
        {header}
        <SkeletonTiles
          count={2}
          label={t("common.loading")}
          testId="admin-billing-loading"
        />
      </div>
    );
  }

  // "On" only for the one value that means it; anything else reads as off.
  const charging = data.phase === "billing";
  // The current month is the first history line; the list below it is the past.
  const earlier = data.history.filter(
    (/** @type {any} */ past) => past.month !== data.month,
  );

  return (
    <div data-testid="admin-billing">
      {header}

      <ReadyCard data={data} charging={charging} />

      {/* A summary is of a finished month, so the running one is not offered. */}
      {data.notices_open === true && earlier.length > 0 && (
        <BillingStatementsAdmin months={earlier.map((/** @type {any} */ past) => past.month)} />
      )}
      {/* MEH-3189: income this year against the exempt-dealer ceiling. */}
      <BillingYearCard year={data.year} charging={charging} />
      <MonthCard data={data} />

      <section aria-labelledby="admin-billing-rows-title">
        <Heading level={2} size={4}
          id="admin-billing-rows-title"
          className="mb-3"
        >
          {t("billing.rows_title")}
        </Heading>
        {data.rows.length === 0 ? (
          <div
            className="py-10 text-center text-fg-muted"
            data-testid="admin-billing-empty"
          >
            <Receipt
              size={32}
              className="mx-auto mb-3 text-fg-muted"
              aria-hidden="true"
            />
            <p>{t("billing.empty")}</p>
          </div>
        ) : (
          <AdminPagedList rows={data.rows}>
            {(shown) => (
              <ul className="space-y-3" data-testid="admin-billing-rows">
                {shown.map((/** @type {any} */ row) => (
                  <BusinessRow
                    key={row.producer_id}
                    row={row}
                    threshold={data.threshold_agorot}
                    noticesOpen={data.notices_open === true}
                    noticeDays={data.notice_days}
                    onNoticeSent={noticeSent}
                  />
                ))}
              </ul>
            )}
          </AdminPagedList>
        )}
      </section>

      {data.notices_open === true && <BillingSignals />}

      <section
        className="mt-8"
        aria-labelledby="admin-billing-history-title"
        data-testid="admin-billing-history"
      >
        <Heading level={2} size={4}
          id="admin-billing-history-title"
          className="mb-1"
        >
          {t("billing.history_title")}
        </Heading>
        <p className="mb-3 text-sm text-fg-muted">
          {t("billing.history_lead")}
        </p>
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
          {earlier.map((/** @type {any} */ past) => (
            <HistoryMonth
              key={past.month}
              past={past}
              threshold={data.threshold_agorot}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}
