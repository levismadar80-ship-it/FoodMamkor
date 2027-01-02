// @ts-check
/**
 * Module:   Box
 * Purpose:  A box inside a screen that is not the white panel of ui/Card: a row
 *           of a list, a tinted area, a frame around a picture or a group. One
 *           owner for its ground, its line and its corner; about 200 places
 *           wrote them by hand, so a change of the cream or of a corner had to
 *           find each one.
 * Does NOT: pad or lay out (className does), navigate, or say a message:
 *           ui/Notice and ui/InlineMessage do. The padded white panel with a
 *           large corner is ui/Card.
 * Related:  scripts/codemods/box.mjs (moves a hand-drawn one here),
 *           scripts/qa/drawn-by-hand.mjs (counts what is left).
 * History:  MEH-4821 (creation).
 *
 * tone   : line (a frame, no ground) | white | cream | sand, each with a frame,
 *          or `bare` for the ground alone; tint is the one that stands out (a
 *          suggestion, what was filled in for you), gold is the team's word
 * corner : row 12px, default · card 16px · field 8px (DESIGN.md «One radius per surface kind»)
 *
 * @example
 * <Box as="li" tone="white" className="flex items-center gap-3 p-3">…</Box>
 */
import { forwardRef } from "react";

const GROUND = { line: "", white: "bg-surface", cream: "bg-background", sand: "bg-background-alt", green: "bg-green-50", tint: "bg-primary/5", gold: "bg-accent/10" };
const LINE = { tint: "border-primary/30", gold: "border-accent/30" };
const CORNER = { row: "rounded-md", card: "rounded-lg", field: "rounded-sm" };

/** @type {import("react").ForwardRefExoticComponent<{ as?: import("react").ElementType, tone?: keyof typeof GROUND, corner?: keyof typeof CORNER, bare?: boolean, className?: string, children?: import("react").ReactNode, [key: string]: unknown }>} */
const Box = forwardRef(/** @param {any} props @param {any} ref */ function Box({ as: Tag = "div", tone = "line", corner = "row", bare = false, className = "", ...rest }, ref) {
  const look = [bare ? "" : `border ${LINE[/** @type {keyof typeof LINE} */ (tone)] ?? "border-border"}`, GROUND[/** @type {keyof typeof GROUND} */ (tone)], CORNER[/** @type {keyof typeof CORNER} */ (corner)], className];
  return <Tag ref={ref} className={look.filter(Boolean).join(" ")} {...rest} />;
});

export default Box;
