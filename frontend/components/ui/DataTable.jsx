// @ts-check
/**
 * Module:   ui/DataTable
 * Purpose:  The one look of a data table: the box, the column names, the space
 *           in each cell, the line between rows and the row under the mouse.
 *           A page passes the column names and its rows, and styles neither.
 * Does NOT: sort, page or fetch (the page numbers are admin/AdminPaged), own
 *           what a cell holds, or draw a comparison of us and others or a
 *           calendar grid (ui/DateCalendar). Phones: the row-to-card rule is
 *           globals.css `.table-stack`, on by itself under the admin shell; the
 *           page gives each cell its `data-label`.
 * Related:  app/globals.css «.table-stack» · __tests__/AdminTablesStackGuard ·
 *           eslint-rules/design-system.mjs `no-html-table` · docs/DESIGN.md
 *           «Tables».
 * History:  creation, 14 admin tables with four head colours and four cell
 *           spacings (Refs MEH-4467).
 */

const BOX = "rounded-md border border-border bg-surface";

/** For the one table that draws its own rows on a phone (AdminProducersTable). */
export const TABLE_HEAD = "bg-background text-fg-muted";
export const TABLE_HEAD_CELL = "px-4 py-3 text-start font-medium";
export const TABLE_ROW = "border-t border-border lg:hover:bg-text/[0.03]";

// Set from the table, so a page's cells need no classes for it. Only from lg:
// below it `.table-stack` lays the cells out. A `colspan` cell (loading, empty,
// error, an opened row) keeps its own space. The mouse shade is a see-through
// layer on the cells, so a row that is tinted for a reason stays tinted.
const ROWS = [
  "[&>tbody>tr]:border-t [&>tbody>tr]:border-border",
  // lg to xl: the sidebar leaves 720px, so seven columns need the tighter sides.
  "lg:[&>thead>tr>th]:px-2 xl:[&>thead>tr>th]:px-4",
  "lg:[&>tbody>tr>td:not([colspan])]:px-2 xl:[&>tbody>tr>td:not([colspan])]:px-4 lg:[&>tbody>tr>td:not([colspan])]:py-3",
  "lg:[@media(hover:hover)]:[&>tbody>tr:hover>td:not([colspan])]:bg-text/[0.03]",
].join(" ");

/**
 * @param {{
 *   columns: import("react").ReactNode[],
 *   compact?: boolean,
 *   framed?: boolean,
 *   className?: string,
 *   children: import("react").ReactNode,
 * }} props
 *   `columns` the column names in order; a falsy one is left out, so a column
 *   can depend on a filter. `compact` two lines per row on a phone, for long
 *   lists. `framed={false}` for a table already inside a box. `children` is
 *   the `<tbody>`.
 */
export default function DataTable({ columns, compact = false, framed = true, className = "", children }) {
  return (
    <div className={`overflow-x-auto ${framed ? BOX : ""}`}>
      <table className={`w-full text-sm ${compact ? "table-stack--compact" : ""} ${ROWS} ${className}`}>
        <thead className={TABLE_HEAD}>
          <tr>
            {columns.filter(Boolean).map((column, i) => (
              <th key={i} scope="col" className={TABLE_HEAD_CELL}>{column}</th>
            ))}
          </tr>
        </thead>
        {children}
      </table>
    </div>
  );
}
