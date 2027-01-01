// @ts-check
"use client";
/**
 * Module:   AvatarPhoto
 * Purpose:  The picture inside <Avatar>. When it does not load (a Google
 *           profile photo whose address expired, a deleted file) it gives way
 *           to `children`, the person's initial, so nobody sees the browser's
 *           broken-image mark in the header or the bottom bar.
 * Does NOT: draw the circle or choose the letter: ui/Avatar.jsx does, and stays
 *           a server-safe module (organizers/[slug]/page.js calls its
 *           avatarInitial on the server), which is why this part is apart.
 * Related:  components/ui/Avatar.jsx, components/ui/ProductThumb.jsx (the same
 *           idea for a product photo)
 * History:  MEH-4821 (sweep of the shared parts, 31/12/2026)
 */

import { useCallback, useState } from "react";

/**
 * @param {{ src: string, children?: import("react").ReactNode } & import("react").ImgHTMLAttributes<HTMLImageElement>} props
 */
export default function AvatarPhoto({ src, children = null, ...img }) {
  // The address that failed, not a yes/no: a new photo gets its own try.
  const [failedSrc, setFailedSrc] = useState(/** @type {string | null} */ (null));
  // A photo in the server's HTML can fail before React listens for `error`.
  const check = useCallback(
    (/** @type {HTMLImageElement | null} */ el) => {
      if (el?.complete && el.naturalWidth === 0 && el.getAttribute("src") === src) setFailedSrc(src);
    },
    [src],
  );
  if (failedSrc === src) return children;
  // raw img: OAuth provider avatar, see ui/Avatar.jsx.
  // eslint-disable-next-line @next/next/no-img-element -- Cloudinary sizes the avatar already, and an OAuth photo's host is not in next.config.js
  return <img {...img} ref={check} src={src} alt="" onError={() => setFailedSrc(src)} />;
}
