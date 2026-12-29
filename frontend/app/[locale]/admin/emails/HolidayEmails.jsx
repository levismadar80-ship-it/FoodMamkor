// @ts-check
"use client";

/**
 * Module:   admin/emails/HolidayEmails
 * Purpose:  The next email of every holiday (MEH-4210): its text, when it
 *           will really go out, to how many people, with a change of the text
 *           or time, a cancel for this season and taking the cancel back.
 *           Under it, the holiday emails already sent.
 * Touches:  GET /admin/holiday-campaigns, PUT /admin/holiday-campaigns/{key},
 *           POST /admin/holiday-campaigns/{key}/cancel and /restore
 *           (backend/app/routers/admin_holiday_campaigns.py) only.
 * Does NOT: approve anything. The calendar writes and approves these emails
 *           by itself, so one that nobody touches here is still sent. No «are
 *           you sure» on the cancel: it is taken back with one press.
 * Related:  backend/app/services/holiday_campaign_admin.py (the states),
 *           app/[locale]/admin/emails/page.jsx (the tab this sits in).
 * History:  MEH-4210 (creation, 29/12/2026)
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import api from "@/lib/api";
import { isoToIsraelWallClock, israelWallClockToIso } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import { formatDate, formatEventDate } from "@/lib/format-date";
import SHARED from "@/lib/server-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";
import { showToast } from "@/lib/toast";
import { useAdminAction } from "@/lib/use-admin-action";
import { useAdminList } from "@/lib/use-admin-list";
import AdminEmpty from "@/components/admin/AdminEmpty";
import AdminLoadError from "@/components/admin/AdminLoadError";
import AdminStamp from "@/components/admin/AdminStamp";
import { SkeletonList } from "@/components/Skeleton";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import DateTimeField from "@/components/ui/DateTimeField";
import Heading from "@/components/ui/Heading";
import Input from "@/components/ui/Input";
import RequiredNote from "@/components/ui/RequiredNote";
import SectionHeading from "@/components/ui/SectionHeading";
import StatePill from "@/components/ui/StatePill";
import Textarea from "@/components/ui/Textarea";

const LIMITS = SHARED.field_max.HolidayEmailIn;

/** @type {Record<string, string>} */
const STATE_TONE = {
  scheduled: "success",
  sent: "success",
  sending: "info",
  few_businesses: "warning",
  missed: "warning",
  draft: "warning",
};
// The states an email can still be changed in; the hourly job owns the rest.
const OPEN = new Set(["scheduled", "few_businesses", "draft"]);

/**
 * @typedef {{ holiday_key: string, holiday_name: string, holiday_day: string,
 *   subject: string, body: string, send_at: string, expected_at: string | null,
 *   state: string, page_businesses: number, page_min: number }} HolidayEmail
 * @typedef {{ holiday_key: string, subject: string, sent_at: string | null,
 *   recipients_count: number | null }} SentHolidayEmail
 * @typedef {(email: HolidayEmail) => void} OnChanged
 */

// Written into the automatic subject: SUBJECT in backend/app/services/holiday_campaign_auto.py.
const A_WEEK = "בעוד שבוע"; // i18n-ok: the words of the email, Hebrew in every locale

/** @param {any} at @param {string} locale */
const sendTime = (at, locale) => ({
  day: formatDate(at, locale, "long"),
  time: formatEventDate(at, locale, { timeStyle: "short" }),
});

