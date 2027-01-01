// @ts-check
/**
 * Module:   ProductTrigger
 * Purpose:  The pressable part of a product in a list: a button that opens its
 *           window on the business page, or, from another page, a real link to
 *           that window (it can be opened in a new tab and read by search).
 * Related:  producer/[id]/components/ProductListRow.jsx · ProductPhotoGrid.jsx
 */
import { Link } from "@/i18n/navigation";
import Pressable from "@/components/ui/Pressable";

/** @param {{ href?: string, onClick?: () => void, children: import("react").ReactNode, [key: string]: any }} props */
export default function ProductTrigger({ href, onClick, children, ...rest }) {
  if (href) return <Link href={href} {...rest}>{children}</Link>;
  return <Pressable onClick={onClick} {...rest}>{children}</Pressable>;
}
