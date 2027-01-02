// @ts-check
"use client";

/**
 * Module:   BillingStatementsAdmin
 * Purpose:  The billing work of the month on /admin/billing: reports that a
 *           booking did not take place or was refunded, each answered in writing, and every
 *           business's summary, which can be lowered with a written reason
 *           (business terms §4 «dispute»). MEH-3180 stage 4.
 * Touches:  GET /admin/billing/statements; POST /admin/billing/reports/{id}/
 *           answer (emails the owner) and /admin/billing/statements/{id}/lower.
 * Does NOT: raise a charge, take payment, or mount while
 *           pricing.BILLING_NOTICES_OPEN is False (the page decides).
 * Related:  backend/app/services/billing_report.py;
 *           components/producer/BillingStatements.jsx (the owner's side).
 * History:  MEH-3180 (creation, 2026-12-24).
 *
 * States: loading · error with a retry · 0 / 1 / many reports × 0 / 1 / many
 * summaries.
 */

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import api from "@/lib/api";
import { AdminBillingStatementsAdminBillingStatementsGetResponse as PageOut } from "@/lib/generated/api.zod";
import { detailToMessage } from "@/lib/errors";
import { formatDate, monthName } from "@/lib/format-date";
import { AGOROT_PER_SHEKEL, formatAgorot, shekelsToAgorot } from "@/lib/money";
import { showToast } from "@/lib/toast";
import SHARED from "@/lib/server-form-constants.json";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { SkeletonRows } from "@/components/Skeleton";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import { BookingName } from "@/components/producer/BillingStatements";
import ActionRow from "@/components/ui/ActionRow";
import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import ListLoadError from "@/components/ui/ListLoadError";
import SectionHeading from "@/components/ui/SectionHeading";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import { MARKET } from "@/lib/site-region";
import { uiNames } from "@/components/ui/UiNames";

/** @typedef {import("zod").infer<typeof PageOut>} Page */
/** @typedef {Page["reports"][number]} Report */
/** @typedef {Page["statements"][number]} Statement */

const TITLE_ID = "admin-billing-reports-title";
// An answered report leaves the list with its button, so focus goes to the top.
const sectionTitle = () => document.getElementById(TITLE_ID);


/**
 * A dialog that writes one thing and closes. `submit` rejects → its message.
 * @param {{ title: string, body: string, textLabel: string, confirm: string, testId: string, maxLength: number,
 *   field?: import("react").ReactNode, done: string, problem?: string | null, submit: (text: string) => Promise<unknown>,
 *   onClose: () => void, onDone: () => void }} props `problem`: why the caller's own field cannot be sent.
 */
function WriteDialog({ title, body, textLabel, confirm, testId, maxLength, field, done, problem, submit, onClose, onDone }) {
  const t = useTranslations("admin.billing.statements");
  const tCommon = useTranslations("admin.common");
  const titleId = useId();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const send = async (/** @type {import("react").FormEvent} */ event) => {
    event.preventDefault();
    if (problem || !text.trim()) {
      setError(problem || t("text_missing"));
      return;
    }
    setSending(true);
    setError(null);
    try {
      await submit(text);
      showToast.success(done);
      onDone();
    } catch (/** @type {any} */ err) {
      setError(detailToMessage(err?.response?.data?.detail) ?? t("save_error"));
      setSending(false);
    }
  };
  return (
    <Dialog mobileSheet open onClose={onClose} dismissible={!sending} closeOnBackdrop={false} fallbackFocus={sectionTitle} labelledBy={titleId} size="sm" testId={testId}>
      <form onSubmit={send} noValidate>
        <Heading level={3} size={4} id={titleId}>{title}</Heading>
        <p className="mt-2 text-sm text-text">{uiNames(body)}</p>
        {field && <div className="mt-4">{field}</div>}
        {/* The gap sits on a box round the field: a margin in its className
            lands on the control and parts it from its own label. */}
        <div className="mt-4">
          <Textarea
            className="resize-none"
            label={textLabel}
            value={text}
            maxLength={maxLength}
            onChange={(/** @type {import("react").ChangeEvent<HTMLTextAreaElement>} */ e) => setText(e.target.value)}
          />
        </div>
        {error && <InlineMessage className="mt-3">{error}</InlineMessage>}
        <ActionRow className="mt-5">
          <Button type="submit" loading={sending}>{confirm}</Button>
          <Button variant="outlined" onClick={onClose} disabled={sending}>{tCommon("cancel")}</Button>
        </ActionRow>
      </form>
    </Dialog>
  );
}

