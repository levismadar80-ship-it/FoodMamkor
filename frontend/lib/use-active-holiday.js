// @ts-check
/**
 * Module:   use-active-holiday
 * Purpose:  Which holiday the home page is in, for the client sections that
 *           follow it (the holiday shelf, the story card): the admin override
 *           from /holiday-mode when it names one, else the date (MEH-882).
 * Touches:  GET /holiday-mode (through useApi; a failed read falls back to
 *           the date).
 * Does NOT: decide the holiday table or the date window (lib/holidays.js).
 * History:  MEH-3994 (creation, for HomeHolidayStory). The holiday shelf of
 *           MEH-3993 (PR #5494) reads the same two sources itself; it moves
 *           onto this hook once both are on staging (follow-up card).
 */
"use client";

import { getActiveHoliday } from "@/lib/holidays";
import { useApi } from "@/lib/use-api";

export default function useActiveHoliday() {
  const { data: mode } = useApi("/holiday-mode");
  const override = mode?.enabled && mode?.key ? getActiveHoliday(mode.key) : null;
  return override || getActiveHoliday();
}
