// @ts-check
/**
 * Module:   use-active-holiday
 * Purpose:  Which holiday the home page is in, for the client sections that
 *           follow it (the holiday shelf, the story card): the admin override
 *           from /holiday-mode when it names one, else the date (MEH-882).
 * Touches:  GET /holiday-mode (through useApi; a failed read falls back to
 *           the date).
 * Does NOT: decide the holiday table or the date window (lib/holidays.js).
 * History:  MEH-3994 (creation; shared by HomeHolidayShelf and HomeHolidayStory).
 */
"use client";

import { getActiveHoliday } from "@/lib/holidays";
import { useApi } from "@/lib/use-api";

export default function useActiveHoliday() {
  const { data: mode } = useApi("/holiday-mode");
  const override = mode?.enabled && mode?.key ? getActiveHoliday(mode.key) : null;
  return override || getActiveHoliday();
}
