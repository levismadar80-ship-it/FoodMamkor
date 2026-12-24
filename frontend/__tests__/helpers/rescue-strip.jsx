/**
 * The «מחר» card of the surprise bags screen, fed the way RescueTab feeds it:
 * the schedule rows go through the real `rescueDay`, so a test names rows and
 * reads the card (MEH-4480; it used to fetch the rows itself).
 */
import Strip from "@/components/dashboard/RescueScheduleStrip";
import { rescueDay } from "@/lib/rescue-day";

const noActions = { busyId: null, handOver: () => {}, noShow: () => {}, markPaid: () => {} };
const noCancel = { asking: null, busy: null, ask: () => {}, confirm: () => {} };

export const tomorrowFrom = (rows, today) =>
  rescueDay({ offers: [], orders: [], schedules: rows, now: Date.parse(`${today}T10:00:00Z`), today }).tomorrow;

export function StripFor({ rows, today, onChanged = () => {} }) {
  return (
    <Strip
      tomorrow={tomorrowFrom(rows, today)}
      today={today}
      pointName={(id) => rows.find((r) => r.producer_location_id === id)?.label ?? ""}
      onChanged={onChanged}
      actions={noActions}
      cancel={noCancel}
      notice={null}
    />
  );
}
