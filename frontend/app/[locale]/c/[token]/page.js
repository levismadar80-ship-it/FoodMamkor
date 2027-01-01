// @ts-check
import OwnerLinkClient from "../../claim/OwnerLinkClient";
import { claimMetadata } from "../../claim/claim-metadata";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * Route:    /c/<code>
 * Purpose:  The SHORT owner-claim link (MEH-3896): mehamakor.co.il/c/<12
 *           characters> instead of /claim/<JWT>. Same flow as claim/[token]:
 *           OwnerLinkClient stashes the code in this tab and swaps the address to
 *           /claim at once, so login, register and analytics never carry it.
 * Does NOT: resolve the code — the backend does (services/share_links.py).
 *           /claim/<jwt> stays for the links sent before MEH-3896.
 */

// Per request, never cached: the HTML carries the code as a prop.
export async function generateMetadata({ params }) {
  return claimMetadata(params);
}

export default async function ShortClaimPage({ params }) {
  const { token } = await params;
  return <OwnerLinkClient tokenFromPath={token} />;
}
