// @ts-check

/**
 * Module:   Breadcrumb
 * Purpose:  The place where a page states where it sits on the site (`items`).
 *           It draws nothing today.
 * Does NOT: draw «בית › … › page» (Sapir 13/12: the trail repeated the header,
 *           the nav and the h1), and does not draw a «→ חזרה» button (Sapir
 *           15/12, MEH-3080, from her preview: no generic back button on any
 *           page; the browser's Back and the site navigation do that, and the
 *           scroll and filter return logic is unchanged). Search engines read
 *           the path from the BreadcrumbList JSON-LD (lib/seo.js).
 * History:  MEH-2989 / MEH-3019 (phone: back instead of the trail); 13/12 the
 *           trail went on desktop too; 15/12 the back button went everywhere.
 *
 * `phoneBack` is still accepted so callers need no change; it has no effect.
 *
 * @param {{ items?: { href?: string, label: string }[], className?: string, phoneBack?: boolean }} _props
 */
export default function Breadcrumb(_props) {
  return null;
}
