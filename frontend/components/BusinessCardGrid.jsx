// @ts-check
"use client";
/**
 * Module:   BusinessCardGrid
 * Purpose:  The grid of a full list of businesses: home, /producers, a category
 *           or an area page, and their loading cards. On a phone it follows the
 *           visitor's choice of two in a row or one large card (lib/card-view.js;
 *           the columns are in app/globals.css, `data-card-grid`).
 * Does NOT: hold a shelf or a short row of businesses (home's season and holiday
 *           rows, favorites): those keep two in a row.
 * Related:  components/BusinessListBar.jsx, components/ProducerCard.jsx.
 * History:  MEH-4467 (one grid instead of four copies of its classes).
 */
import { FollowsCardView } from "@/lib/card-view";

const COLUMNS = {
  home: "lg:grid-cols-4",
  list: "lg:grid-cols-3 xl:grid-cols-4",
};

/**
 * @param {{ children: import("react").ReactNode, columns?: keyof typeof COLUMNS, className?: string } & import("react").HTMLAttributes<HTMLDivElement> & { "data-testid"?: string }} props
 */
export default function BusinessCardGrid({ children, columns = "list", className = "", ...rest }) {
  return (
    <FollowsCardView.Provider value>
      <div data-card-grid="" className={`grid grid-cols-2 gap-3 md:gap-6 ${COLUMNS[columns]} ${className}`} {...rest}>
        {children}
      </div>
    </FollowsCardView.Provider>
  );
}
