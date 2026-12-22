// @ts-check
/**
 * Purpose: One titled section inside a filter sheet.
 */
import Heading from "@/components/ui/Heading";

/** A shared heading and rhythm for optional sections inside filter sheets. */
export default function FilterSheetSection({ title, children }) {
  return (
    <section className="space-y-2 py-2">
      {title && <Heading level={3} size={4} variant="sans" className="!text-sm !font-medium">{title}</Heading>}
      {children}
    </section>
  );
}
