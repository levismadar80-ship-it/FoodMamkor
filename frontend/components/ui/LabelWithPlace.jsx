// @ts-check
/**
 * Module:   LabelWithPlace
 * Purpose:  The name of something a business fills in, and beside it, quietly,
 *           where customers see it («השם» · «בראש הדף»). Six cards drew it.
 * Does NOT: draw the field. `htmlFor` makes it the field's label.
 * History:  MEH-4821 (creation, 2/1/2027).
 */

/** @param {{ label: import("react").ReactNode, where: import("react").ReactNode, htmlFor?: string, id?: string }} props */
export default function LabelWithPlace({ label, where, htmlFor, id }) {
  const Name = htmlFor ? "label" : "span";
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <Name id={id} htmlFor={htmlFor} className="text-sm font-medium">{label}</Name>
      <span className="text-xs text-fg-muted">{where}</span>
    </div>
  );
}
