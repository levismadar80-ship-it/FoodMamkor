// @ts-check
import DraftPreviewClient from "../../draft-preview/[token]/DraftPreviewClient";
import { draftPreviewMetadata } from "../../draft-preview/[token]/draft-preview-metadata";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * Route:    /v/<code>
 * Purpose:  The SHORT draft-preview link (MEH-3896): mehamakor.co.il/v/<12
 *           characters> instead of /draft-preview/<~250-character JWT>, which
 *           read like phishing in a WhatsApp message. Same page, same client.
 * Touches:  nothing itself — DraftPreviewClient reads GET /producer-preview/<code>.
 *           MEH-4370: its box links to /c/<the same code>, which claims.
 * Does NOT: decide anything: the backend resolves the code (services/share_links.py)
 *           and answers the same 404 for an unknown, expired or claim code.
 *           /draft-preview/<jwt> stays for the links sent before MEH-3896.
 */

// Per request, never cached: the HTML carries the code as a prop.

// The same noindex / no-referrer metadata as /draft-preview, and with a
// working code the link card names the business (MEH-4376).
export async function generateMetadata({ params }) {
  return draftPreviewMetadata(params);
}

export default async function ShortDraftPreviewPage({ params }) {
  const { token } = await params;
  return <DraftPreviewClient token={token} />;
}
