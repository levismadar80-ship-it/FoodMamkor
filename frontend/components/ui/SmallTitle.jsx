// @ts-check
/**
 * Module:   SmallTitle
 * Purpose:  The small strong line that names what stands under it: a group of
 *           fields, a list, a row. One size, one weight, one ink (81 screens
 *           wrote it by hand, in two weights).
 * Used by:  forms, the dashboard, the admin screens.
 * Does NOT: make a heading for a screen reader unless `as="h3"` / `"h4"` says
 *           so. A section's title is `ui/SectionHeading` or `ui/Heading`; a
 *           field of ui/ draws its own label.
 * Related:  ui/Heading.jsx, ui/field.jsx.
 * History:  MEH-4467 (creation, 28/12/2026).
 *
 * @param {{
 *   as?: "p" | "span" | "div" | "legend" | "label" | "h2" | "h3" | "h4",
 *   className?: string,
 *   children?: import("react").ReactNode,
 *   [prop: string]: any,
 * }} props `className` is place only: margin, width, `block`, `truncate`.
 */
export default function SmallTitle({ as: Tag = "p", className = "", children, ...rest }) {
  return (
    <Tag {...rest} className={`text-sm font-semibold text-text ${className}`.trim()}>
      {children}
    </Tag>
  );
}
