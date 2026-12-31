// @ts-check
/**
 * Module:   Divided
 * Purpose:  A part of a card or a page that starts under a thin line. The line's
 *           colour and the space under it are here (52 screens each chose
 *           theirs, from 8 to 32px); the margin above it is the screen's.
 * Used by:  forms, the dashboard, order and admin cards.
 * Does NOT: separate the rows of a list: that is `ui/RowList`.
 * History:  MEH-4467 (creation, 28/12/2026).
 *
 * @param {{
 *   as?: "div" | "section" | "p" | "ul" | "footer",
 *   size?: "md" | "lg",
 *   className?: string,
 *   children?: import("react").ReactNode,
 *   [prop: string]: any,
 * }} props `size="lg"`: between two sections of a page, not inside a card.
 */
export default function Divided({ as: Tag = "div", size = "md", className = "", children, ...rest }) {
  return (
    <Tag {...rest} className={`border-t border-border ${size === "lg" ? "pt-6" : "pt-4"} ${className}`.trim()}>
      {children}
    </Tag>
  );
}
