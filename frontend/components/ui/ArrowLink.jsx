// @ts-check
/**
 * Module:   ui/ArrowLink
 * Purpose:  The one «go on to another page» link: green words with a small
 *           arrow after them, no line at rest, a line on hover and on keyboard
 *           focus (Sapir 28/12/2026, MEH-4467). The look is forced: a screen
 *           gives the words, the address and the place around it.
 * Does NOT: take a size, a colour or an icon. The arrow is drawn here, never
 *           written in the words («←»: __tests__/ArrowLink.test.jsx). A link
 *           with words only is ui/Link; a filled or outlined one is ui/Button.
 * Related:  ui/link-look.js (when a link has a line) · ESLint
 *           `design-system/no-line-beside-icon`.
 *
 * `as` swaps the element for a link that decides its own address
 * (BusinessCtaLink, ExternalLink). `className` sets place only.
 *
 * @example
 * <ArrowLink href="/season">{t("all_link")}</ArrowLink>
 */
import { ArrowLeft } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import { linkLook } from "./link-look";

/** @param {{ as?: import("react").ElementType, className?: string, children: import("react").ReactNode } & Record<string, any>} props */
export default function ArrowLink({ as: Tag = Link, className = "", children, ...rest }) {
  return (
    <Tag className={`${linkLook()} inline-flex items-center gap-1 min-h-touch rounded-sm text-sm font-semibold ${className}`.trim()} {...rest}>
      {children}
      <ArrowLeft size={16} aria-hidden="true" className="shrink-0 ltr:rotate-180" />
    </Tag>
  );
}
