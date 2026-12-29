// @ts-check
/**
 * Module:   ActionRow
 * Purpose:  A row of two or more actions under a panel or form, all the same
 *           width (MEH-4606). On a phone (below `sm`) each action takes the
 *           full width, one under the other; from `sm` they sit side by side
 *           and every column is as wide as the widest label, so a short label
 *           («סגירת התוספות») no longer draws a narrower button than a long
 *           one («הוספת קבוצת תוספות»).
 * Does NOT: style the actions. Pass ui/Button children (one shape and one
 *           height for every action, DESIGN.md «Shapes»). A note that is not
 *           an action (a cap line) goes outside the row, or it becomes a
 *           column of its own. In a flex or grid parent the row would be
 *           stretched; `sm:self-start sm:justify-self-start` keep it as wide
 *           as its widest label there too.
 *           It starts at the reading side; under centered text pass `sm:mx-auto`.
 * Why:      grid + `1fr` columns + `w-fit` sizes every column to the widest
 *           item's content, with no fixed width to fall out of date when the
 *           copy changes. `min-content` is the floor: with a plain `1fr` (floor
 *           0) a table cell beside a long title squeezed the buttons under
 *           their own words, which ran over each other (200% text, MEH-4883). Not `inline-grid`: that put the row on the same line
 *           as a text button before it, with no gap (special hours, MEH-4467).
 *           In a table cell (from `md`, where the rows stop being cards) the row
 *           also holds its own width: `auto-cols-fr` lets a column shrink to
 *           nothing, so a table with many columns cut the labels (admin
 *           experiences at 1024). The table's box scrolls sideways instead.
 * Related:  components/dashboard/options/OptionGroupsPanel.jsx,
 *           components/ProductOrganizer.jsx
 * History:  MEH-4606 (creation, from Sapir's 11/12 screenshot of the add-ons
 *           panel; then every save/cancel and confirm pair in the dashboard).
 *
 * @example
 * <ActionRow>
 *   <Button variant="outlined" size="sm">הוספה</Button>
 *   <Button variant="outlined" size="sm">סגירה</Button>
 * </ActionRow>
 */

/**
 * @param {{ children: import("react").ReactNode, className?: string } & import("react").HTMLAttributes<HTMLDivElement>} props
 */
export default function ActionRow({ children, className = "", ...rest }) {
  return (
    <div
      data-action-row=""
      className={`grid grid-cols-1 gap-2 sm:w-fit sm:grid-cols-none sm:grid-flow-col sm:auto-cols-[minmax(min-content,1fr)] sm:gap-3 sm:self-start sm:justify-self-start md:[td>&]:min-w-max ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
