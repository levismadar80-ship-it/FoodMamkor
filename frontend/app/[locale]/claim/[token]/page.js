// @ts-check
import OwnerLinkClient from "../OwnerLinkClient";
import { claimMetadata } from "../claim-metadata";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-2324: the link the admin sends (producer_claim.py create_claim_link).
// The client stashes the token and replaces this address with /claim at once.

// Rendered per request, never cached: the HTML carries the token as a prop,
// and the layout's `revalidate` would otherwise let one render sit in the
// cache for an hour, with one entry per random token.
export async function generateMetadata({ params }) {
  return claimMetadata(params);
}

export default async function ClaimTokenPage({ params }) {
  const { token } = await params;
  return <OwnerLinkClient tokenFromPath={token} />;
}
