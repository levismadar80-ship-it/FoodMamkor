// @ts-check
"use client";

/**
 * Module:   WorkshopDateCounts
 * Purpose:  «נרשמו מחוץ לאתר» on a workshop with dates: one number per
 *           upcoming date, because each date has its own places. A number kept
 *           for the whole workshop takes no place there (MEH-4799), so an old
 *           one is pointed out and can be removed, with «ביטול».
 * States:   0 dates: the page draws the one workshop-wide field instead.
 *           1 to 4 dates: a row each. More: the first 3 and «הצגת עוד N
 *           מועדים», which opens the rest, and «הצגת פחות מועדים» back.
 * Saving:   every save sends the whole list of dates, so saves run one after
 *           the other, each built from the last stored answer; two quick
 *           edits must not conflict with each other. A date somebody else
 *           added or removed meanwhile gives 409 (lib/use-seen.js) and is
 *           never dropped: dropping a date cancels its sign-ups. A save for
 *           a date that is gone sends nothing and says so.
 * Does NOT: add, move or remove dates (ExperienceSessionsField, in the form).
 * Related:  backend/app/services/experience_sessions.py
 * History:  MEH-4799 (creation).
 */

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import SignupCountField from "@/components/dashboard/SignupCountField";
import Pressable from "@/components/ui/Pressable";
import ShowMore from "@/components/ui/ShowMore";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import SHARED from "@/lib/server-form-constants.json";
import { showToast } from "@/lib/toast";
import { useUndoDelete } from "@/lib/use-undo-delete";
import { withSeen } from "@/lib/use-seen";

/** @typedef {{ date: string, time: string, participants_count: number, spots_left: number | null }} Session */

const FIRST = 3;
const GONE = new Error("the date is no longer on the list");
const sessionFieldKey = (/** @type {Session} */ s) => `${s.date}-${s.time.replace(":", "")}`;

/** Places on this date taken through the site. Not `registered`, which also
 * counts the waiting list. */
const takenOnSite = (/** @type {Session} */ s, /** @type {number | null} */ cap) =>
  cap == null ? 0 : Math.max(0, cap - s.participants_count - (s.spots_left ?? cap));

/** The most one count can be. */
export const COUNT_MAX = SHARED.field_range.ExperienceUpdate.participants_count.max;

/** Someone reads the number: places left, or «נפתחת ב-N נרשמים לפחות» and the
 * email two evenings before when they are not reached (MEH-4467). */
export const countMatters = (/** @type {any} */ ex) => ex.max_participants != null || (ex.min_participants ?? 0) > 1;

/** The upcoming dates carry counts that are read: places or a minimum,
 * and the on-site form, the only sign-up that reads a date's places. */
export const countsPerDate = (/** @type {any} */ ex) =>
  (ex.sessions ?? []).length > 0 && countMatters(ex) && ex.registration_method === "site_form";

/**
 * «יום חמישי, 7 בינואר, 10:00 · 3 באתר». On a phone the hour has its own line
 * in every row, and a date too long for 320px breaks after the weekday, never
 * inside «7 בינואר».
 * @param {{ session: Session, onSite: number }} props
 */
function DateLabel({ session, onSite }) {
  const t = useTranslations("dashboard.producer.manage_experiences");
  const day = formatDate(session.date, useLocale(), "long").split(" ");
  const last = day.pop();
  return (
    <>
      {day.join(" ")}&nbsp;{last}
      <span className="max-sm:sr-only">,</span>{" "}
      <span className="max-sm:block numeric">
        {session.time}
        {onSite > 0 && (
          <>
            {" · "}
            <span className="whitespace-nowrap text-fg-muted">{t("count_on_site", { count: onSite })}</span>
          </>
        )}
      </span>
    </>
  );
}

/**
 * @param {{ ex: any, onSaved: (saved: any) => void }} props
 */
