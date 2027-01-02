// @ts-check
/**
 * Module:   group-buy-join
 * Purpose:  The one answer to «can people still join this group buy?», read by
 *           the group's page, the business page and the search-engine data
 *           (MEH-4467: each had its own copy, and only one knew that a business
 *           can stop joins or cap the units).
 * Does NOT: know who is looking (a member, the business itself), decide the
 *           goal or count days left (group-buy-progress.js, group-buy-deadline.js).
 * Related:  backend/app/services/group_buy_capacity.py (is_full,
 *           refuse_unless_room), the rule the server holds a join to.
 * History:  MEH-4467 (creation).
 */
import { parseNaiveUtc } from "./dates";
import { groupBuyJoined } from "./group-buy-progress";
import { GROUP_BUY_LIVE_STATUSES } from "@/lib/server-lists";

/**
 * @typedef {{
 *   status?: string | null, deadline?: string | null, joins_closed?: boolean | null,
 *   max_participants?: number | null, units_left?: number | null,
 *   commits_count?: number | null, outside_participants?: number | null,
 * }} JoinFacts
 */

/**
 * Open or funded (MEH-3289: a funded group takes joiners until it is full) and
 * before its deadline. The deadline job runs once a day (MEH-3287), so the
 * status alone is not enough. A full group is still live: its page stays in the
 * sitemap; a closed one leaves it with the open list the sitemap reads.
 * @param {JoinFacts | null | undefined} gb
 * @param {Date | number} [now]
 */
export function isGroupBuyLive(gb, now = new Date()) {
  if (!GROUP_BUY_LIVE_STATUSES.includes(gb?.status)) return false;
  const deadline = parseNaiveUtc(gb.deadline);
  return deadline != null && deadline.getTime() >= Number(now);
}

/**
 * No room for one more person with one unit, by either cap (MEH-3592).
 * @param {JoinFacts | null | undefined} gb
 */
export function isGroupBuyFull(gb) {
  const max = gb?.max_participants ?? 0;
  return (max > 0 && groupBuyJoined(gb ?? {}) >= max) || gb?.units_left === 0;
}

/**
 * "closed" wins over "full": the business stopped joins, so there is no
 * waitlist either.
 * @param {JoinFacts | null | undefined} gb
 * @param {Date | number} [now]
 * @returns {"open" | "full" | "closed" | "ended"}
 */
export function groupBuyJoinState(gb, now = new Date()) {
  if (!isGroupBuyLive(gb, now)) return "ended";
  if (gb?.joins_closed) return "closed";
  return isGroupBuyFull(gb) ? "full" : "open";
}
