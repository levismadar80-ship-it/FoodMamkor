// @ts-check
/**
 * Module:   Dot
 * Purpose:  The small round mark with nothing in it: «something new», the bullet
 *           of a short list. Two sizes, two colours; the ink one takes the text
 *           colour around it.
 * Does NOT: carry a number (a count is StatePill) or a picture (ui/IconCircle).
 *           The mark alone says nothing to a screen reader: the words beside it do.
 * History:  MEH-4821 (creation: eleven dots, five sizes).
 *
 * @example <Dot className="text-accent" tone="ink" />
 */
const TONE = { brand: "bg-primary", ink: "bg-current" };
const SIZE = { sm: "h-1.5 w-1.5", md: "h-2 w-2" };

/** @param {{ tone?: keyof typeof TONE, size?: keyof typeof SIZE, className?: string, [key: string]: unknown }} props */
export default function Dot({ tone = "brand", size = "md", className = "", ...rest }) {
  return <span aria-hidden="true" className={`inline-block shrink-0 rounded-full ${SIZE[size]} ${TONE[tone]}${className ? ` ${className}` : ""}`} {...rest} />;
}
