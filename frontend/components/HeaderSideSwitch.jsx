// @ts-check
"use client";
/**
 * Module:   HeaderSideSwitch
 * Purpose:  The button in the top bar between the shopper's site and the
 *           owner's dashboard, with the count of orders that wait.
 * Used by:  Header.jsx.
 * Related:  lib/owner-bar.js (from which width), WaitingOrdersCount.jsx.
 * History:  MEH-4821 (creation, out of Header.jsx)
 */
import { narrowerThan, wideFrom } from "@/lib/screen-widths";
import { useTranslations } from "next-intl";
import { buttonLook } from "@/components/ui/Button";
import WaitingOrdersCount from "@/components/WaitingOrdersCountLazy";
import { Link } from "@/i18n/navigation";
import { ONE_BAR, answersOrders } from "@/lib/owner-bar";
import { useMediaQuery } from "@/lib/use-client-store";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-3628

/** The account menu's rows that lead to the owner's side: a button, as on the phone's sheet. */
export const TO_OWNER_SIDE = new Set(["producerDashboard", "staffOrders"]);

/**
 * Between a phone and one bar the switch is in the account menu, so the count
 * is on the avatar; from xl the bar's own switch carries it.
 * @param {any} user @param {boolean} ownerBar
 */
export function useCountOnAvatar(user, ownerBar) {
  const between = useMediaQuery(`${wideFrom("md")} and ${narrowerThan("xl")}`) === true;
  return between && !ownerBar && answersOrders(user);
}

/**
 * The way between the shopper's site and the owner's dashboard, in one place on
 * both (Sapir 02/01/2027, as Airbnb's «Switch to traveling»). On the site only
 * from xl, where it fits; below it the dashboard is in the account menu.
 * @param {{ ownerBar: boolean, user: any }} props
 */
export default function HeaderSideSwitch({ ownerBar, user }) {
  const t = useTranslations();
  const intent = useIntentPrefetch();
  // Below xl the switch is not painted on the site, so nothing is asked for.
  const painted = useMediaQuery(ONE_BAR) === true;
  if (!ownerBar && user?.role !== "producer" && !user?.staff_of) return null;
  const side = user?.role === "producer" ? "/producer/dashboard" : "/producer/dashboard/orders"; // staff have one screen
  const href = ownerBar ? "/" : side;
  return (
    <Link prefetch={false} href={href} {...intent(href)} data-testid="header-side-switch"
      className={buttonLook("outlined", "md").replace("inline-flex", `hidden shrink-0 whitespace-nowrap ${ownerBar ? "md:inline-flex" : "xl:inline-flex"}`)}>
      {t(ownerBar ? "nav.to_site" : "nav.to_dashboard")}
      {!ownerBar && painted && answersOrders(user) && <WaitingOrdersCount staff={user.role !== "producer"} />}
    </Link>
  );
}
