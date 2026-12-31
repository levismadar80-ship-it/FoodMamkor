// @ts-check
/**
 * Module:   ui/OpenCaret
 * Purpose:  The caret at the end of a text button that opens a part right
 *           under it. Green words alone do not say that they can be pressed
 *           (30/12/2026, the group-buy card).
 * Does NOT: open anything or carry aria: the button holds `aria-expanded`. A
 *           whole row that opens is ui/DisclosureRow, which has its own caret.
 * Related:  components/ui/Button.jsx (`trailingIcon`)
 */
import { CaretDown } from "@phosphor-icons/react/ssr";

/** @param {{ open: boolean }} props */
export default function OpenCaret({ open }) {
  return <CaretDown size={16} aria-hidden="true" className={`transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />;
}
