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
import { useTranslations } from "next-intl";
import { buttonLook } from "@/components/ui/Button";
import WaitingOrdersCount from "@/components/WaitingOrdersCountLazy";
import { Link } from "@/i18n/navigation";
import { ONE_BAR, answersOrders } from "@/lib/owner-bar";
import { useMediaQuery } from "@/lib/use-client-store";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-3628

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