/** @param {{ report: Report, onDone: () => void }} props */
function ReportCard({ report, onDone }) {
  const t = useTranslations("admin.billing.statements");
  const locale = useLocale();
  const [accept, setAccept] = useState(/** @type {boolean | null} */ (null));
  const refunded = report.refunded_agorot;
  const yes = refunded ? "accept_refund" : "accept";
  const key = accept ? yes : "reject";
  return (
    <Card as="li" data-testid="admin-billing-report">
      <Heading level={3} size={4} className="break-words">{report.business}</Heading>
      <p className="mt-1 text-sm text-text">
        <BookingName row={report} />, {formatAgorot(report.value_agorot)}
      </p>
      <p className="mt-1 text-sm text-fg-muted">
        {t("report_dates", {
          counted: formatDate(report.counted_at, locale, "dateTime"),
          reported: formatDate(report.reported_on, locale),
          month: monthName(report.month, locale),
        })}
      </p>
      {refunded && <p className="mt-2 text-sm text-text">{t("refunded", { amount: formatAgorot(refunded) })}</p>}
      <p className="mt-2 break-words text-sm text-text">{t("report_reason", { reason: report.reason })}</p>
      <ActionRow className="mt-3">
        <Button variant="outlined" size="sm" onClick={() => setAccept(true)}>{t("accept.button")}</Button>
        <Button variant="outlined" size="sm" onClick={() => setAccept(false)}>{t("reject.button")}</Button>
      </ActionRow>
      {accept !== null && (
        <WriteDialog
          title={t(`${key}.title`)}
          body={t(`${key}.body`)}
          textLabel={t("answer_label")}
          confirm={t("answer_send")}
          done={t("answer_sent")}
          testId="admin-billing-answer"
          maxLength={SHARED.field_max.AdminBillingAnswerIn.answer}
          submit={(answer) => api.post(`/admin/billing/reports/${report.id}/answer`, { accept, answer })}
          onClose={() => setAccept(null)}
          onDone={onDone}
        />
      )}
    </Card>
  );
}

/** @param {{ statement: Statement, onDone: () => void }} props */
function StatementCard({ statement, onDone }) {
  const t = useTranslations("admin.billing.statements");
  const locale = useLocale();
  const [lowering, setLowering] = useState(false);
  const [amount, setAmount] = useState("");
  const total = statement.total_agorot;
  const agorot = shekelsToAgorot(Number(amount));
  const status = statement.status === "sent" && statement.open_reports > 0 ? "sent_open" : statement.status;
  const lower = (/** @type {string} */ reason) =>
    api.post(`/admin/billing/statements/${statement.id}/lower`, {
      amount_agorot: agorot,
      reason,
      seen_total_agorot: total,
    });
  return (
    <Card as="li" data-testid="admin-billing-statement">
      <div className="flex items-baseline justify-between gap-4">
        <Heading level={3} size={4} className="min-w-0 break-words">{statement.business}</Heading>
        <span className="numeric shrink-0 font-semibold text-text">{formatAgorot(total)}</span>
      </div>
      <p className="mt-1 text-sm text-fg-muted">
        {t(`status.${status}`, { until: formatDate(statement.report_until, locale) })}
      </p>
      {statement.adjustment_agorot < 0 && (
        <p className="mt-1 text-sm text-text">{t("lowered", { amount: formatAgorot(-statement.adjustment_agorot) })}</p>
      )}
      {["sent", "due"].includes(statement.status) && total > 0 && (
        <Button variant="outlined" size="sm" className="mt-3" onClick={() => setLowering(true)}>{t("lower.button")}</Button>
      )}
      {lowering && (
        <WriteDialog
          title={t("lower.title", { name: statement.business })}
          body={t("lower.body", { total: formatAgorot(total) })}
          textLabel={t("lower.reason")}
          confirm={t("lower.confirm")}
          done={t("lower.done")}
          testId="admin-billing-lower"
          maxLength={SHARED.field_max.AdminBillingLowerIn.reason}
          field={
            <Input
              type="number"
              inputMode="decimal"
              min={1 / AGOROT_PER_SHEKEL}
              step={1 / AGOROT_PER_SHEKEL}
              label={t("lower.amount")}
              startAdornment={MARKET.currencySymbol}
              value={amount}
              onChange={(/** @type {import("react").ChangeEvent<HTMLInputElement>} */ e) => setAmount(e.target.value)}
            />
          }
          problem={agorot > 0 && agorot <= total ? null : t("amount_wrong")}
          submit={lower}
          onClose={() => setLowering(false)}
          onDone={onDone}
        />
      )}
    </Card>
  );
}