/** @param {{ email: HolidayEmail, onChanged: OnChanged, onClose: () => void }} props */
function EditForm({ email, onChanged, onClose }) {
  const t = useTranslations("admin");
  const locale = useLocale();
  const { run, isBusy } = useAdminAction();
  const [subject, setSubject] = useState(email.subject);
  const [body, setBody] = useState(email.body);
  const planned = isoToIsraelWallClock(email.send_at);
  const [when, setWhen] = useState(planned);
  // The planned day is Shabbat or a festival, so the email leaves on a later one.
  const held = email.expected_at && isoToIsraelWallClock(email.expected_at).slice(0, 10) !== planned.slice(0, 10);
  // The automatic subject counts the days to the holiday; a moved email may not.
  const saysAWeek = subject.includes(A_WEEK) && when !== planned;

  const save = () =>
    // A refused save keeps the form open with what she typed.
    run("save", async () => {
      const res = await api.put(`/admin/holiday-campaigns/${email.holiday_key}`, {
        subject: subject.trim(),
        body: body.trim(),
        send_at: israelWallClockToIso(when),
      });
      showToast.success(t("common.saved_check"));
      onChanged(res.data);
      onClose();
    });

  return (
    <form
      className="space-y-4"
      data-testid="holiday-email-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <RequiredNote />
      <Input
        size="sm"
        label={t("holiday_emails.fields.subject")}
        helperText={t("holiday_emails.fields.subject_hint")}
        required
        minLength={3}
        {...serverTextLimit(LIMITS.subject)}
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
      />
      <Textarea
        size="sm"
        label={t("holiday_emails.fields.body")}
        required
        minLength={10}
        rows={7}
        {...serverTextLimit(LIMITS.body)}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <DateTimeField
        label={t("holiday_emails.fields.send_at")}
        ariaLabel={t("holiday_emails.fields.send_at_time")}
        required
        value={when}
        onChange={setWhen}
        helperText={
          held && when === planned
            ? t("holiday_emails.fields.send_at_held", sendTime(email.expected_at, locale))
            : saysAWeek
              ? t("holiday_emails.fields.send_at_a_week", { words: A_WEEK })
              : undefined
        }
        testId="holiday-email-when"
      />
      <ActionRow>
        <Button type="submit" variant="primary" size="sm" loading={isBusy("save")}>
          {t("common.save")}
        </Button>
        <Button type="button" variant="outlined" size="sm" disabled={isBusy("save")} onClick={onClose}>
          {t("common.cancel")}
        </Button>
      </ActionRow>
    </form>
  );
}

/** What will happen to this email, and why. @param {{ email: HolidayEmail }} props */
function Outcome({ email }) {
  const t = useTranslations("admin");
  const locale = useLocale();
  // «scheduled» with no run left before it is too late: the job cancels it.
  const state = email.state === "scheduled" && !email.expected_at ? "missed" : email.state;
  const at = email.expected_at ?? email.send_at;
  return (
    <div className="space-y-1 text-sm">
      <StatePill tone={STATE_TONE[state]} testId="holiday-email-state">
        {t(`holiday_emails.state.${state}`)}
      </StatePill>
      {state === "scheduled" && (
        <p className="font-medium" data-testid="holiday-email-when-sent">
          {t("holiday_emails.sends_at", sendTime(at, locale))}
        </p>
      )}
      {state === "few_businesses" && (
        <p>{t("holiday_emails.why_few", { count: email.page_businesses, min: email.page_min })}</p>
      )}
      {state === "missed" && <p>{t("holiday_emails.why_missed")}</p>}
    </div>
  );
}

