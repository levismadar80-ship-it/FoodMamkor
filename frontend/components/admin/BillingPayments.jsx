// @ts-check
"use client";

/**
 * Module:   BillingPayments
 * Purpose:  What every charged business owes, on /admin/billing, and writing
 *           down a payment that arrived: amount, day, way, reference (MEH-3180).
 * Touches:  GET /admin/billing/accounts; POST /admin/billing/accounts/{ref}/
 *           payments and /admin/billing/payments/{id}/reverse.
 * Does NOT: take a payment or write to a business. Does NOT mount while
 *           pricing.PAYMENT_REQUESTS_OPEN is False (the page decides).
 * Related:  backend/app/services/billing_payments.py; BillingStatementsAdmin.jsx.
 * History:  MEH-3180 (creation, 2026-12-29).
 *
 * States: loading · error with a retry · 0 / 1 / many businesses × 0 / 1 / many
 * payments × each dialog closed / open.
 */

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import api from "@/lib/api";
import { AdminBillingAccountsAdminBillingAccountsGetResponse as AccountsOut } from "@/lib/generated/api.zod";
import { detailToMessage } from "@/lib/errors";
import { israelToday } from "@/lib/israel-date";
import { formatDate } from "@/lib/format-date";
import { AGOROT_PER_SHEKEL, formatAgorot, shekelsToAgorot } from "@/lib/money";
import { showToast } from "@/lib/toast";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { SkeletonRows } from "@/components/Skeleton";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import DateField from "@/components/ui/DateField";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import ListLoadError from "@/components/ui/ListLoadError";
import SectionHeading from "@/components/ui/SectionHeading";
import Select from "@/components/ui/Select";
import SHARED from "@/lib/server-form-constants.json";
import { MARKET } from "@/lib/site-region";

/** @typedef {import("zod").infer<typeof AccountsOut>[number]} Account */
/** @typedef {Account["payments"][number]} Payment */

const TITLE_ID = "admin-billing-payments-title";
// The words of the business's own payment settings, so one way has one name.
const WAYS = { transfer: "bank_transfer", bit: "bit", card: "credit_card" };
const OTHER = "other";
const REFERENCE_MAX = SHARED.field_max.AdminPaymentIn.reference;
// Every save loads the list again, so focus goes to the section's title.
const paymentsTitle = () => document.getElementById(TITLE_ID);

/**
 * A dialog that sends one thing and closes. A refusal stays in it.
 * @param {{ title: string, confirm: string, done: string, failed: string, testId: string, children: import("react").ReactNode,
 *   problem?: string | null, submit: () => Promise<unknown>, onClose: () => void, onDone: () => void }} props
 */
function SendDialog({ title, confirm, done, failed, testId, children, problem, submit, onClose, onDone }) {
  const tCommon = useTranslations("admin.common");
  const titleId = useId();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const send = async (/** @type {import("react").FormEvent} */ event) => {
    event.preventDefault();
    setError(problem ?? null);
    if (problem) return;
    setSending(true);
    try {
      await submit();
      showToast.success(done);
      onDone();
    } catch (/** @type {any} */ err) {
      setError(detailToMessage(err?.response?.data?.detail) ?? failed);
      setSending(false);
    }
  };
  return (
    <Dialog mobileSheet open onClose={onClose} dismissible={!sending} closeOnBackdrop={false} fallbackFocus={paymentsTitle} labelledBy={titleId} size="sm" testId={testId}>
      <form onSubmit={send} noValidate>
        <Heading level={3} size={4} id={titleId}>{title}</Heading>
        {children}
        {error && <InlineMessage className="mt-3">{error}</InlineMessage>}
        <ActionRow className="mt-5">
          <Button type="submit" loading={sending}>{confirm}</Button>
          <Button variant="outlined" onClick={onClose} disabled={sending}>{tCommon("cancel")}</Button>
        </ActionRow>
      </form>
    </Dialog>
  );
}

function useWayName() {
  const t = useTranslations("admin.billing.payments");
  const tMethod = useTranslations("dashboard.producer.payment_info.methods");
  return (/** @type {string} */ way) =>
    way in WAYS ? tMethod(WAYS[/** @type {keyof typeof WAYS} */ (way)]) : t("way_other");
}

