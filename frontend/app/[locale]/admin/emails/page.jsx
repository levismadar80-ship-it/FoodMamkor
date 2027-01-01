// @ts-check
"use client";

/**
 * Module:   admin/emails
 * Purpose:  MEH-3404 — the emails the site sent in the last 30 days: what, to
 *           whom, when and whether each arrived, with «שליחה חוזרת». A second
 *           tab holds the coming holiday emails (HolidayEmails.jsx, MEH-4210).
 * Touches:  GET /admin/emails, POST /admin/emails/{id}/resend
 *           (backend/app/routers/admin_emails.py) only.
 * Does NOT: show an email's words (they are not kept), or list WhatsApp
 *           messages (whatsapp-failures/page.jsx).
 * Related:  backend/app/services/email_log.py (EMAIL_KINDS: every kind needs
 *           a name in admin.emails.kinds), admin/audit-log/page.jsx (the
 *           table and keyset paging this follows).
 * History:  MEH-3404 (creation); MEH-4210 (the holiday tab, 29/12/2026)
 */

import { useRef, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { formatDate } from "@/lib/format-date";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { useAdminAction } from "@/lib/use-admin-action";
import { useAdminList } from "@/lib/use-admin-list";
import AdminStamp from "@/components/admin/AdminStamp";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { SkeletonList } from "@/components/Skeleton";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Input from "@/components/ui/Input";
import PageTitle from "@/components/ui/PageTitle";
import PillTabs, { pillPanelId, pillTabId } from "@/components/ui/PillTabs";
import Select from "@/components/ui/Select";
import DataTable from "@/components/ui/DataTable";
import StatePill from "@/components/ui/StatePill";
import EmailStops from "@/components/admin/EmailStops";
import AdminEmpty from "@/components/admin/AdminEmpty";
import HolidayEmails from "./HolidayEmails";

const PAGE_SIZE = 50;
const TABS = "admin-emails";

/** @type {Record<string, string>} */
const STATUS_TONE = {
  delivered: "success",
  delayed: "warning",
  bounced: "error",
  failed: "error",
  complained: "error",
};

/**
 * @typedef {{ id: string, created_at: string, kind: string, recipient: string,
 *   business_name: string | null, status: string, can_resend: boolean,
 *   resent_at: string | null }} SentEmail
 */

/** @param {any} t @param {string} kind */
const kindName = (t, kind) => t(`emails.kinds.${t.has(`emails.kinds.${kind}`) ? kind : "other"}`);

/** @param {{ row: SentEmail, onResend: (row: SentEmail) => void }} props */
function EmailRow({ row, onResend }) {
  const t = useTranslations("admin");
  const locale = useLocale();
  return (
    <tr>
      <td className="px-5 py-3 font-medium" data-cell="primary">{kindName(t, row.kind)}</td>
      <td className="px-5 py-3 text-xs" data-label={t("emails.columns.recipient")}>
        {row.business_name && <span className="block font-medium">{row.business_name}</span>}
        <span dir="ltr" className="text-fg-muted [overflow-wrap:anywhere]">{row.recipient}</span>
      </td>
      <td className="px-5 py-3 text-xs text-fg-muted whitespace-nowrap" data-label={t("emails.columns.when")}>
        <AdminStamp value={row.created_at} />
      </td>
      <td className="px-5 py-3 text-xs" data-label={t("emails.columns.status")}>
        <StatePill inList tone={STATUS_TONE[row.status]}>{t(`emails.status.${row.status}`)}</StatePill>
        {row.resent_at && (
          <span className="block mt-1 text-fg-muted">
            {t("emails.resent_at", { when: formatDate(row.resent_at, locale, "dateTime") })}
          </span>
        )}
      </td>
      <td className="px-5 py-3" data-cell="actions" data-empty={row.can_resend ? undefined : ""}>
        {row.can_resend && (
          <Button
            variant="outlined"
            size="sm"
            className="whitespace-nowrap"
            onClick={() => onResend(row)}
            data-testid="email-resend"
          >
            {t("emails.resend")}
          </Button>
        )}
      </td>
    </tr>
  );
}

/** @param {{ row: SentEmail, busy: boolean, onClose: () => void, onConfirm: () => void, fallbackFocus: () => HTMLElement | null }} props */
function ResendConfirm({ row, busy, onClose, onConfirm, fallbackFocus }) {
  const t = useTranslations("admin");
  return (
    <Dialog
      labelledBy="email-resend-title"
      size="sm"
      dismissible={!busy}
      onClose={onClose}
      fallbackFocus={fallbackFocus}
      className="space-y-4"
    >
      <div className="space-y-2">
        <p id="email-resend-title" className="font-medium text-base">
          {t("emails.confirm.title", { kind: kindName(t, row.kind) })}
        </p>
        <p className="text-sm text-fg-muted [overflow-wrap:anywhere]">
          {/* LRI…PDI: the address stays left to right inside the Hebrew. */}
          {t("emails.confirm.body", { recipient: `\u2066${row.recipient}\u2069` })}
        </p>
        {row.status === "bounced" && <p className="text-sm">{t("emails.confirm.body_bounced")}</p>}
      </div>
      <ActionRow>
        <Button variant="primary" loading={busy} onClick={onConfirm} data-testid="email-resend-submit">
          {t("emails.confirm.submit")}
        </Button>
        <Button variant="outlined" data-autofocus disabled={busy} onClick={onClose}>
          {t("common.cancel")}
        </Button>
      </ActionRow>
    </Dialog>
  );
}

/**
 * The first page is the shared cached read; earlier pages are appended here
 * and belong to that exact read (`page`): another search, or a first page that
 * came back with newer emails, drops them, or rows between the two would be missing.
 * @param {{ q: string, status: string }} search
 */
function useSentEmails(search) {
  const t = useTranslations("admin");
  const { run, isBusy } = useAdminAction();
  const [earlier, setEarlier] = useState(
    /** @type {{ page: unknown, rows: SentEmail[], done: boolean }} */ ({ page: null, rows: [], done: false }),
  );
  // id → when it was sent again, so the row says so without re-reading the
  // list (a re-read moves the page edge and would hide a row between pages).
  const [resent, setResent] = useState(/** @type {Record<string, string>} */ ({}));

  /** @type {Record<string, string | number>} */
  const params = { limit: PAGE_SIZE, status: search.status };
  if (search.q) params.q = search.q;
  const list = useAdminList("/admin/emails", {
    params,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });
  // The counts come with the whole list. The same cached read, so they stay in
  // place during a search and cost no second request.
  const whole = useAdminList("/admin/emails", {
    params: { limit: PAGE_SIZE, status: "all" },
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });
  /** @type {SentEmail[]} */
  const first = /** @type {any} */ (list.data)?.items ?? [];
  const page = list.data;
  const more = earlier.page === page ? earlier : { page, rows: [], done: false };
  const rows = [...first, ...more.rows].map((row) =>
    resent[row.id] ? { ...row, resent_at: resent[row.id], can_resend: false } : row,
  );

  const loadMore = () =>
    run(
      "more",
      async () => {
        const last = rows[rows.length - 1];
        const res = await api.get("/admin/emails", {
          params: { ...params, before: last.created_at, before_id: last.id },
        });
        const items = res.data?.items ?? [];
        setEarlier({ page, rows: [...more.rows, ...items], done: items.length < PAGE_SIZE });
      },
      t("emails.load_error"),
    );

  return {
    rows,
    /** @type {import("@/components/admin/EmailStops").StopRow[] | null} */
    stops: /** @type {any} */ (whole.data)?.stops ?? null,
    stopsLoading: whole.loading,
    loading: list.loading,
    error: list.error,
    retry: list.reload,
    hasMore: first.length === PAGE_SIZE && !more.done,
    loadMore,
    loadingMore: isBusy("more"),
    markResent: (/** @type {string} */ id) =>
      setResent((prev) => ({ ...prev, [id]: new Date().toISOString() })),
  };
}

/** @param {{ search: { q: string, status: string }, onSearch: (s: { q: string, status: string }) => void }} props */
function EmailFilters({ search, onSearch }) {
  const t = useTranslations("admin");
  const [text, setText] = useState(search.q);
  return (
    <form
      role="search"
      className="flex flex-col md:flex-row md:flex-wrap gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch({ ...search, q: text.trim() });
      }}
    >
      <Input
        inline
        size="md"
        type="search"
        autoComplete="off"
        placeholder={t("emails.search_placeholder")}
        aria-label={t("emails.search_label")}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="flex-1 md:min-w-56"
      />
      <Select
        inline
        size="sm"
        value={search.status}
        aria-label={t("emails.filter.label")}
        onChange={(e) => onSearch({ q: text.trim(), status: e.target.value })}
      >
        <option value="all">{t("emails.filter.all")}</option>
        <option value="problem">{t("emails.filter.problem")}</option>
      </Select>
      <Button type="submit" variant="primary" size="sm">
        {t("common.search")}
      </Button>
    </form>
  );
}

