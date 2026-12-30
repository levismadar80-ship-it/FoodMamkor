// @ts-check
/**
 * Module:   Notice
 * Purpose:  The one green box that tells a visitor something about the screen
 *           she is on: words in the text colour, a green icon before them.
 *           Two facts for one moment go in one Notice, a <NoticeLine> each,
 *           not in two boxes one under the other.
 * Does NOT: report that an action failed or succeeded (InlineMessage does),
 *           or hold buttons.
 * Related:  components/ui/PreviewBanner.jsx (this box with the eye) ·
 *           app/[locale]/register/producer/RegisterProducerClient.jsx ·
 *           components/MapBottomSheet.jsx
 * History:  30/12/2026 (creation): two copies in the joining form had
 *           different colours and stood one under the other (MEH-4467).
 */

import { forwardRef } from "react";

/**
 * className: layout only, the outer spacing.
 * @type {import("react").ForwardRefExoticComponent<{ as?: any, icon?: import("react").ComponentType<any>, className?: string, children?: import("react").ReactNode, [key: string]: any }>}
 */
const Notice = forwardRef(/** @param {any} props @param {any} ref */ function Notice({ as: Tag = "div", icon: Icon, className = "", children, ...rest }, ref) {
  return (
    <Tag
      {...rest}
      ref={ref}
      className={`flex items-start gap-2 bg-green-50 border border-primary/30 rounded-md px-4 py-3 text-sm text-text text-start ${className}`.trim()}
    >
      {Icon && <Icon size={18} aria-hidden="true" className="shrink-0 mt-0.5 text-primary" />}
      <span>{children}</span>
    </Tag>
  );
});

export default Notice;

/** One fact in a Notice that holds more than one. @param {{ className?: string, children?: import("react").ReactNode, [key: string]: any }} props */
export function NoticeLine({ className = "", children, ...rest }) {
  return <span {...rest} className={`block ${className}`.trim()}>{children}</span>;
}
