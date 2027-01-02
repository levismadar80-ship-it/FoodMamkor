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
  "flex w-full min-h-[52px] items-center gap-3 py-2 text-start text-base font-medium hover:bg-background transition-colors duration-fast ease-quart motion-reduce:transition-none [&>svg]:shrink-0";

// In a card that clips its corners the row reaches the edges, and its ring is
// drawn inside, where the card does not cut it.
const PLACE = {
  list: "rounded-md px-1 focus-ring",
  card: "px-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
};

// The ink is chosen, not added: `text-text` is emitted after `text-error` in
// the compiled CSS and would win over it.
const INK = { default: "text-text [&>svg]:text-primary", danger: "text-error" };

/** The same look for a row another component draws (LanguageToggle, ThemePicker).
 * @param {keyof typeof INK} [tone] @param {keyof typeof PLACE} [place] */
export function menuRowLook(tone = "default", place = "list") {
  return `${BASE} ${PLACE[place]} ${INK[tone]}`;
}

/** @param {{ children: import("react").ReactNode, className?: string }} props */
export function MenuList({ children, className = "" }) {
  return <ul className={`list-none m-0 p-0 divide-y divide-border ${className}`.trim()}>{children}</ul>;
}

/**
 * @param {{
 *   icon?: import("react").ReactNode,
 *   children: import("react").ReactNode,
 *   sub?: import("react").ReactNode,
 *   count?: import("react").ReactNode,
 *   href?: string,
 *   as?: import("react").ElementType,
 *   tone?: keyof typeof INK,
 *   place?: keyof typeof PLACE,
 *   caret?: boolean,
 *   onClick?: import("react").MouseEventHandler<any>,
 * } & Record<string, any>} props
 *   `as`: a link of its own kind (JoinLink). `sub`: the quiet line under the name.
 *   `caret`: for a button that opens the next screen; a link always has one.
 */
export default function MenuRow({ icon = null, children, sub = null, count = null, href, as, tone = "default", place = "list", caret = Boolean(href), ...rest }) {
  const Row = as ?? (href ? Link : Pressable);
  return (
    <Row {...(href ? { href } : {})} {...rest} className={menuRowLook(tone, place)}>
      {icon}
      <span className="min-w-0 flex-1">
        {children}
        {sub && <span className="block text-sm font-normal text-fg-muted">{sub}</span>}
      </span>
      {count}
      {/* Forward: left in Hebrew, turned in English (rtl.md, directional icons). */}
      {caret && <CaretLeft size={18} aria-hidden="true" className="!text-fg-muted ltr:rotate-180" />}
    </Row>
  );
}
