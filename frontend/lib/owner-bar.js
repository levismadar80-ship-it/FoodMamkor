// @ts-check
/**
 * Module:   owner-bar
 * Purpose:  From which width the owner's dashboard has one bar: its tabs,
 *           search and assistant inside the site header, with none of the
 *           shopper's links (Sapir 02/01/2027, as Airbnb's host side). Below it
 *           the tabs keep a row of their own under the header.
 * Used by:  components/Header.jsx (the empty places),
 *           app/[locale]/producer/dashboard/DashboardLayoutClient.jsx and
 *           components/owner-assistant/OwnerAssistant.jsx (draw into them).
 * History:  MEH-4821 (creation)
 */

/** Tailwind's `xl`, where the tabs fit beside a search field that can be read. */
import { wideFrom } from "@/lib/screen-widths";
export const ONE_BAR = wideFrom("xl");

/** In the header on every page, so it is there before the dashboard looks for it. */
export const HEADER_TABS_SLOT = "header-owner-tabs";

/**
 * Orders can wait for this person: the owner of an approved shop, or someone it
 * invited to handle them. Not an organizer, and not a shop before approval.
 * @param {{ producer_status?: string, producer_kind?: string, staff_of?: unknown } | null | undefined} user
 */
export const answersOrders = (user) =>
  Boolean(user?.staff_of) || (user?.producer_status === "approved" && user.producer_kind !== "organizer");
