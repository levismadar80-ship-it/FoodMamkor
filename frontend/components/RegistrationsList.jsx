// @ts-check
"use client";

/**
 * Module:   RegistrationsList
 * Purpose:  The owner's list of on-site sign-ups for one event / workshop
 *           (MEH-2766), as a closed-by-default disclosure on the manage page.
 *           The summary carries the active count straight from the list
 *           payload (registered_count), so nothing is fetched until she opens
 *           it; opening loads GET /{kind}/{id}/registrations once.
 * States:   closed: summary «נרשמו באתר (N)», N = people (MEH-3315). With none
 *                   signed up and N asking for a date: «מחכים למועד (N)». No row
 *                   at all: a plain line, nothing to open (MEH-4821, Sapir
 *                   31/12/2026). Only cancelled or waitlisted rows: «(0)», opens.
 *           open:   loading → skeleton line; error → one line;
 *                   0 rows → «עוד אין הרשמות באתר»; 1 / many → one row each,
 *                   cancelled rows kept (struck name + «בוטלה») so she can see
 *                   who dropped out. MEH-3447: a workshop with dates groups
 *                   them per date, titled «date, time · N רשומים».
 * Does NOT: render for items whose method isn't the on-site form (the caller
 *           decides), or let her edit / remove a sign-up (post-launch).
 * Related:  backend/app/routers/registrations.py (list_*_registrations),
 *           app/[locale]/producer/dashboard/{events,experiences}/page.js
 *           MEH-4020: a by-arrangement workshop's «interested» rows sit apart
 *           under «מחכים למועד (N)», with WhatsApp / call / email per row;
 *           no such row → no such block.
 *           MEH-3576: from one row on, «ייצוא CSV» downloads the list as shown
 *           (lib/registrations-export.js); 0 rows → no button.
 * History:  MEH-2766 (creation); MEH-3447 (grouped by date); MEH-4020; MEH-3576.
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CaretDown, DownloadSimple } from "@phosphor-icons/react";
import api from "@/lib/api";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import { SkeletonBlock } from "@/components/Skeleton";
import { formatDate } from "@/lib/format-date";
import { isolate } from "@/lib/bidi";
import { downloadCsv } from "@/lib/order-customers";
import { registrationsCsv } from "@/lib/registrations-export";
import { telHref } from "@/lib/contact-method"; // MEH-3461: the one tel: builder
import { getWhatsAppChatHref, normalizePhone } from "@/lib/utils";
import ExternalLink from "@/components/ui/ExternalLink";
import Pressable from "@/components/ui/Pressable";
import { SIGNUP_ACTIVE_STATUSES, SIGNUP_STATUSES } from "@/lib/server-lists";

/**
 * @param {object} props
 * @param {"events"|"experiences"} props.kind
 * @param {string} props.itemId
 * @param {number} [props.count]  active sign-ups (registered_count from the list route)
 * @param {number} [props.waiting]  people who asked for a date (waiting_count)
 * @param {number} [props.rowCount]  rows the list opens to (signup_rows); unknown = it opens
 */
export default function RegistrationsList({ kind, itemId, count = 0, waiting = 0, rowCount = undefined }) {
  const t = useTranslations("registration.list");
  const locale = useLocale();
  const [rows, setRows] = useState(null); // null = not loaded yet
  const [failed, setFailed] = useState(false);

  const load = () => {
    setFailed(false);
    api
      // Literal paths, so the API-contract audit can resolve both routes.
      .get(kind === "events" ? `/events/${itemId}/registrations` : `/experiences/${itemId}/registrations`)
      .then((r) => setRows(Array.isArray(r.data) ? r.data : []))
      .catch(() => setFailed(true));
  };
  const onToggle = (e) => {
    if (e.currentTarget.open && rows === null) load();
  };

  const replaceRow = (row) => setRows((all) => (all ?? []).map((r) => (r.id === row.id ? row : r)));

  const groups = groupBySession(rows ?? []);

  if (count === 0 && rowCount === 0) {
    return (
      <p className="mt-3 pt-3 border-t border-border text-sm font-medium text-text numeric" data-testid="registrations-none">
        {t("summary", { count })}
      </p>
    );
  }

  return (
    <details
      className="group mt-3 pt-3 border-t border-border text-sm"
      data-testid="registrations-list"
      onToggle={onToggle}
    >
      <summary className="cursor-pointer min-h-touch flex items-center gap-2 font-medium text-text list-none [&::-webkit-details-marker]:hidden">
        <span className="numeric">{count === 0 && waiting > 0 ? t("summary_waiting", { count: waiting }) : t("summary", { count })}</span>
        <CaretDown size={16} aria-hidden="true" className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-2">
        {failed ? (
          <ListLoadError inline message={t("load_error")} onRetry={load} testId="registrations-load-error" />
        ) : rows === null ? (
          <SkeletonBlock as="div" watch className="h-5 w-40 rounded" aria-busy="true" />
        ) : rows.length === 0 ? (
          <p className="text-fg-muted" data-testid="registrations-empty">
            {t("empty")}
          </p>
        ) : (
          <>
            <ExportButton rows={groups.flatMap((g) => Object.values(blocksOf(g.rows)).flat())} fileName={`registrations-${kind}-${itemId}.csv`} />
            {groups.map((g) => (
              <section key={g.key} className={titled(g, groups) ? "mt-3 first:mt-0" : undefined} data-testid="registrations-group">
                {/* MEH-4801: beside dates, sign-ups with none say so. */}
                {titled(g, groups) && (
                  <h4 className="font-medium text-text numeric" data-testid="registrations-group-title">
                    {g.date
                      ? t("session_group", {
                          date: formatDate(g.date, locale, "long"),
                          time: g.time,
                          count: placesTaken(g.rows),
                        })
                      : t("undated_group", { count: placesTaken(g.rows) })}
                  </h4>
                )}
                <Rows rows={g.rows} onMarked={replaceRow} />
              </section>
            ))}
          </>
        )}
      </div>
    </details>
  );
}

