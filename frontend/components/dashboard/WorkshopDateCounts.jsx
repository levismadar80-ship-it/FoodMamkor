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
 *           מועדים», which opens the rest and stays open.
 * Saving:   every save sends the whole list of dates, so saves run one after
 *           the other, each built from the last stored answer; two quick
 *           edits must not conflict with each other. A date somebody else
 *           added or removed meanwhile gives 409 (lib/use-seen.js) and is
 *           never dropped: dropping a date cancels its sign-ups.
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
import { showToast } from "@/lib/toast";
import { useUndoDelete } from "@/lib/use-undo-delete";
import { withSeen } from "@/lib/use-seen";

/** @typedef {{ date: string, time: string, participants_count: number, spots_left: number | null }} Session */

const FIRST = 3;
const sessionFieldKey = (/** @type {Session} */ s) => `${s.date}-${s.time.replace(":", "")}`;

/** The upcoming dates carry counts that take places: a cap to count against,
 * and the on-site form, the only sign-up that reads a date's places. */
export const countsPerDate = (/** @type {any} */ ex) =>
  (ex.sessions ?? []).length > 0 && ex.max_participants != null && ex.registration_method === "site_form";

/**
 * @param {{ ex: any, onSaved: (saved: any) => void }} props
 */
export default function WorkshopDateCounts({ ex, onSaved }) {
  const t = useTranslations("dashboard.producer.manage_experiences");
  const tReg = useTranslations("registration.list");
  const locale = useLocale();
  const tCommon = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [oldHidden, setOldHidden] = useState(false);
  const undo = useUndoDelete();
  const latest = useRef(ex);
  const queue = useRef(/** @type {Promise<any>} */ (Promise.resolve()));
  useEffect(() => {
    latest.current = ex;
  }, [ex]);

  /** @param {(row: any) => Record<string, any>} build the payload, from the row as stored now */
  const put = (build) => {
    const run = queue.current.then(async () => {
      try {
        const { data } = await api.put(`/experiences/${ex.id}`, withSeen(build(latest.current), latest.current));
        latest.current = data;
        onSaved(data);
        return data;
      } catch (/** @type {any} */ err) {
        showToast.error(detailToMessage(err.response?.data?.detail) || t("action_error"));
        throw err;
      }
    });
    queue.current = run.catch(() => {});
    return run;
  };

  const saveDate = async (/** @type {string} */ key, /** @type {number} */ n) => {
    const data = await put((row) => ({
      sessions: row.sessions.map((/** @type {Session} */ s) => ({
        date: s.date,
        time: s.time,
        participants_count: sessionFieldKey(s) === key ? n : s.participants_count,
      })),
    }));
    return data.sessions.find((/** @type {Session} */ s) => sessionFieldKey(s) === key)?.participants_count ?? n;
  };

  /** @type {Session[]} */
  const dates = ex.sessions;
  const shown = open || dates.length <= FIRST + 1 ? dates : dates.slice(0, FIRST);
  const titleId = `date-counts-${ex.id}`;
  const old = oldHidden ? 0 : (ex.participants_count ?? 0);

  const removeOld = () => {
    setOldHidden(true);
    const restore = () => setOldHidden(false);
    undo.start({
      send: () => put(() => ({ participants_count: 0 })).then(restore),
      restore,
      failed: () => {}, // put() has shown why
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
          label={`${formatDate(s.date, locale, "long")}, ${s.time}`}
          value={s.participants_count}
          max={s.participants_count + (s.spots_left ?? 0)}
          cap={ex.max_participants}
          onSave={(n) => saveDate(sessionFieldKey(s), n)}
          className="mt-2 max-w-md justify-between"
          labelClassName="min-w-0"
          data-testid="experience-date-count"
        />
      ))}
      {shown.length < dates.length && (
        <ShowMore
          size="inline"
          label={t("more_dates", { count: dates.length - shown.length })}
          onClick={() => setOpen(true)}
          data-testid="experience-date-counts-more"
        />
      )}
    </div>
  );
}
