// @ts-check
import ClaimClient from "./ClaimClient";
import { claimMetadata } from "./claim-metadata";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-2324: the owner lands here after /claim/[token] has moved the token into
// sessionStorage, and comes back here from /login and /register. The address
// never carries the token from this point on.
export async function generateMetadata({ params }) {
  return claimMetadata(params);
}

export default function ClaimPage() {
  return <ClaimClient />;
}
