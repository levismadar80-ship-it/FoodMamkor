// @ts-check
/**
 * Module:   IconCircle
 * Purpose:  The round ground behind an icon, a step's number or a seed: beside a
 *           title, or large above an empty screen.
 * Does NOT: press (ui/IconButton) or hold a person's or a business's picture (ui/Avatar).
 * Related:  ui/Dot.jsx (the mark with nothing in it) · scripts/qa/drawn-by-hand.mjs
 * History:  MEH-4821 (creation: twenty circles, seven sizes).
 *
 * size: sm 36px beside text · md 44px beside a title · lg 64px above an empty screen
 *
 * @example <IconCircle size="lg" className="mb-4"><Heart size={28} aria-hidden="true" /></IconCircle>
 */
import { surfaceLook } from "./surface-look";

const TONE = {
  green: `${surfaceLook("green", "round", "none")} text-primary`,
  brand: `${surfaceLook("green", "round", "none")} text-primary-dark`,
  solid: surfaceLook("solid", "round"),
  cream: `${surfaceLook("cream", "round", "none")} text-primary`,
  sand: `${surfaceLook("sand", "round", "none")} text-text`,
};
const SIZE = { xs: "h-8 w-8", sm: "h-9 w-9", md: "size-touch", lg: "h-16 w-16" };

/** @param {{ as?: import("react").ElementType, tone?: keyof typeof TONE, size?: keyof typeof SIZE, className?: string, children?: import("react").ReactNode, [key: string]: unknown }} props */
export default function IconCircle({ as: Tag = "span", tone = "green", size = "md", className = "", children, ...rest }) {
  return <Tag className={`inline-grid shrink-0 place-items-center ${SIZE[size]} ${TONE[tone]}${className ? ` ${className}` : ""}`} {...rest}>{children}</Tag>;
}
