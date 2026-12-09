// @ts-check
/**
 * SourceLink — one short line that links an outside fact to where it comes
 * from (MEH-4459). Opens in a new tab; the visible label says whose page it
 * is. URLs live in lib/outside-sources.js. A screen reader also hears that
 * it opens a new window (a11y.new_window, a core namespace, so it works on every route).
 */
import { useTranslations } from "next-intl";

import Link from "@/components/ui/Link";

/**
 * @param {{ href: string, children: import("react").ReactNode, className?: string, testId?: string }} props
 */
export default function SourceLink({ href, children, className = "", testId }) {
  const t = useTranslations("a11y");
  return (
    <Link
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`text-sm font-semibold ${className}`}
      data-testid={testId}
    >
      {children}
      <span className="sr-only"> ({t("new_window")})</span>
    </Link>
  );
}