/** The server's statuses (RegistrationOwnerOut), beside «בוטלה», which the list
 * already words; a new one prints as it came. */
const CSV_STATUSES = new Set(SIGNUP_STATUSES);

/** MEH-3576: the list as a file the owner opens in Excel or Google Sheets. */
function ExportButton({ rows, fileName }) {
  const t = useTranslations("registration.list");
  // The words of the sign-up form and the workshop form, for the same fields.
  const tSignup = useTranslations("registration.signup");
  const tWorkshop = useTranslations("experiences.new");
  const download = () => {
    const headers = {
      date: tWorkshop("field_date"),
      time: t("csv.time"),
      name: tSignup("name"),
      phone: tSignup("phone"),
      email: tSignup("email"),
      people: tSignup("party_size"),
      status: t("csv.status"),
      note: t("csv.note"),
    };
    const statusText = (status) => {
      if (status === "cancelled") return t("cancelled");
      return CSV_STATUSES.has(status) ? t(`csv.statuses.${status}`) : status;
    };
    downloadCsv(registrationsCsv(rows, { headers, statusText }), fileName);
  };
  return (
    <Button
      variant="outlined"
      size="sm"
      onClick={download}
      leadingIcon={<DownloadSimple size={18} aria-hidden="true" />}
      className="mb-2"
      data-testid="registrations-csv"
    >
      {t("csv.button")}
    </Button>
  );
}

/**
 * MEH-3447: a recurring workshop with dates — one group per date, in date
 * order, and the undated rows (sign-ups from before the dates existed) last,
 * under «בלי תאריך» (MEH-4801). No dated row → one untitled group, today's list.
 * @param {any[]} rows
 */
function groupBySession(rows) {
  /** @type {Map<string, { key: string, date: string | null, time: string | null, rows: any[] }>} */
  const groups = new Map();
  for (const r of rows) {
    const key = r.session_date ? `${r.session_date} ${r.session_time ?? ""}` : "";
    if (!groups.has(key)) groups.set(key, { key, date: r.session_date ?? null, time: r.session_time?.slice(0, 5) ?? null, rows: [] });
    groups.get(key)?.rows.push(r);
  }
  // "" (undated) sorts after every "YYYY-MM-DD …" key once flipped.
  return [...groups.values()].sort((a, b) => (a.key && b.key ? a.key.localeCompare(b.key) : a.key ? -1 : 1));
}

/** A date is always named; «בלי תאריך» only beside dates, and only for people
 * who signed up or wait (the interested have a heading of their own). */
const titled = (g, groups) =>
  g.date || (groups.length > 1 && g.rows.some((r) => SIGNUP_ACTIVE_STATUSES.includes(r.status)));

/** People holding a place: registered rows, by party size (MEH-3315). */
const placesTaken = (rows) => rows.filter((r) => r.status === "registered").reduce((n, r) => n + (r.party_size ?? 1), 0);

/** One group's rows in the blocks the screen and the CSV both follow. */
const blocksOf = (rows) => ({
  signups: rows.filter((r) => r.status !== "waitlisted" && r.status !== "interested"),
  waiting: rows.filter((r) => r.status === "waitlisted"),
  interested: rows.filter((r) => r.status === "interested"),
});