/** @param {{ account: Account, onClose: () => void, onDone: () => void }} props */
function AddPayment({ account, onClose, onDone }) {
  const t = useTranslations("admin.billing.payments");
  const tOrder = useTranslations("dashboard.producer.orders.payments");
  const wayName = useWayName();
  const [today] = useState(israelToday);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [way, setWay] = useState("transfer");
  const [reference, setReference] = useState("");
  const agorot = shekelsToAgorot(Number(amount));
  const filled = agorot > 0 && paidOn && reference.trim();
  return (
    <SendDialog
      title={t("add.title", { name: account.business })}
      confirm={tOrder("save")}
      done={t("add.done")}
      failed={t("add.error")}
      testId="admin-billing-add-payment"
      problem={filled ? null : t("add.missing")}
      submit={() =>
        api.post(`/admin/billing/accounts/${account.producer_ref}/payments`, {
          amount_agorot: agorot,
          paid_on: paidOn,
          way,
          reference,
        })
      }
      onClose={onClose}
      onDone={onDone}
    >
      <div className="mt-4 grid gap-4">
        <Input
          type="number"
          inputMode="decimal"
          min={1 / AGOROT_PER_SHEKEL}
          step={1 / AGOROT_PER_SHEKEL}
          label={t("add.amount")}
          startAdornment={MARKET.currencySymbol}
          value={amount}
          onChange={(/** @type {import("react").ChangeEvent<HTMLInputElement>} */ e) => setAmount(e.target.value)}
        />
        <DateField block label={tOrder("date")} value={paidOn} max={today} onChange={setPaidOn} />
        <Select
          label={t("add.way")}
          value={way}
          onChange={(/** @type {import("react").ChangeEvent<HTMLSelectElement>} */ e) => setWay(e.target.value)}
        >
          {[...Object.keys(WAYS), OTHER].map((id) => <option key={id} value={id}>{wayName(id)}</option>)}
        </Select>
        <Input
          label={t("add.reference")}
          value={reference}
          maxLength={REFERENCE_MAX}
          onChange={(/** @type {import("react").ChangeEvent<HTMLInputElement>} */ e) => setReference(e.target.value)}
        />
      </div>
    </SendDialog>
  );
}

/** @param {{ payment: Payment, business: string, onDone: () => void }} props */
function BusinessPaymentRow({ payment, business, onDone }) {
  const t = useTranslations("admin.billing.payments");
  const locale = useLocale();
  const wayName = useWayName();
  const [asking, setAsking] = useState(false);
  const amount = formatAgorot(payment.amount_agorot);
  return (
    <li className="py-2" data-testid="admin-billing-payment">
      <p className={`break-words text-sm ${payment.reversed ? "text-fg-muted" : "text-text"}`}>
        {t("line", {
          amount,
          way: wayName(payment.way),
          date: formatDate(payment.paid_on, locale),
          reference: payment.reference,
        })}
      </p>
      {payment.reversed ? (
        <p className="text-sm text-fg-muted">{t("undone")}</p>
      ) : (
        <Button variant="outlined" size="sm" className="mt-2" onClick={() => setAsking(true)}>{t("undo.button")}</Button>
      )}
      {asking && (
        <SendDialog
          title={t("undo.title", { amount })}
          confirm={t("undo.button")}
          done={t("undone")}
          failed={t("undo.error")}
          testId="admin-billing-undo-payment"
          submit={() => api.post(`/admin/billing/payments/${payment.id}/reverse`)}
          onClose={() => setAsking(false)}
          onDone={onDone}
        >
          <p className="mt-2 text-sm text-text">{t("undo.body", { name: business })}</p>
        </SendDialog>
      )}
    </li>
  );
}

/** @param {{ account: Account, onDone: () => void }} props */
function AccountCard({ account, onDone }) {
  const t = useTranslations("admin.billing.payments");
  const locale = useLocale();
  const [adding, setAdding] = useState(false);
  const balance = account.balance_agorot;
  const key = balance > 0 ? "owes" : balance < 0 ? "credit" : "even";
  return (
    <Card as="li" data-testid="admin-billing-account">
      <Heading level={3} size={4} className="break-words">{account.business}</Heading>
      <p className="mt-1 text-sm text-text">
        {t(key, { amount: formatAgorot(Math.abs(balance)) })}
      </p>
      {account.due_on && <p className="mt-1 text-sm text-fg-muted">{t("due", { date: formatDate(account.due_on, locale) })}</p>}
      {account.payments.length > 0 && (
        <ul className="mt-2 divide-y divide-border">
          {account.payments.map((payment) => (
            <BusinessPaymentRow key={`${payment.id}|${payment.reversed}`} payment={payment} business={account.business} onDone={onDone} />
          ))}
        </ul>
      )}
      <Button variant="outlined" size="sm" className="mt-3" onClick={() => setAdding(true)}>{t("add.button")}</Button>
      {adding && <AddPayment account={account} onClose={() => setAdding(false)} onDone={onDone} />}
    </Card>
  );
}

export default function BillingPayments() {
  const t = useTranslations("admin.billing.payments");
  const [round, setRound] = useState(0);
  const { data, error } = useKeyedRead(String(round), () =>
    api.get("/admin/billing/accounts").then((r) => AccountsOut.parse(r.data)),
  );
  const again = () => setRound((n) => n + 1);
  return (
    <section className="mb-8" aria-labelledby={TITLE_ID} data-testid="admin-billing-payments">
      <SectionHeading id={TITLE_ID} tabIndex={-1} size="tool" className="mb-3">{t("title")}</SectionHeading>
      {error && <ListLoadError message={t("load_error")} onRetry={again} testId="admin-billing-payments-error" />}
      {!data && !error && <SkeletonRows count={1} rowClassName="" />}
      {data?.length === 0 && <p className="text-sm text-text">{t("empty")}</p>}
      {data && data.length > 0 && (
        <AdminPagedList rows={data}>
          {(shown) => (
            <ul className="space-y-3">
              {/* The round in the key closes the dialog that was just saved. */}
              {shown.map((/** @type {Account} */ row) => (
                <AccountCard key={`${row.producer_ref}|${round}`} account={row} onDone={again} />
              ))}
            </ul>
          )}
        </AdminPagedList>
      )}
    </section>
  );
}