export default function WorkshopDateCounts({ ex, onSaved }) {
  const t = useTranslations("dashboard.producer.manage_experiences");
  const tReg = useTranslations("registration.list");
  const tCommon = useTranslations("common");
  const [open, setOpen] = useState(false);
  // The old number she removed. Kept after the save, so the line cannot come
  // back for a moment between the answer and the list that carries it.
  const [removed, setRemoved] = useState(0);
  const undo = useUndoDelete();
  const latest = useRef(ex);
  const queue = useRef(/** @type {Promise<any>} */ (Promise.resolve()));
  useEffect(() => {
    latest.current = ex;
  }, [ex]);

  const why = (/** @type {any} */ err) =>
    (err === GONE ? t("date_gone") : detailToMessage(err?.response?.data?.detail)) || t("action_error");

  /**
   * @param {(row: any) => Record<string, any>} build the payload, from the row as stored now
   * @param {(saved: any) => any} [result] what the caller gets from the answer
   */
  const send = (build, result = (saved) => saved) => {
    const run = queue.current.then(async () => {
      const { data } = await api.put(`/experiences/${ex.id}`, withSeen(build(latest.current), latest.current));
      latest.current = data;
      onSaved(data);
      return result(data);
    });
    queue.current = run.catch(() => { /* keeps the queue going; the caller gets the failure through run */ });
    return run;
  };
  /** @type {typeof send} */
  const put = (...args) =>
    send(...args).catch((err) => {
      showToast.error(why(err));
      throw err;
    });

  // A date can leave the list while a save waits its turn: it passed, or she
  // removed it in the form. Its number has nowhere to go, so say so.
  const saveDate = (/** @type {string} */ key, /** @type {number} */ n) => {
    /** @returns {Session} */
    const own = (/** @type {any} */ row) => {
      const found = row.sessions?.find((/** @type {Session} */ s) => sessionFieldKey(s) === key);
      if (!found) throw GONE;
      return found;
    };
    return put(
      (row) => {
        const target = own(row);
        return {
          sessions: row.sessions.map((/** @type {Session} */ s) => ({
            date: s.date,
            time: s.time,
            participants_count: s === target ? n : s.participants_count,
          })),
        };
      },
      (saved) => own(saved).participants_count,
    );
  };

  /** @type {Session[]} */
  const dates = ex.sessions;
  const shown = open || dates.length <= FIRST + 1 ? dates : dates.slice(0, FIRST);
  const titleId = `date-counts-${ex.id}`;
  const stored = ex.participants_count ?? 0;
  const old = stored === removed ? 0 : stored;

  const removeOld = () => {
    setRemoved(stored);
    let refused = /** @type {any} */ (null);
    undo.start({
      key: `old-count:${ex.id}`,
      send: () =>
        send(() => ({ participants_count: 0 })).catch((err) => {
          refused = err;
          throw err;
        }),
      restore: () => setRemoved(0),
      failed: (toast) => showToast.error(why(refused), toast),
      message: t("old_count_removed"),
      label: tCommon("undo"),
    });
  };

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      className="mt-3 pt-3 border-t border-border"
      data-testid="experience-date-counts"
    >
      <p id={titleId} className="text-sm font-medium text-text">{tReg("offline_label")}</p>
      <p className="text-sm text-fg-muted">{t("count_autosaves")}</p>
      {old > 0 && (
        <p className="mt-1 max-w-md text-sm text-fg-muted" data-testid="experience-old-count">
          {t("old_count", { count: old })}{" "}
          <Pressable
            tapArea
            className="font-medium text-primary underline underline-offset-2 focus-ring rounded"
            onClick={removeOld}
          >
            {t("old_count_remove")}
          </Pressable>
        </p>
      )}
      {shown.map((s) => (
        <SignupCountField
          key={sessionFieldKey(s)}
          id={`signed-up-${ex.id}-${sessionFieldKey(s)}`}
          label={<DateLabel session={s} onSite={takenOnSite(s, ex.max_participants)} />}
          value={s.participants_count}
          max={ex.max_participants == null ? COUNT_MAX : s.participants_count + (s.spots_left ?? 0)}
          cap={ex.max_participants ?? undefined}
          onSave={(n) => saveDate(sessionFieldKey(s), n)}
          className="mt-2 max-w-md flex-wrap justify-between"
          labelClassName="min-w-0 max-sm:flex-1 max-sm:basis-24"
          data-testid="experience-date-count"
        />
      ))}
      {dates.length > FIRST + 1 && (
        <ShowMore
          size="inline"
          expanded={open}
          label={open ? t("fewer_dates") : t("more_dates", { count: dates.length - FIRST })}
          onClick={() => setOpen(!open)}
          data-testid="experience-date-counts-more"
        />
      )}
    </div>
  );
}
