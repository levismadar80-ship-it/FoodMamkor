// @ts-check
/**
 * Module:   ui/RowList
 * Purpose:  Rows with a thin line between them, alone, between two lines or in
 *           a box.
 * Used by:  dashboard, admin and public lists.
 * Does NOT: pad or draw the rows. A line above one part of a card is
 *           ui/Divided. A tag it does not offer takes ui/row-list-look.js.
 * History:  MEH-4467 (28/12/2026)
 */

import { forwardRef } from "react";

import { rowListLook } from "@/components/ui/row-list-look";

const RowList = forwardRef(
  /**
   * @param {{
   *   as?: "ul" | "ol" | "div",
   *   edge?: "none" | "lines" | "box",
   *   className?: string,
   *   children?: import("react").ReactNode,
   *   [prop: string]: any,
   * }} props `className` is place and width only. The rest goes to the element.
   * @param {any} ref
   */
  function RowList({ as: Tag = "ul", edge = "none", className = "", children, ...rest }, ref) {
    return (
      <Tag {...rest} ref={ref} className={`${rowListLook(edge)} ${className}`.trim()}>
        {children}
      </Tag>
    );
  },
);

export default RowList;
