// @ts-check
/**
 * Module:   ArrowLink
 * Purpose:  A link that leads on, with its arrow: «לכל בתי העסק ←». The arrow is
 *           the cue, so it has no underline (DESIGN.md MEH-2831; Sapir 29/12/2026).
 * Related:  `.text-link` (app/globals.css): a link with no arrow
 * History:  MEH-4821 (creation, 2/1/2027).
 */
import { ArrowLeft } from "@phosphor-icons/react/dist/ssr";
import { Link } from "@/i18n/navigation";

/** The look, for a link of its own kind (BusinessCtaLink). */
export const ARROW_LINK = "inline-flex min-h-touch items-center gap-1 rounded font-medium text-primary transition hover:text-primary-dark focus-ring";

/** @param {{ children: import("react").ReactNode, className?: string } & import("react").ComponentProps<typeof Link>} props */
export default function ArrowLink({ children, className = "text-sm", ...rest }) {
  return (
    <Link {...rest} className={`${ARROW_LINK} ${className}`}>
      {children}
      <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
    </Link>
  );
}
