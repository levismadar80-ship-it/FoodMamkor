// @ts-check
"use client";

/**
 * Module:   AvailabilityStillRight
 * Purpose:  «הזמינות עדיין נכונה?» on the dashboard's availability card: one
 *           tap tells the site the shown availability is still true, and the
 *           business page then prints «אושר ע״י בית העסק · …» (MEH-2697).
 * Touches:  POST /producers/me/availability-confirm (changes only the stamp).
 * Does NOT: change the availability itself (the switch above it does, and
 *           that save stamps too); decide the 14 / 30-day windows
 *           (lib/availability-confirmed.js).
 * History:  MEH-2697 (UI half, decisions 3/12 under MEH-4242).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { shouldAskToConfirm } from "@/lib/availability-confirmed";
import { useNow } from "@/lib/use-israel-today";
import { israelToday } from "@/lib/israel-date";
import Button from "@/components/ui/Button";

/**
 * @param {{ confirmedAt?: string | null, state?: string | null, vacationUntil?: string | null, onConfirmed?: (iso: string) => void }} props
 */
export default function AvailabilityStillRight({ confirmedAt, state, vacationUntil, onConfirmed }) {
  const t = useTranslations("dashboard.producer");
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [thanked, setThanked] = useState(false);

  if (thanked) {
    return (
      <p role="status" className="mt-4 text-sm text-primary" data-testid="availability-still-right-thanks">
        {t("availability.still_right_thanks")}
      </p>
    );
  }
  // MEH-2697 decision 3: a vacation whose return date has passed shows the
  // business open on the public page while the switch above still reads
  // «בהפסקה». «עדיין נכון» would confirm a state she never chose; she changes
  // the switch instead, and that save confirms.
  const vacationEnded = state === "on_vacation" && !!vacationUntil && vacationUntil < israelToday(now);
  if (vacationEnded || !shouldAskToConfirm(confirmedAt, now)) return null;

  const confirm = async () => {
    setBusy(true);
    try {
      const res = await api.post("/producers/me/availability-confirm");
      setThanked(true);
      onConfirmed?.(res?.data?.availability_confirmed_at ?? new Date().toISOString());
    } catch {
      showToast.error(t("error_availability_update"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 flex items-center gap-3 flex-wrap" data-testid="availability-still-right">
      <span className="text-sm text-fg-muted">{t("availability.still_right_question")}</span>
      <Button
        type="button"
        variant="outlined"
        size="sm"
        loading={busy}
        onClick={confirm}
        data-testid="availability-still-right-confirm"
      >
        {t("availability.still_right")}
      </Button>
    </div>
  );
}