/** @param {{ rows: SentEmail[], onResend: (row: SentEmail) => void }} props */
function EmailTable({ rows, onResend }) {
  const t = useTranslations("admin");
  return (
    // MEH-2426: one card per row below md (.table-stack).
    <DataTable
      columns={["kind", "recipient", "when", "status", "actions"].map((column) => t(`emails.columns.${column}`))}
    >
        <tbody>
          {rows.map((row) => (
            <EmailRow key={row.id} row={row} onResend={onResend} />
          ))}
        </tbody>
    </DataTable>
  );
}

/** @param {{ q: string, status: string }} search */
const emptyKey = ({ q, status }) => {
  if (q) return "emails.empty_filtered";
  return status === "problem" ? "emails.empty_problem" : "emails.empty";
};

function SentEmails() {
  const t = useTranslations("admin");
  const { run, isBusy } = useAdminAction();
  const [search, setSearch] = useState({ q: "", status: "all" });
  const [confirm, setConfirm] = useState(/** @type {SentEmail | null} */ (null));
  const emails = useSentEmails(search);
  const listRef = useRef(/** @type {HTMLDivElement | null} */ (null));

  const resend = (/** @type {SentEmail} */ row) =>
    run(`resend:${row.id}`, async () => {
      await api.post(`/admin/emails/${row.id}/resend`);
      emails.markResent(row.id);
      setConfirm(null);
      showToast.success(t("emails.resent_toast"));
    });

  return (
    <>
      <div className="space-y-6">
        <p className="text-muted text-sm">{t("emails.subtitle")}</p>

        <EmailStops rows={emails.stops} loading={emails.stopsLoading} />

        <EmailFilters search={search} onSearch={setSearch} />

        {emails.loading && <SkeletonList count={3} label={t("common.loading")} />}
        {emails.error && (
          <AdminLoadError onRetry={emails.retry} message={t("emails.load_error")} testId="admin-emails-load-error" />
        )}
        {!emails.loading && !emails.error && emails.rows.length === 0 && (
          <AdminEmpty>
            {t(emptyKey(search))}
          </AdminEmpty>
        )}
        {emails.rows.length > 0 && (
          <>
            <p className="text-fg-muted text-sm">{t("emails.resend_hint")}</p>
            {/* Focus comes back here when the pressed button is gone. */}
            <div ref={listRef} tabIndex={-1} role="group" aria-label={t("emails.tabs.sent")}>
              <EmailTable rows={emails.rows} onResend={setConfirm} />
            </div>
          </>
        )}
        {emails.hasMore && (
          <Button variant="outlined" onClick={emails.loadMore} loading={emails.loadingMore} data-testid="emails-more">
            {t("emails.load_more")}
          </Button>
        )}
      </div>

      {/* Outside the spaced column: space-y would push the fixed backdrop down. */}
      {confirm && (
        <ResendConfirm
          row={confirm}
          busy={isBusy(`resend:${confirm.id}`)}
          onClose={() => setConfirm(null)}
          onConfirm={() => resend(confirm)}
          fallbackFocus={() => listRef.current}
        />
      )}
    </>
  );
}

export default function AdminEmailsPage() {
  const t = useTranslations("admin");
  const [tab, setTab] = useState("sent");
  return (
    <div className="space-y-6">
      <PageTitle kind="tool">{t("layout.nav.emails")}</PageTitle>
      <PillTabs
        label={t("layout.nav.emails")}
        idPrefix={TABS}
        tabs={[
          { value: "sent", label: t("emails.tabs.sent") },
          { value: "holidays", label: t("emails.tabs.holidays") },
        ]}
        value={tab}
        onChange={setTab}
        className="w-fit max-w-full"
      />
      <div role="tabpanel" id={pillPanelId(TABS, tab)} aria-labelledby={pillTabId(TABS, tab)}>
        {tab === "holidays" ? <HolidayEmails /> : <SentEmails />}
      </div>
    </div>
  );
}
