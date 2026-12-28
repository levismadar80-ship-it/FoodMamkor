// @ts-check
/**
 * SourceLink — one short line that links an outside fact to where it comes
 * from (MEH-4459). Opens in a new tab; the visible label says whose page it
 * is. URLs live in lib/outside-sources.js. A screen reader also hears that
 * it opens a new window (a11y.new_window, a core namespace, so it works on every route).
 */
import { useTranslations } from "next-intl";

/**
 * @param {{ href: string, children: import("react").ReactNode, className?: string, testId?: string }} props
 */
export default function SourceLink({ href, children, className = "", testId }) {
  const t = useTranslations("a11y");
  return (
    // A plain <a>: every source is an outside https page, so the locale
    // router (ui/Link → i18n/navigation) adds nothing, and a plain anchor
    // renders in any component tree, including tests that stub navigation.
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`text-sm font-semibold text-primary underline decoration-primary/35 underline-offset-[5px] hover:text-primary-dark hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${className}`}
      data-testid={testId}
    >
      {children}
      <span className="sr-only"> ({t("new_window")})</span>
    </a>
  );
}
