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
import { israelWallClockToIso } from "@/lib/dates";
import { isoToIsraelWallClock } from "@/lib/israel-wall-clock";
import { errorMessage } from "@/lib/errors";
import { formatDate, formatEventDate } from "@/lib/format-date";
import { addDays } from "@/lib/order-date";
import SHARED from "@/lib/server-constants.json";
import FORM_SHARED from "@/lib/server-form-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";
import { showToast } from "@/lib/toast";
import { useAdminAction } from "@/lib/use-admin-action";
import { useAdminList } from "@/lib/use-admin-list";
import { useKeptDraft } from "@/lib/use-kept-draft";
import { withSeen } from "@/lib/use-seen";
import AdminEmpty from "@/components/admin/AdminEmpty";
import AdminLoadError from "@/components/admin/AdminLoadError";
import AdminStamp from "@/components/admin/AdminStamp";
import { SkeletonList } from "@/components/Skeleton";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import DateTimeField from "@/components/ui/DateTimeField";
import Heading from "@/components/ui/Heading";
import RequiredNote from "@/components/ui/RequiredNote";
import SectionHeading from "@/components/ui/SectionHeading";
import StatePill from "@/components/ui/StatePill";
import Textarea from "@/components/ui/Textarea";

const LIMITS = FORM_SHARED.field_max.HolidayEmailIn;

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

// The words of the email, Hebrew in every locale: A_WEEK in holiday_campaign_auto.py.
const A_WEEK = SHARED.holiday_subject_a_week;

// Every write names the holiday date on the card, and the server refuses one that
// has passed: a card left open must not change next year's email.
const season = (/** @type {HolidayEmail} */ email) => ({ holiday_day: email.holiday_day });
const cardKey = (/** @type {HolidayEmail} */ email) => `${email.holiday_key}:${email.holiday_day}`;

/** @param {any} at @param {string} locale */
const sendTime = (at, locale) => ({
  day: formatDate(at, locale, "long"),
  time: formatEventDate(at, locale, { timeStyle: "short" }),
});

/** The refusal in words; a 409 (it went out, or changed in another tab) also
 * reads what is true now. @param {any} tError @param {() => void} onStale */
const refused = (tError, onStale) => (/** @type {any} */ err) => {
  showToast.error(errorMessage(err, tError));
  if (err?.response?.status === 409) onStale();
};

/** @param {{ email: HolidayEmail, onChanged: OnChanged, onStale: () => void, onClose: () => void }} props */
function EditForm({ email, onChanged, onStale, onClose }) {
  const t = useTranslations("admin");
  const locale = useLocale();
  const { run, isBusy } = useAdminAction();
  const tError = useTranslations("error");
  // What the form was opened with, also after the card reads newer values.
  const [opened] = useState(email);
  const planned = isoToIsraelWallClock(opened.send_at);
  const [form, setForm, forgetForm] = useKeptDraft(`holiday-email:${cardKey(opened)}`, {
    subject: opened.subject,
    body: opened.body,
    when: planned,
  });
  const { subject, body, when } = form;
  const set = (/** @type {Partial<typeof form>} */ change) => setForm((old) => ({ ...old, ...change }));
  // It leaves on a later day than planned: no send at night, on Shabbat or a festival.
  const held =
    opened.state === "scheduled" &&
    opened.expected_at &&
    when === planned &&
    isoToIsraelWallClock(opened.expected_at).slice(0, 10) !== planned.slice(0, 10);
  const saysAWeek = subject.includes(A_WEEK) && when.slice(0, 10) !== addDays(opened.holiday_day, -7);

  const save = () =>
    // A refused save keeps the form open with what she typed.
    run("save", async () => {
      const fields = { subject: subject.trim(), body: body.trim(), send_at: israelWallClockToIso(when) };
      const res = await api.put(`/admin/holiday-campaigns/${opened.holiday_key}`, {
        ...withSeen(fields, opened),
        ...season(opened),
      });
      forgetForm();
      showToast.success(t("common.saved_check"));
      onChanged(res.data);
      onClose();
    }, refused(tError, onStale));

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
      {/* Two rows: on a phone one row cut the end of the subject. It becomes a
          mail header, so a line break turns into a space. */}
      <Textarea
        size="sm"
        className="resize-none"
        label={t("holiday_emails.fields.subject")}
        helperText={t("holiday_emails.fields.subject_hint")}
        required
        minLength={3}
        rows={2}
        {...serverTextLimit(LIMITS.subject)}
        value={subject}
        onChange={(/** @type {import("react").ChangeEvent<HTMLTextAreaElement>} */ e) => set({ subject: e.target.value.replace(/[\r\n]+/g, " ") })}
      />
      <Textarea
        size="sm"
        label={t("holiday_emails.fields.body")}
        required
        minLength={10}
        rows={7}
        {...serverTextLimit(LIMITS.body)}
        value={body}
        onChange={(e) => set({ body: e.target.value })}
      />
      <DateTimeField
        label={t("holiday_emails.fields.send_at")}
        ariaLabel={t("holiday_emails.fields.send_at_time")}
        required
        value={when}
        onChange={(/** @type {string} */ value) => set({ when: value })}
        helperText={
          held
            ? t("holiday_emails.fields.send_at_held", sendTime(opened.expected_at, locale))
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
        <Button type="button" variant="outlined" size="sm" disabled={isBusy("save")}
          onClick={() => {
            forgetForm();
            onClose();
          }}
        >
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
  const { state } = email;
  return (
    <div className="space-y-1 text-sm">
      <StatePill tone={STATE_TONE[state]} testId="holiday-email-state">
        {t(`holiday_emails.state.${state}`)}
      </StatePill>
      {state === "scheduled" && (
        <p className="font-medium" data-testid="holiday-email-when-sent">
          {t("holiday_emails.sends_at", sendTime(email.expected_at, locale))}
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
      refused(tError, onStale),
    );

  const cancel = () =>
    move(
      () => api.post(`/admin/holiday-campaigns/${email.holiday_key}/cancel`, season(email)),
      t("holiday_emails.state.cancelled"),
    );
  const restore = () =>
    move(
      () => api.post(`/admin/holiday-campaigns/${email.holiday_key}/restore`, season(email)),
      t("holiday_emails.restored"),
    );

  return (
    <Card as="li" className="space-y-4" data-testid={`holiday-email-${email.holiday_key}`}>
      <div className="space-y-2">
        <Heading level={2} size={3} variant="sans">
          {t("holiday_emails.card_title", {
            name: email.holiday_name,
            day: formatDate(email.holiday_day, locale, "dayMonth"),
          })}
        </Heading>
        <Outcome email={email} />
      </div>
      {editing ? (
        <EditForm email={email} onChanged={onChanged} onStale={onStale} onClose={() => setEditing(false)} />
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
  // An answer to a write replaces its own card at once; the list is read again
  // behind it, so another tab of the page and back does not show the old text.
  const [changed, setChanged] = useState(
    /** @type {{ from: unknown, byKey: Record<string, HolidayEmail> }} */ ({ from: null, byKey: {} }),
  );
  /** @type {{ recipients: number, upcoming: HolidayEmail[], sent: SentHolidayEmail[] } | undefined} */
  const data = /** @type {any} */ (list.data);
  const mine = changed.from === data ? changed.byKey : {};

  /** @type {OnChanged} */
  const onChanged = (email) => {
    setChanged((prev) => ({
      from: data,
      byKey: { ...(prev.from === data ? prev.byKey : {}), [email.holiday_key]: email },
    }));
    list.reload();
  };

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
              key={cardKey(email)}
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
