// @ts-check
import StaffInviteClient from "../StaffInviteClient";
import { staffInviteMetadata } from "../staff-invite-metadata";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-3526: the link the invite email carries (producer_staff.py). The client
// stashes the token and replaces this address with /staff-invite at once.
// Rendered per request, never cached: the HTML carries the token as a prop
// (same reason as owner-invite/[token]/page.js).

export async function generateMetadata({ params }) {
  return staffInviteMetadata(params);
}

export default async function StaffInviteTokenPage({ params }) {
  const { token } = await params;
  return <StaffInviteClient tokenFromPath={token} />;
}
