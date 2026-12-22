// @ts-check
import StaffInviteClient from "./StaffInviteClient";
import { staffInviteMetadata } from "./staff-invite-metadata";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-3526: the token-less address the client swaps to; the token is in this
// tab's sessionStorage (lib/claim-token.js).
export async function generateMetadata({ params }) {
  return staffInviteMetadata(params);
}

export default function StaffInvitePage() {
  return <StaffInviteClient />;
}
