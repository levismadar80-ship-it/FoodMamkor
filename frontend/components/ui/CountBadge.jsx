// @ts-check
/**
 * Module:   CountBadge
 * Purpose:  How many wait: the number on the cart, on a menu line, beside a list's name.
 * Does NOT: write the words of a screen reader: give the number's meaning as an
 *           `aria-label` on what holds it, or mark it aria-hidden. A word in a
 *           pill is ui/StatePill.
 * History:  MEH-4821 (creation: ten numbers, four sizes).
 *
 * tone: brand (green) | warning (work that waits for the team) | quiet (nothing waits)
 * The two numbers on a cart are drawn to the size of their icon (HeaderCartLink, BottomNavCart).
 *
 * @example <CountBadge tone="warning">{waiting}</CountBadge>
 */
const TONE = { brand: "bg-primary text-white", warning: "bg-warning-200 text-warning-900", quiet: "bg-background-alt text-fg-muted" };

/** @param {{ tone?: keyof typeof TONE, className?: string, children?: import("react").ReactNode, [key: string]: unknown }} props */
export default function CountBadge({ tone = "brand", className = "", children, ...rest }) {
  return <span className={`numeric inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold leading-none ${TONE[tone]}${className ? ` ${className}` : ""}`} {...rest}>{children}</span>;
}
