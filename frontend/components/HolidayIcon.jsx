// @ts-check
import { CalendarStar, Cheese, Flame, Gift, Jar, Leaf, Tree, Wine } from "@phosphor-icons/react";

/**
 * MEH-1687 batch D (ruling «⚖️ 03/11» §2) — the holiday glyph is a Phosphor
 * icon, never a colour emoji (Emoji LOCK, MEH-657/990). Regular weight only
 * (BRAND.md forbids duotone), one colour (`text-primary`), sized `1em` so it
 * takes the font size of the slot it sits in.
 *
 * holiday → icon, keyed by the `icon` field in lib/holidays.js:
 *   pesach       Wine     (the four cups; no matza glyph, and Bread would be chametz)
 *   shavuot      Cheese
 *   rosh_hashana Jar      (the honey of «תפוח ודבש»; Phosphor has no apple)
 *   sukkot       Leaf
 *   chanuka      Flame
 *   tu_bishvat   Tree
 *   purim        Gift     (mishloach manot, MEH-4283)
 * An unknown or missing name falls back to CalendarStar.
 * Never Sparkle: it reads as «AI» (Sapir 22/12/2026, SparkleOnlyForAi.test.js).
 */
export const HOLIDAY_ICONS = { Cheese, Flame, Gift, Jar, Leaf, Tree, Wine };

export default function HolidayIcon({ name, className = "" }) {
  const Icon = HOLIDAY_ICONS[name] || CalendarStar;
  return (
    <Icon
      size="1em"
      weight="regular"
      aria-hidden="true"
      data-holiday-icon={HOLIDAY_ICONS[name] ? name : "CalendarStar"}
      className={`text-primary ${className}`.trim()}
    />
  );
}
