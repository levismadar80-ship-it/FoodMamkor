// @ts-check
"use client";

/**
 * Module:   HolidayHoursRow
 * Purpose:  The pre-holiday hours question on the dashboard home (MEH-4568,
 *           Google's «confirm your holiday hours»): from ten days before a
 *           festival season until its last day, a business whose festival
 *           days are not set gets «{חג}: אתם פתוחים כרגיל?» with «פתוחים
 *           כרגיל» / «סגורים בחג» in one tap and «שעות אחרות» to the editor.
 * Does NOT: decide which days are asked, or write them: GET / POST
 *           /producers/me/holiday-hours (backend/app/services/holiday_hours.py)
 *           does both. Nothing to ask → the server answers null → no row.
 * Related:  app/[locale]/producer/dashboard/page.js (sits right after the
 *           holiday hint, same gold look); the same question by email lands
 *           on app/[locale]/holiday-hours/confirm.
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarCheck } from "@phosphor-icons/react";
import api from "@/lib/api";
import { warnClosedDayOrders } from "@/lib/closed-day-orders"; // MEH-4467
import { HolidayHoursQuestion } from "@/lib/schemas";
import { showToast } from "@/lib/toast";
import Button from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import Link from "@/components/ui/Link";

const ICON_PX = 20;
const EDIT_HREF = "/producer/dashboard/edit?group=location";

/** @param {{ season: string }} props */
function SeasonTitle({ season }) {
  const t = useTranslations("producer.holiday_hours");
  const tHoliday = useTranslations("holidays");
  const names = {
    tishrei: () => t("season_tishrei"),
    pesach: () => tHoliday("pesach.name"),
    shavuot: () => tHoliday("shavuot.name"),
  };
  const name = names[/** @type {"tishrei" | "pesach" | "shavuot"} */ (season)];
  if (!name) return null;
  return <p className="font-semibold text-text">{t("row_title", { season: name() })}</p>;
}

export default function HolidayHoursRow() {
  const t = useTranslations("producer.holiday_hours");
  const tErr = useTranslations("error");
  const tClosed = useTranslations("producer.holiday_hours.closed_day_orders");
  const locale = useLocale();
  const [question, setQuestion] = useState(
    /** @type {{ season: "tishrei" | "pesach" | "shavuot", days: { date: string }[] } | null} */ (null),
  );
  const [busy, setBusy] = useState(/** @type {string | null} */ (null));

  useEffect(() => {
    let alive = true;
    // guard-ok: a failed read hides the row, and an answer sends one choice
    api
      .get("/producers/me/holiday-hours")
      .then((res) => {
        if (!alive) return;
        // Rule 19: parse before use; an unknown season is no row at all.
        const parsed = HolidayHoursQuestion.safeParse(res.data);
        setQuestion(parsed.success ? parsed.data : null);
      })
      .catch(() => alive && setQuestion(null));
    return () => {
      alive = false;
    };
  }, []);

  /** @param {"as_usual" | "closed"} choice */
  const answer = (choice) => {
    setBusy(choice);
    api
      .post("/producers/me/holiday-hours", { choice })
      .then((res) => {
        // Nothing written = already set elsewhere; say so, never «עודכן».
        if (res?.data?.written === 0) showToast.success(`${t("already_set")}. ${t("already_set_body")}`);
        else showToast.success(`${t("done_title")}. ${choice === "closed" ? t("done_closed") : t("done_as_usual")}`);
        // MEH-4467: like a closed date saved in the editor, name the orders
        // already accepted on those days.
        if (choice === "closed" && res?.data?.days?.length) {
          warnClosedDayOrders({ dates: res.data.days }, { t: tClosed, locale });
        }
        setQuestion(null);
      })
      .catch((/** @type {any} */ error) =>
        showToast.error(
          error?.response?.status === 409 || error?.response?.status === 404
            ? tErr("api.holiday_hours_cannot_save")
            : tErr("generic"),
        ),
      )
      .finally(() => setBusy(null));
  };

  if (!question) return null;
  return (
    <div
      data-testid="holiday-hours-row"
      className={`${surfaceLook("gold", "card")} p-4 mb-6 text-sm flex items-start gap-3`}
    >
      <CalendarCheck size={ICON_PX} className="shrink-0 mt-0.5 text-gold-deep" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <SeasonTitle season={question.season} />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            loading={busy === "as_usual"}
            disabled={busy !== null}
            onClick={() => answer("as_usual")}
            data-testid="holiday-hours-as-usual"
          >
            {t("as_usual_cta")}
          </Button>
          <Button
            size="sm"
            variant="outlined"
            loading={busy === "closed"}
            disabled={busy !== null}
            onClick={() => answer("closed")}
            data-testid="holiday-hours-closed"
          >
            {t("closed_cta")}
          </Button>
          <Link href={EDIT_HREF} className="text-xs hover:underline text-gold-deep" data-testid="holiday-hours-other">
            {t("other_hours")}
          </Link>
        </div>
      </div>
    </div>
  );
}
