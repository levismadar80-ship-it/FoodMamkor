// @ts-check
/**
 * Module:   CaptionPreview
 * Purpose:  The green box that shows a ready caption before it is copied.
 *           The site's handle closes a Hebrew line, and there the browser moves its
 *           sign to the far side («mehamakor@»), so the handle is isolated here.
 * Does NOT: change what is copied: an isolation mark inside the copied text
 *           could keep Instagram from reading the handle as a tag.
 * Related:  FeedPostCanvas.jsx · components/StoryCardCanvas.jsx
 * History:  MEH-4467 (creation; the two boxes were copies of each other)
 */
import { Fragment } from "react";
import { INSTAGRAM_HANDLE } from "@/lib/brand-profiles";
import { surfaceLook } from "@/components/ui/surface-look";

/** @param {{ text: string, className?: string, dir?: "rtl" | "ltr", "data-testid"?: string }} props */
export default function CaptionPreview({ text, className = "", dir, "data-testid": testId }) {
  return (
    <pre dir={dir} data-testid={testId} className={`${surfaceLook("green", "field", "none")} text-xs p-3 whitespace-pre-wrap [overflow-wrap:anywhere] text-text font-body-md text-start ${className}`}>
      {text.split(INSTAGRAM_HANDLE).map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <bdi dir="ltr">{INSTAGRAM_HANDLE}</bdi>}
          {part}
        </Fragment>
      ))}
    </pre>
  );
}
