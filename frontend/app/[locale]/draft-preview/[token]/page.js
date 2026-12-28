// @ts-check
import DraftPreviewClient from "./DraftPreviewClient";
import { draftPreviewMetadata } from "./draft-preview-metadata";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * Route:    /draft-preview/<token>
 * Purpose:  The read-only link an admin sends a business BEFORE its page is
 *           live: the full page we prepared for it, exactly as it will look,
 *           with no account and no sign-in (MEH-3377).
 * Touches:  nothing itself — the client child reads GET /producer-preview/<token>.
 * Does NOT: change what /producer/{id} or /{slug} answer for a draft (still a
 *           real 404 to a stranger, MEH-2101), let the holder do anything (the
 *           token's scope is read-only; taking the page over is /claim), or
 *           fetch the page on the server — the payload is one unpublished
 *           business's, so it must never sit in a shared cache. Only the
 *           metadata reads it on the server, uncached (MEH-4376).
 */

// Per request, never cached: the HTML carries the token as a prop (same
// reason as claim/[token]/page.js).

// MEH-4376: noindex / no-referrer always; with a working link the WhatsApp
// card names the business and shows its main photo (draft-preview-metadata.js).
export async function generateMetadata({ params }) {
  return draftPreviewMetadata(params);
}

export default async function DraftPreviewPage({ params }) {
  const { token } = await params;
  return <DraftPreviewClient token={token} />;
}
