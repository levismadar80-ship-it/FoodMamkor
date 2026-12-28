// @ts-check
/**
 * Module:   FieldLabel
 * Purpose:  The words over a field or a group of choices, in the one look the
 *           fields of ui/ draw for themselves. For a field that has no label
 *           prop (a city picker, a password with rules) and for a <legend>.
 * Used by:  ui/field.jsx (every ui/ field), forms with a field of their own.
 * Does NOT: mark «required» or «optional»: `ui/RequiredNote`, `ui/OptionalMark`
 *           go inside as children.
 * Related:  ui/SmallTitle.jsx (names a block, not a field).
 * History:  MEH-4467 (creation, 28/12/2026).
 *
 * @param {{
 *   as?: "label" | "legend" | "span",
 *   className?: string,
 *   children?: import("react").ReactNode,
 *   [prop: string]: any,
 * }} props `className` is place only.
 */
export default function FieldLabel({ as: Tag = "label", className = "", children, ...rest }) {
  return (
    <Tag {...rest} className={`text-sm font-medium text-text ${className}`.trim()}>
      {children}
    </Tag>
  );
}
