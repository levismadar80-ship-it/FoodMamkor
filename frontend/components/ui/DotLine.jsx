// @ts-check
/**
 * Module:   DotLine
 * Purpose:  A line of short facts with « · » between them. Where the line
 *           breaks, the dot goes: no row starts or ends with a lone «·»
 *           (docs/DESIGN.md «Facts joined by « · »»).
 * How:      each fact draws its dot in the 12px before it, and the row starts
 *           12px early inside a clipped box, so the dot at a row's start is
 *           out of sight. The dot stays in the text, for reading and copying.
 * Does NOT: cut text (a line that no longer fits wraps); set size or colour.
 * Related:  ProducerHeader.jsx draws its two lines the same way by hand;
 *           __tests__/DotLine.test.jsx.
 * History:  MEH-4821 (creation).
 *
 * @example <DotLine className="text-sm text-fg-muted" facts={[name, city]} />
 */
/**
 * @param {{ facts: import("react").ReactNode[], lead?: import("react").ReactNode, as?: any, className?: string, rowClassName?: string, [key: string]: any }} props
 *   `facts`: empty ones are left out. `lead`: an icon before the first fact.
 *   `rowClassName`: spacing between rows (`gap-y-*`).
 */
export default function DotLine({ facts, lead = null, as: Tag = "p", className = "", rowClassName = "", ...rest }) {
  const shown = facts.filter(Boolean);
  if (shown.length === 0) return null;
  return (
    <Tag className={className} {...rest}>
      {/* Its own box: a clip on the Tag would show the dot inside its padding. */}
      <span className="block min-w-0 overflow-x-clip">
        <span className={`-ms-3 flex flex-wrap items-center ${rowClassName}`.trim()}>
          {lead && <span className="-me-1.5 ps-3">{lead}</span>}
          {shown.map((fact, i) => (
            <span key={i} className="relative min-w-0 ps-3">
              {i > 0 && <span className="absolute start-0 w-3 text-center">{" · "}</span>}
              {fact}
            </span>
          ))}
        </span>
      </span>
    </Tag>
  );
}
