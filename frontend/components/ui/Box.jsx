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
 * press  : the whole box is a button or a link (`as={Pressable}`, `as={Link}`)
 * corner : row 12px, default · card 16px · field 8px (DESIGN.md «One radius per surface kind»)
 *
 * @example
 * <Box as="li" tone="white" className="flex items-center gap-3 p-3">…</Box>
 */
import { forwardRef } from "react";
import { surfaceLook } from "./surface-look";

/** A box that is itself a button or a link: one answer to the pointer and to the keyboard. */
const PRESS = "min-h-touch text-start transition-colors duration-fast ease-quart hover:border-primary focus-ring disabled:opacity-50";

/** @type {import("react").ForwardRefExoticComponent<{ as?: import("react").ElementType, tone?: import("./surface-look").SurfaceTone, corner?: import("./surface-look").SurfaceCorner, line?: import("./surface-look").SurfaceLine, bare?: boolean, press?: boolean, className?: string, children?: import("react").ReactNode, [key: string]: unknown }>} */
const Box = forwardRef(/** @param {any} props @param {any} ref */ function Box({ as: Tag = "div", tone = "line", corner = "row", line, bare = false, press = false, className = "", ...rest }, ref) {
  const look = [surfaceLook(tone, corner, bare ? "none" : line), press ? PRESS : "", className];
  return <Tag ref={ref} className={look.filter(Boolean).join(" ")} {...rest} />;
});

export default Box;
