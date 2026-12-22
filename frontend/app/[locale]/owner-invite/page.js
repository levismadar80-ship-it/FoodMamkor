// @ts-check
import OwnerInviteClient from "./OwnerInviteClient";
import { ownerInviteMetadata } from "./owner-invite-metadata";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-2974: the owner lands here once /owner-invite/[token] has moved the
// token into sessionStorage. The address never carries it from this point on.
export async function generateMetadata({ params }) {
  return ownerInviteMetadata(params);
}

export default function OwnerInvitePage() {
  return <OwnerInviteClient />;
}