/** @param {{ email: HolidayEmail, onChanged: OnChanged, onStale: () => void }} props */
function HolidayEmailCard({ email, onChanged, onStale }) {
  const t = useTranslations("admin");
  const tError = useTranslations("error");
  const locale = useLocale();
  const { run, isBusy } = useAdminAction();
  const [editing, setEditing] = useState(false);

  const move = (/** @type {() => Promise<{ data: any }>} */ request, /** @type {string} */ done) =>
    run(
      "move",
      async () => {
        const res = await request();
        showToast.success(done);
        onChanged(res.data);
      },
      (/** @type {any} */ err) => {
        showToast.error(errorMessage(err, tError));
        // It went out, or changed in another tab: show what is true now.
        if (err?.response?.status === 409) onStale();
      },
    );

  const cancel = () =>
    move(
      () => api.post(`/admin/holiday-campaigns/${email.holiday_key}/cancel`),
      t("holiday_emails.state.cancelled"),
    );
  const restore = () =>
    move(
      () => api.post(`/admin/holiday-campaigns/${email.holiday_key}/restore`),
      t("holiday_emails.restored"),
    );

  return (
    <Card as="li" className="space-y-4" data-testid={`holiday-email-${email.holiday_key}`}>
      <div className="space-y-2">
        <Heading level={3} variant="sans">
          {t("holiday_emails.card_title", {
            name: email.holiday_name,
            day: formatDate(email.holiday_day, locale, "dayMonth"),
          })}
        </Heading>
        <Outcome email={email} />
      </div>
      {editing ? (
        <EditForm email={email} onChanged={onChanged} onClose={() => setEditing(false)} />
      ) : (
        <>
          <div className="space-y-2 text-sm [overflow-wrap:anywhere]">
            <p className="font-medium">{t("holiday_emails.subject_line", { subject: email.subject })}</p>
            <p className="text-fg-muted whitespace-pre-line">{email.body}</p>
          </div>
          {OPEN.has(email.state) && (
            <ActionRow>
              <Button variant="outlined" size="sm" onClick={() => setEditing(true)}>
                {t("common.edit")}
              </Button>
              <Button variant="outlined" size="sm" loading={isBusy("move")} onClick={cancel}>
                {t("holiday_emails.cancel_send")}
              </Button>
            </ActionRow>
          )}
          {email.state === "cancelled" && (
            <ActionRow>
              <Button variant="outlined" size="sm" loading={isBusy("move")} onClick={restore}>
                {t("holiday_emails.restore")}
              </Button>
            </ActionRow>
          )}
        </>
      )}
    </Card>
  );
}

/** @param {{ rows: SentHolidayEmail[] }} props */
function SentList({ rows }) {
  const t = useTranslations("admin");
  return (
    <section className="space-y-3" aria-labelledby="holiday-emails-sent">
      <SectionHeading size="tool" id="holiday-emails-sent">{t("holiday_emails.sent_title")}</SectionHeading>
      {rows.length === 0 ? (
        <AdminEmpty testId="holiday-emails-none-sent">{t("holiday_emails.sent_empty")}</AdminEmpty>
      ) : (
        <Card as="ul" className="divide-y divide-border">
          {rows.map((row) => (
            <li key={`${row.holiday_key}-${row.sent_at}`} className="py-3 first:pt-0 last:pb-0 text-sm space-y-1">
              <p className="font-medium [overflow-wrap:anywhere]">{row.subject}</p>
              <p className="text-fg-muted flex flex-wrap gap-x-3">
                <AdminStamp value={row.sent_at} />
                <span>
                  {row.recipients_count === null
                    ? t("holiday_emails.sent_unknown")
                    : t("holiday_emails.sent_count", { count: row.recipients_count })}
                </span>
              </p>
            </li>
          ))}
        </Card>
      )}
    </section>
  );
}

export default function HolidayEmails() {
  const t = useTranslations("admin");
  const list = useAdminList("/admin/holiday-campaigns");
  // An answer to a write replaces its own card, without reading the list again.
  const [changed, setChanged] = useState(
    /** @type {{ from: unknown, byKey: Record<string, HolidayEmail> }} */ ({ from: null, byKey: {} }),
  );
  /** @type {{ recipients: number, upcoming: HolidayEmail[], sent: SentHolidayEmail[] } | undefined} */
  const data = /** @type {any} */ (list.data);
  const mine = changed.from === data ? changed.byKey : {};

  /** @type {OnChanged} */
  const onChanged = (email) =>
    setChanged((prev) => ({
      from: data,
      byKey: { ...(prev.from === data ? prev.byKey : {}), [email.holiday_key]: email },
    }));

  if (list.loading) return <SkeletonList count={3} label={t("common.loading")} />;
  if (!data) {
    return (
      <AdminLoadError onRetry={list.reload} message={t("emails.load_error")} testId="holiday-emails-load-error" />
    );
  }
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <p className="text-muted text-sm">{t("holiday_emails.intro", { count: data.recipients })}</p>
        <ul className="space-y-4">
          {data.upcoming.map((email) => (
            <HolidayEmailCard
              key={email.holiday_key}
              email={mine[email.holiday_key] ?? email}
              onChanged={onChanged}
              onStale={list.reload}
            />
          ))}
        </ul>
      </div>
      <SentList rows={data.sent} />
    </div>
  );
}
