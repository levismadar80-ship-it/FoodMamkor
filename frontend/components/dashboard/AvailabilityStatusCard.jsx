// @ts-check
"use client";

/**
 * Module:   AvailabilityStatusCard
 * Purpose:  «מצב נוכחי» on the dashboard home: the status in words («פתוח
 *           להזמנות», or «בהפסקה» and the return date), what a pause does,
 *           and one button that says what it will do: «יציאה להפסקה» asks for
 *           a return date before anything is saved, «חזרה לקבל הזמנות» ends it.
 * Touches:  nothing itself; the page posts /producers/me/availability-state.
 * Does NOT: save (the page's setAvailabilityState), or stamp «עדיין נכון»
 *           (AvailabilityStillRight, rendered at the bottom).
 * Related:  app/[locale]/producer/dashboard/page.js (state + save) ·
 *           components/dashboard/AvailabilityStillRight.jsx
 * History:  MEH-2759 (one «בהפסקה» switch) · MEH-4467 (Sapir 09/12: a bare
 *           switch could be tapped by mistake; a status line and a named
 *           button instead, the Uber Eats / Wolt «pause» pattern) ·
 *           MEH-4571 («עוד אין תאריך חזרה» = «סגור זמנית», and the
 *           «נפתח בקרוב» field, passed in as children) · MEH-4467 (closed
 *           to one row with the status; the rest opens on tap, and a link to
 *           #availability opens it)
 */

import { useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import IconButton from "@/components/ui/IconButton";
import DateField from "@/components/ui/DateField";
import FoldCard from "@/components/ui/FoldCard";
import { isOpeningSoon } from "@/lib/availability";
import { formatDate } from "@/lib/format-date";
import AvailabilityStillRight from "./AvailabilityStillRight";

// The two addresses that land here: the updates card (offer/PostsCard.jsx) and
// «מחיקת חשבון» (AccountDeleteCard.jsx PAUSE_HREF).
const HASHES = ["availability", "availability-heading"];

/**
 * @param {{ saved: string, savedUntil?: string | null, openingDate?: string | null, selected: boolean, vacationUntil: string,
 *   setVacationUntil: (value: string) => void, dateError: string, clearDateError: () => void, today: string,
 *   onPause: () => void, onResume: () => void, onCancel: () => void, onSave: () => void,
 *   noReturnDate: boolean, setNoReturnDate: (value: boolean) => void,
 *   confirmedAt?: string | null, onConfirmed?: (iso: string) => void, children?: import("react").ReactNode }} props
 *   saved: the stored availability_state · selected: «יציאה להפסקה» tapped,
 *   not saved yet (MEH-999: the date is asked before the POST) · noReturnDate:
 *   MEH-4571 «עוד אין תאריך חזרה», a pause with no date · children: the
 *   «נפתח בקרוב» field (MEH-4571), rendered under the button.
 */
export default function AvailabilityStatusCard(props) {
  const { saved, savedUntil, openingDate, selected, confirmedAt, onConfirmed, children, today } = props;
  const t = useTranslations("dashboard.producer");
  const locale = useLocale();
  const tStatus = useTranslations("producer.detail.header.status");
  const away = saved === "on_vacation";
  // The row must not say «פתוח להזמנות» while the public page says «נפתח ב…»
  // (MEH-4571); the date field itself is inside, out of sight while closed.
  const soon = !away && isOpeningSoon({ opening_date: openingDate }, today);
  // Both «יציאה להפסקה» and «ביטול» unmount on click, so move focus on
  // instead of dropping it: into the date, or back to the pause button.
  const wasSelected = useRef(selected);
  useEffect(() => {
    if (selected && !wasSelected.current) document.getElementById("vacation-until")?.focus();
    if (!selected && wasSelected.current && !away) document.getElementById("availability-pause")?.focus();
    wasSelected.current = selected;
  }, [selected, away]);
  return (
    <FoldCard
      id="availability"
      hashes={HASHES}
      data-testid="availability-card"
      summary={
        <span className="flex items-center gap-3">
          <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${away || soon ? "bg-fg-muted" : "bg-primary"}`} />
          <span className="min-w-0">
            <span className="block text-sm text-fg-muted" id="availability-heading">{t("availability.heading")}</span>
            <span className="block font-semibold text-text" data-testid="availability-status" role="status">
              {soon
                ? tStatus("opening_soon", { date: formatDate(openingDate, locale) })
                : t(away ? "availability.options.on_vacation" : "availability.options.accepting_orders")}
              {away && savedUntil && (
                <span className="font-normal text-fg-muted">
                  {" "}· {t.rich("availability.returning", { date: () => <bdi>{formatDate(savedUntil, locale)}</bdi> })}
                </span>
              )}
              {away && !savedUntil && (
                <span className="font-normal text-fg-muted">{" "}· {t("availability.no_return_date")}</span>
              )}
            </span>
          </span>
        </span>
      }
    >
      {!away && <p className="text-sm text-fg-muted">{t("availability.intro")}</p>}
      {(selected || away) && <VacationForm {...props} />}
      {!selected && (
        <Button
          variant="outlined"
          size="sm"
          className="mt-4"
          id="availability-pause"
          data-testid="availability-pause-switch"
          onClick={away ? props.onResume : props.onPause}
        >
          {t(away ? "availability.resume" : "availability.pause")}
        </Button>
      )}
      {children}
      <AvailabilityStillRight confirmedAt={confirmedAt} state={saved} vacationUntil={savedUntil} onConfirmed={onConfirmed} />
    </FoldCard>
  );
}

/**
 * The return date and «שמרו» (MEH-999: reachable before the first save, so
 * the date goes with it); «ביטול» while the pause is not saved yet.
 * @param {Parameters<typeof AvailabilityStatusCard>[0]} props
 */
function VacationForm({
  selected, vacationUntil, setVacationUntil, dateError, clearDateError, today, onSave, onCancel,
  noReturnDate, setNoReturnDate, saved,
}) {
  const t = useTranslations("dashboard.producer");
  return (
    <div className="mt-4">
      <div className="flex items-center gap-3 flex-wrap">
        <label htmlFor="vacation-until" className="text-sm text-fg-muted whitespace-nowrap">
          {t("availability.vacation_return_label")}
        </label>
        <DateField
          size="sm"
          block={false}
          id="vacation-until"
          value={vacationUntil}
          // MEH-1983: Israel's today; the server checks against israel_today().
          min={today}
          disabled={noReturnDate}
          onChange={(v) => {
            setVacationUntil(v);
            clearDateError();
          }}
          invalid={Boolean(dateError)}
          describedBy={dateError ? "vacation-until-error" : undefined}
        />
        {vacationUntil && !noReturnDate && (
          <IconButton
            onClick={() => {
              setVacationUntil("");
              clearDateError();
            }}
            className="text-fg-muted hover:text-danger-600 transition inline-flex"
            label={t("availability.remove_vacation_date_aria")}
          >
            <X size={14} weight="bold" aria-hidden="true" />
          </IconButton>
        )}
        <Button type="button" onClick={onSave} variant="primary" size="sm">
          {t("availability.vacation_confirm")}
        </Button>
        {/* Only before the first save: once the POST lands there is nothing to cancel. */}
        {selected && saved !== "on_vacation" && (
          <Button type="button" onClick={onCancel} variant="outlined" size="sm" data-testid="availability-pause-cancel">
            {t("video.remove_cancel")}
          </Button>
        )}
      </div>
      {/* MEH-4571: a pause with no return date = «סגור זמנית». */}
      <Checkbox
        className="mt-3 text-sm text-fg-muted"
        data-testid="availability-no-return-date"
        checked={noReturnDate}
        onChange={(event) => {
          setNoReturnDate(event.target.checked);
          if (event.target.checked) setVacationUntil("");
          clearDateError();
        }}
      >
        {t("availability.no_return_date")}
      </Checkbox>
      {dateError && (
        <p id="vacation-until-error" role="alert" className="mt-2 text-sm text-danger-600">
          {dateError}
        </p>
      )}
    </div>
  );
}
