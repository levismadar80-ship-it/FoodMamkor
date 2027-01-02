// @ts-check
/**
 * Module:   Dot
 * Purpose:  The small round mark with nothing in it: «something new», the bullet
 *           of a short list. Two sizes, two colours; the ink one takes the text
 *           colour around it.
 * Does NOT: carry a number (a count is StatePill) or a picture (ui/IconCircle).
 *           Hidden from a screen reader, for the words beside it speak; a dot that
 *           stands alone passes role="img" and an aria-label, and is heard.
 * History:  MEH-4821 (creation: eleven dots, five sizes).
 *
 * @example <Dot className="text-accent" tone="ink" />
 */
const TONE = { brand: "bg-primary", ink: "bg-current" };
const SIZE = { sm: "h-1.5 w-1.5", md: "h-2 w-2" };

/** @param {{ tone?: keyof typeof TONE, size?: keyof typeof SIZE, className?: string, [key: string]: unknown }} props */
export default function Dot({ tone = "brand", size = "md", className = "", ...rest }) {
  return <span aria-hidden={rest["aria-label"] ? undefined : "true"} className={`inline-block shrink-0 rounded-full ${SIZE[size]} ${TONE[tone]}${className ? ` ${className}` : ""}`} {...rest} />;
}
