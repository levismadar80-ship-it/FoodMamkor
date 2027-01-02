// @ts-check
/**
 * InlineMessage — a short message inside a page or form (MEH-3072).
 *
 * Module:   InlineMessage
 * Purpose:  The one look for a form-level or page-level message that appears
 *           in place: a submit error, «נשמר», a load error in a row.
 *             tone="error"   (default) role="alert", the one red: text-error
 *             tone="success" role="status", text-primary
 *             tone="info"    role="status", text-fg-muted
 *             size="sm" (default) 14px · "xs" 14px on a phone, 12px from 768px · "inherit" no size class
 *             variant="text" (default) coloured text only
 *             variant="box"  + a tinted panel (danger-50 fill, danger-200 line
 *                            for an error) — padding / radius stay the caller's
 * Does NOT: a field's own error under its input (id + aria-describedby) — that
 *           belongs to the form-field primitives (MEH-3060); a full-page error
 *           state (centred card) — that is EmptyState's job.
 * Why:      until 13/11 the site had 99 role="alert" nodes in 44 class
 *           combinations and two reds: text-error (#b3261e) and
 *           the danger-500/600/700 shades (danger-600 then read below 4.5:1 on the cream
 *           page). Guard: InlineMessageGuard.test.js.
 *
 * @example
 * {error && <InlineMessage className="mt-2">{error}</InlineMessage>}
 * <InlineMessage tone="success" size="xs">{t("saved")}</InlineMessage>
 */

import { forwardRef } from "react";
import { surfaceLook } from "./surface-look";
import { uiNames } from "@/components/ui/UiNames";

const COLOR = { error: "text-error", success: "text-primary", info: "text-fg-muted" };
const BOX = {
  error: surfaceLook("danger", "row"),
  success: surfaceLook("green", "row", "green"),
  info: surfaceLook("sand", "row"),
};
const SIZE = { sm: "text-sm", xs: "text-xs", inherit: "" };

/** @typedef {{ as?: any, tone?: "error" | "success" | "info", size?: "sm" | "xs" | "inherit", variant?: "text" | "box", className?: string, children?: import("react").ReactNode, [key: string]: any }} InlineMessageProps */

/** @type {import("react").ForwardRefExoticComponent<InlineMessageProps & import("react").RefAttributes<HTMLElement>>} */
const InlineMessage = forwardRef(function InlineMessage(/** @type {InlineMessageProps} */ {
  as: Tag = "p",
  tone = "error",
  size = "sm",
  variant = "text",
  className = "",
  children,
  ...rest
}, ref) {
  const role = tone === "error" ? "alert" : "status";
  const box = variant === "box" ? BOX[tone] : "";
  return (
    // rest first: role follows tone and cannot be overridden by a caller
    <Tag {...rest} ref={ref} role={role} className={`${SIZE[size]} ${COLOR[tone]} ${box} ${className}`.replace(/\s+/g, " ").trim()}>
      {uiNames(children)}
    </Tag>
  );
});

export default InlineMessage;

// The stories draw every key, so a new look shows up there by itself.
export { COLOR as MESSAGE_TONES, SIZE as MESSAGE_SIZES };
