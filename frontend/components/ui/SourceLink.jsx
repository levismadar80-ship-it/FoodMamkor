// @ts-check
/**
 * SourceLink — one short line that links an outside fact to where it comes
 * from (MEH-4459). Opens in a new tab; the visible label says whose page it
 * is. URLs live in lib/outside-sources.js.
 */
import Link from "@/components/ui/Link";

/**
 * @param {{ href: string, children: import("react").ReactNode, className?: string, testId?: string }} props
 */
export default function SourceLink({ href, children, className = "", testId }) {
  return (
    <Link
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`text-sm font-semibold ${className}`}
      data-testid={testId}
    >
      {children}
    </Link>
  );
}
