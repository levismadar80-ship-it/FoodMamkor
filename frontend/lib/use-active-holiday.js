// @ts-check
/**
 * Module:   use-active-holiday
 * Purpose:  Which holiday the home page is in, for the client sections that
 *           follow it (the holiday shelf, the story card): the admin override
 *           from /holiday-mode when it names one, else the date (MEH-882).
 * Touches:  GET /holiday-mode (through useApi; a failed read falls back to
 *           the date).
 * Does NOT: decide the holiday table or the date window (lib/holidays.js).
 * History:  MEH-3994 (creation, for HomeHolidayStory). HomeHolidayShelf
 *           (PR #5494) reads the same two sources in its own effect, tied to
 *           its race handling; moving it here is a separate change.
 */
"use client";

import { getActiveHoliday } from "@/lib/holidays";
import { useApi } from "@/lib/use-api";
import { useNow } from "@/lib/use-israel-today";

export default function useActiveHoliday() {
  const { data: mode } = useApi("/holiday-mode");
  // MEH-3987: the shared "now", not the clock read in render.
  const now = useNow();
  const override = mode?.enabled && mode?.key ? getActiveHoliday(mode.key, now) : null;
  return override || getActiveHoliday(null, now);
}