/** The sign-ups, then the waitlist apart in the order it is offered spots. */
function Rows({ rows, onMarked }) {
  const t = useTranslations("registration.list");
  const { signups, waiting, interested } = blocksOf(rows);
  return (
    <>
      {signups.length > 0 ? (
        <RowList rows={signups} cancelledLabel={t("cancelled")} onMarked={onMarked} />
      ) : (
        <p className="text-fg-muted" data-testid="registrations-empty">
          {t("empty")}
        </p>
      )}
      {/* MEH-3314: the waitlist sits apart from the sign-ups, in the order
          it is offered spots (the route sorts by created_at). */}
      {waiting.length > 0 && (
        <div className="mt-3" data-testid="registrations-waitlist">
          <h4 className="font-medium text-text numeric">{t("waitlist", { count: waiting.length })}</h4>
          <RowList rows={waiting} cancelledLabel={t("cancelled")} ordered />
        </div>
      )}
      {/* MEH-4020: people who asked for a date, to call back and arrange. */}
      {interested.length > 0 && (
        <div className="mt-3" data-testid="registrations-interested">
          <h4 className="font-medium text-text numeric">{t("interested", { count: interested.length })}</h4>
          <RowList rows={interested} cancelledLabel={t("cancelled")} whatsapp />
        </div>
      )}
    </>
  );
}

/** A full-height tap area: 44px on a phone, 32px from md up (DESIGN.md). */
const CONTACT_LINK = "inline-flex min-h-touch items-center underline underline-offset-2 md:min-h-8";

/** One block of rows; `ordered` numbers them (the waitlist's queue order). */
function RowList({ rows, cancelledLabel, ordered = false, onMarked = undefined, whatsapp = false }) {
  const t = useTranslations("registration.list");
  const tContact = useTranslations("contact"); // MEH-4020: one «וואטסאפ»
  const tStatus = useTranslations("order_status"); // one «הערה: …» with the orders
  const List = ordered ? "ol" : "ul";
  return (
    <List className={`divide-y divide-border ${ordered ? "list-decimal list-inside" : ""}`}>
      {rows.map((r) => {
        const cancelled = r.status === "cancelled";
        return (
          <li
            key={r.id}
            data-testid={ordered ? "waitlist-row" : "registration-row"}
            className={`py-2 ${ordered ? "" : "flex flex-col gap-0.5"} ${cancelled ? "text-fg-muted" : "text-text"}`}
          >
            <span className="font-medium">
              <span className={cancelled ? "line-through" : undefined}>{r.name}</span>
              {cancelled && <span className="ms-2 text-xs">{cancelledLabel}</span>}
              {/* MEH-3315: a party says how many places it took. */}
              {(r.party_size ?? 1) > 1 && (
                <span className="ms-2 text-xs text-fg-muted numeric" data-testid="registration-party">
                  {t("party", { count: r.party_size })}
                </span>
              )}
            </span>
            <span className="flex flex-wrap gap-x-4 text-xs">
              {whatsapp && normalizePhone(r.phone) && (
                <ExternalLink
                  href={getWhatsAppChatHref(normalizePhone(r.phone))}
                  newTab
                  className={CONTACT_LINK}
                  data-testid="registration-whatsapp"
                >
                  {tContact("whatsapp_label")}
                </ExternalLink>
              )}
              {r.phone && (
                <ExternalLink href={telHref(r.phone) ?? undefined} dir="ltr" className={`${CONTACT_LINK} numeric`}>
                  {r.phone}
                </ExternalLink>
              )}
              <ExternalLink href={`mailto:${r.email}`} dir="ltr" className={`${CONTACT_LINK} [overflow-wrap:anywhere]`}>
                {r.email}
              </ExternalLink>
            </span>
            {/* MEH-4467: what the visitor wrote to the business. */}
            {r.note && (
              <p className="whitespace-pre-line text-sm [overflow-wrap:anywhere]" data-testid="registration-note">
                {tStatus("line_note", { note: isolate(r.note) })}
              </p>
            )}
            {onMarked && r.status === "registered" && <Attendance row={r} onMarked={onMarked} />}
          </li>
        );
      })}
    </List>
  );
}

const CHIP = "min-h-touch px-3 rounded-full border text-xs font-medium focus-ring transition disabled:opacity-50";

/** MEH-3315: «הגיעו» / «לא הגיעו» — the owner's own note; a second tap on
 * the chosen one clears it. Nothing reads it to block anyone. */
function Attendance({ row, onMarked }) {
  const t = useTranslations("registration.list");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const mark = (value) => {
    setSaving(true);
    setFailed(false);
    api
      .patch(`/registrations/${row.id}/attendance`, { attendance: row.attendance === value ? null : value })
      .then((r) => onMarked(r.data))
      .catch(() => setFailed(true))
      .finally(() => setSaving(false));
  };
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2" role="group" aria-label={t("attendance")} data-testid="registration-attendance">
      {["attended", "no_show"].map((value) => {
        const on = row.attendance === value;
        return (
          <Pressable
            key={value}
            type="button"
            busy={saving}
            aria-pressed={on}
            onClick={() => mark(value)}
            className={`${CHIP} ${on ? "bg-primary text-white border-primary" : "bg-surface-card text-text border-border"}`}
            data-testid={`attendance-${value}`}
          >
            {t(value)}
          </Pressable>
        );
      })}
      {failed && <InlineMessage size="inherit">{t("attendance_error")}</InlineMessage>}
    </div>
  );
}
