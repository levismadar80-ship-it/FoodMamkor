// @ts-check
"use client";
/**
 * Module:   RescueNotice
 * Purpose:  One message on the surprise bags screen at most, drawn inside the
 *           box it belongs to (MEH-2730: a refused publish used to show under
 *           the code box and read as a failed handover).
 * Does NOT: hold the message. RescueTab owns `notice`; each box passes its own
 *           name (`at`) and, where boxes repeat, the bag's id.
 * History:  MEH-4480 (taken out of RescueTab.jsx).
 */
import { forwardRef } from "react";
import InlineMessage from "@/components/ui/InlineMessage";

/** @typedef {{ at: string, id?: string, text: string, error: boolean } | null} Notice */
/** @typedef {{ notice: Notice, at: string, id?: string }} Props */

/** @type {import("react").ForwardRefExoticComponent<Props & import("react").RefAttributes<HTMLElement>>} */
const RescueNotice = forwardRef(function RescueNotice(/** @type {Props} */ { notice, at, id }, ref) {
  if (notice?.at !== at || notice.id !== id) return null;
  return (
    <InlineMessage ref={ref} tabIndex={-1} tone={notice.error ? "error" : "success"} data-testid="rescue-tab-notice" className="focus:outline-none">
      {notice.text}
    </InlineMessage>
  );
});

export default RescueNotice;
