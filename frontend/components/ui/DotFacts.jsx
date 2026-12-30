// @ts-check
/**
 * Module:   DotFacts
 * Purpose:  Short facts in one line with « · » between them, where a wrap never
 *           leaves a dot alone at the start of a row (Sapir 29/12/2026). Each
 *           fact draws the dot before it in its own 12px; the box pulls the row
 *           back by the same 12px and clips, so a row's first dot is cut off.
 *           Clipped 4px outside the text, so a focus ring is still whole.
 *           The text content stays «א · ב».
 * Related:  docs/DESIGN.md («Facts joined by « · »»).
 */
import { Children } from "react";

/**
 * @param {{ facts: import("react").ReactNode[], as?: import("react").ElementType, className?: string, [key: string]: unknown }} props
 *   `facts`: empty ones are left out; none at all renders nothing.
 */
export default function DotFacts({ facts, as: Tag = "p", className = "", ...rest }) {
  const shown = Children.toArray(facts).filter(Boolean);
  if (shown.length === 0) return null;
  return (
    <Tag className={`-mx-1 overflow-x-clip px-1 ${className}`.trim()} {...rest}>
      <span className="-ms-3 flex flex-wrap">
        {shown.map((fact, i) => (
          <span key={i} className="relative min-w-0 ps-3">
            {i > 0 && <span aria-hidden="true" className="absolute start-0 w-3 text-center">{" · "}</span>}
            {fact}
          </span>
        ))}
      </span>
    </Tag>
  );
}