/** @param {{ reports: Report[], onDone: () => void }} props */
function Reports({ reports, onDone }) {
  const t = useTranslations("admin.billing.statements");
  if (reports.length === 0) return <p className="text-sm text-text">{t("reports_empty")}</p>;
  return (
    <ul className="space-y-3">
      {reports.map((report) => <ReportCard key={report.id} report={report} onDone={onDone} />)}
    </ul>
  );
}

/** @param {{ statements: Statement[], onDone: () => void }} props */
function Statements({ statements, onDone }) {
  const t = useTranslations("admin.billing.statements");
  if (statements.length === 0) return <p className="text-sm text-text">{t("empty")}</p>;
  return (
    <AdminPagedList rows={statements}>
      {(shown) => (
        <ul className="space-y-3">
          {shown.map((/** @type {Statement} */ row) => (
            <StatementCard key={`${row.id}|${row.total_agorot}`} statement={row} onDone={onDone} />
          ))}
        </ul>
      )}
    </AdminPagedList>
  );
}

/** @param {{ months: string[] }} props The months to pick from, newest first. */
export default function BillingStatementsAdmin({ months }) {
  const t = useTranslations("admin.billing.statements");
  const tCommon = useTranslations("admin.common");
  const locale = useLocale();
  const [month, setMonth] = useState(months[0]);
  const [round, setRound] = useState(0);
  const { data, error } = useKeyedRead(`${month}|${round}`, () =>
    api.get("/admin/billing/statements", { params: { month } }).then((r) => PageOut.parse(r.data)),
  );
  const again = () => setRound((n) => n + 1);
  // One message: under the reports before any answer, else where the month was.
  const failed = error ? <ListLoadError message={t("load_error")} onRetry={again} testId="admin-billing-statements-error" /> : null;
  // The headings and the month picker stay while a month loads, so the picker
  // keeps its focus. `useKeyedRead` keeps the last answer meanwhile: reports are
  // of every month, but another month's summaries must not stand under this one.
  return (
    <section className="mb-8" aria-labelledby={TITLE_ID} data-testid="admin-billing-statements">
      <SectionHeading id={TITLE_ID} tabIndex={-1} size="tool" className="mb-3">{t("reports_title")}</SectionHeading>
      {/* A failed read keeps the old reports; the new key closes the dialog that
          was waiting for a list without the report it answered. */}
      {data && <Reports key={error ? "stale" : "fresh"} reports={data.reports} onDone={again} />}
      {!data && !error && <SkeletonRows count={1} rowClassName="" />}
      {!data && failed}
      <SectionHeading size="tool" className="mb-3 mt-8">{t("title")}</SectionHeading>
      <div className="mb-3">
        <Select
          label={t("month")}
          value={month}
          onChange={(/** @type {import("react").ChangeEvent<HTMLSelectElement>} */ e) => setMonth(e.target.value)}
        >
          {months.map((label) => <option key={label} value={label}>{monthName(label, locale)}</option>)}
        </Select>
      </div>
      {data && failed}
      {!error && data?.month === month && <Statements statements={data.statements} onDone={again} />}
      {!error && data?.month !== month && (
        <SkeletonRows count={1} rowClassName="" label={tCommon("loading")} testId="admin-billing-statements-loading" />
      )}
    </section>
  );
}
