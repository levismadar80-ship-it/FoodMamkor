// @ts-check
/**
 * Purpose: One titled topic inside a filter sheet: a line above it, a heading that stands out, its options.
 */
import Heading from "@/components/ui/Heading";

/** A shared heading and rhythm for every topic in a filter sheet.
 * @param {{ title?: string | null, children: import("react").ReactNode, className?: string }} props */
export default function FilterSheetSection({ title = null, children, className = "" }) {
  return (
    <section className={`mt-3 space-y-2 border-t border-border pt-3 ${className}`.trim()}>
      {title && <Heading level={3} size={4} variant="sans" className="!text-base !font-semibold !text-text">{title}</Heading>}
      {children}
    </section>
  );
}
