// @ts-check
/**
 * Module:   ui/MenuRow
 * Purpose:  The one row of a menu: an icon, its name, a count when something
 *           waits, and a caret on a row that opens a page. Every row of a menu
 *           is this row, so none of them is a framed button among lines.
 *           `MenuList` draws the line between the rows.
 * Does NOT: open anything in place (ui/DisclosureRow), stand for a choice
 *           (ui/PillChoice, FilterOption), or know where it goes: the caller
 *           passes `href` or `onClick`.
 * Related:  components/AccountSheet.jsx (first user) · ui/Dialog.jsx
 *           `mobileSheet`, the window a phone menu opens in ·
 *           docs/DESIGN.md «Menu rows».
 * History:  MEH-4821 (Sapir 2/1/2027: twelve screens drew this row by hand, at
 *           four heights).
 */
import { CaretLeft } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import Pressable from "@/components/ui/Pressable";

const BASE =
  "flex w-full min-h-[52px] items-center gap-3 rounded-md px-1 py-2 text-start text-base font-medium hover:bg-background transition-colors duration-fast ease-quart motion-reduce:transition-none focus-ring [&>svg]:shrink-0";

// The ink is chosen, not added: `text-text` is emitted after `text-error` in
// the compiled CSS and would win over it.
const INK = { default: "text-text [&>svg]:text-primary", danger: "text-error" };

/** The same look for a row another component draws (LanguageToggle, ThemePicker).
 * @param {keyof typeof INK} [tone] */
export function menuRowLook(tone = "default") {
  return `${BASE} ${INK[tone]}`;
}

/** @param {{ children: import("react").ReactNode, className?: string }} props */
export function MenuList({ children, className = "" }) {
  return <ul className={`list-none m-0 p-0 divide-y divide-border ${className}`.trim()}>{children}</ul>;
}

/**
 * @param {{
 *   icon?: import("react").ReactNode,
 *   children: import("react").ReactNode,
 *   count?: import("react").ReactNode,
 *   href?: string,
 *   as?: import("react").ElementType,
 *   tone?: keyof typeof INK,
 *   onClick?: import("react").MouseEventHandler<any>,
 * } & Record<string, any>} props `as`: a link of its own kind (JoinLink)
 */
export default function MenuRow({ icon = null, children, count = null, href, as, tone = "default", ...rest }) {
  const Row = as ?? (href ? Link : Pressable);
  return (
    <Row {...(href ? { href } : {})} {...rest} className={menuRowLook(tone)}>
      {icon}
      <span className="min-w-0 flex-1">{children}</span>
      {count}
      {href && <CaretLeft size={18} aria-hidden="true" className="!text-fg-muted ltr:rotate-180" />}
    </Row>
  );
}
