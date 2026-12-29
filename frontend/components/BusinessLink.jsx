// @ts-check
"use client";

/**
 * Module:   BusinessLink
 * Purpose:  A link to a business page that stands in a list or a row. The page
 *           starts loading when a visitor touches, hovers or focuses the link,
 *           not when the link comes into view.
 * Touches:  router.prefetch, through lib/use-intent-prefetch.js.
 * Does NOT: build the path (lib/producer-path.js does), or style anything.
 * Why:      a plain Link loads the business page's own code as soon as it is
 *           on screen. On 29/12/2026 the row of businesses on /events cost
 *           every visitor 258 KB of script (897 → 639 KB) for a page she had
 *           not asked for, and the speed check of the live site failed for
 *           weeks (MEH-4467). ProducerCard was cured of the same in MEH-4088.
 * Related:  components/ProducerCard.jsx (the full card has a richer rule,
 *           lib/use-card-prefetch.js) · __tests__/BusinessLink.test.jsx, which
 *           fails a new plain Link to a business page (its blind spot is there).
 */

import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";

/** @param {{ href: string } & Omit<import("react").ComponentProps<typeof Link>, "href" | "prefetch" | "onPointerEnter" | "onTouchStart" | "onFocus">} props */
export default function BusinessLink({ href, ...rest }) {
  const intent = useIntentPrefetch();
  return <Link {...rest} href={href} prefetch={false} {...intent(href)} />;
}
