// @ts-check
// MEH-50: שוק שישי mode — Thu 18:00 → Fri 14:00 Israel time.
// Pure function, no async. Uses Intl for correct DST handling; the zone is the
// market's (lib/site-region.js, MEH-4444).
import { MARKET_TIME_ZONE } from "@/lib/site-region";
import { dateTimeFormat } from "@/lib/intl-cache";  // MEH-4167: one formatter per options

/**
 * The admin's override from /admin/settings (MEH-3455). The home page's server
 * shell reads GET /friday-mode and, when it is on, sets this flag in the HTML
 * before the page is drawn (FRIDAY_OVERRIDE_SCRIPT), so every visitor gets it.
 * It used to be a localStorage key, which only the admin's own browser had.
 */
export const FRIDAY_OVERRIDE_FLAG = "__mehFridayOverride";

/** The inline script the home page renders when the override is on. */
export const FRIDAY_OVERRIDE_SCRIPT = `window.${FRIDAY_OVERRIDE_FLAG}=true;document.documentElement.setAttribute("data-friday-mode","")`;

export function isFridayMode() {
  if (typeof window !== "undefined" && /** @type {any} */ (window)[FRIDAY_OVERRIDE_FLAG] === true) {
    return true;
  }
  try {
    const parts = dateTimeFormat("en-US", {
      timeZone: MARKET_TIME_ZONE,
      weekday: "short",
      hour: "2-digit",
      // h23, not hour12:false: some engines print midnight as "24" (MEH-3860).
      hourCycle: "h23",
    }).formatToParts(new Date());
    const weekday = parts.find((p) => p.type === "weekday")?.value; // "Thu" / "Fri"
    const hour = parseInt(parts.find((p) => p.type === "hour")?.value ?? "0", 10);
    return (weekday === "Thu" && hour >= 18) || (weekday === "Fri" && hour < 14);
  } catch {
    // a runtime without this time zone: weekday mode, the default
    return false;
  }
}
