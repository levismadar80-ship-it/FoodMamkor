// @ts-check
"use client";

/**
 * Module:   VideoLine
 * Purpose:  One line that names a business's video and links to it, for the
 *           people who manage it (the owner's card and the admin's edit form).
 * Does NOT: play the video (the public page's VideoChip does).
 * History:  MEH-4856 (moved out of the owner's VideoCard.jsx, MEH-339, when
 *           the admin form needed the same line).
 */

import ExternalLink from "@/components/ui/ExternalLink";

/** @param {{ video: { url: string }, label: string }} props */
export default function VideoLine({ video, label }) {
  return (
    <p className="text-sm">
      <span className="font-medium">{label}: </span>
      <ExternalLink
        href={video.url}
        newTab
        dir="ltr"
        className="tap-area inline-block text-primary text-link [overflow-wrap:anywhere]"
      >
        {video.url}
      </ExternalLink>
    </p>
  );
}
