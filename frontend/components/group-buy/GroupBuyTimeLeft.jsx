// @ts-check
"use client";

/**
 * Module:   GroupBuyTimeLeft
 * Purpose:  The one line of a group-buy card that says how long is left to
 *           join, or that nobody can join any more: full, or stopped by the
 *           business. The hub card and the business page's card both draw it.
 * Does NOT: decide who can join (lib/group-buy-join.js) or draw an icon: the
 *           card does.
 * Related:  app/[locale]/group-buys/GroupBuysClient.jsx (GroupBuyCard) ·
 *           app/[locale]/producer/[id]/components/ProducerActivities.jsx
 * History:  MEH-4467 (a closed group's card kept saying «נותרו 4 ימים»).
 */
import { useTranslations } from "next-intl";
import { groupBuyDaysLeft } from "@/lib/group-buy-deadline";
import { groupBuyJoinState } from "@/lib/group-buy-join";

/**
 * @param {{ gb: import("@/lib/group-buy-join").JoinFacts, now: number }} props
 *   `now` comes from the card's `useNow()`, so the server and the browser
 *   agree on the first frame.
 */
export default function GroupBuyTimeLeft({ gb, now }) {
  const t = useTranslations("group_buys");
  const state = groupBuyJoinState(gb, now);
  if (state === "full") return t("detail.full");
  if (state === "closed") return t("card.joins_closed");
  const days = groupBuyDaysLeft(gb.deadline, now);
  return days > 0 ? t("card.days_left", { days }) : t("card.expired");
}
