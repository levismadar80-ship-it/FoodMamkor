// @ts-check
/**
 * Module:   Notice
 * Purpose:  The one tinted box that tells something about the screen: words
 *           in the text colour, and only the ground and the icon take a colour.
 *             tone="info" (default) green · tone="warning" something to act on
 *           Two facts for one moment go in one Notice, a <NoticeLine> each,
 *           not in two boxes one under the other.
 * Does NOT: report that an action failed or succeeded (InlineMessage does),
 *           or draw a card with a form in it.
 * Related:  components/ui/PreviewBanner.jsx (this box with the eye) ·
 *           app/[locale]/register/producer/RegisterProducerClient.jsx ·
 *           components/MapBottomSheet.jsx
 * History:  30/12/2026 (creation): two copies in the joining form had
 *           different colours and stood one under the other (MEH-4467).
 */

import { forwardRef } from "react";
import { uiNames } from "@/components/ui/UiNames";

const TONE = {
  info: { box: "bg-green-50 border border-primary/30", icon: "text-primary" },
  warning: { box: "bg-warning-50 border border-warning-200", icon: "text-warning-800" },
};

/**
 * className: layout only, the outer spacing.
 * @type {import("react").ForwardRefExoticComponent<{ as?: any, tone?: "info" | "warning", icon?: import("react").ComponentType<any>, className?: string, children?: import("react").ReactNode, [key: string]: any }>}
 */
const Notice = forwardRef(/** @param {{ [key: string]: any, tone?: "info" | "warning" }} props @param {any} ref */ function Notice({ as: Tag = "div", tone = "info", icon: Icon, className = "", children, ...rest }, ref) {
  const look = TONE[tone];
  const Words = Tag === "div" ? "div" : "span";
  return (
    <Tag
      {...rest}
      ref={ref}
      className={`flex items-start gap-2 ${look.box} rounded-md px-4 py-3 text-sm text-text text-start ${className}`.trim()}
    >
      {Icon && <Icon size={18} aria-hidden="true" className={`shrink-0 mt-0.5 ${look.icon}`} />}
      <Words className="min-w-0 flex-1">{uiNames(children)}</Words>
    </Tag>
  );
});

export default Notice;

/** One fact in a Notice that holds more than one. @param {{ className?: string, children?: import("react").ReactNode, [key: string]: any }} props */
export function NoticeLine({ className = "", children, ...rest }) {
  return <span {...rest} className={`block ${className}`.trim()}>{uiNames(children)}</span>;
}
