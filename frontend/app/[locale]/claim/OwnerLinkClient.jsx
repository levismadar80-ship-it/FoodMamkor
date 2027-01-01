// @ts-check
"use client";

import {
  clearClaimToken,
  clearOwnerInviteCodeSent,
  readClaimToken,
  stashClaimToken,
} from "@/lib/claim-token";
import OwnerInviteClient from "../owner-invite/OwnerInviteClient";
import ClaimClient from "./ClaimClient";

/**
 * Module:   OwnerLinkClient
 * Purpose:  What /c/<code> and /claim open (MEH-4821: one link, one page). The
 *           page is the owner invite's; this file gives it the claim link's
 *           own address and storage.
 * Does NOT: handle a link the joined page does not take. That is ClaimClient:
 *           a /v/ preview code (it needs a WhatsApp code), a page that already
 *           has an owner, a dead link, and a signed-in account that may not
 *           take a page (an admin, or one with a business).
 * Related:  ../owner-invite/OwnerInviteClient.jsx · ./ClaimClient.jsx ·
 *           backend services/owner_link.py (which links the joined page takes).
 * History:  MEH-4821 (creation).
 */
const CLAIM_LINK = Object.freeze({
  address: "/claim",
  read: readClaimToken,
  stash: stashClaimToken,
  clear: () => {
    clearClaimToken();
    clearOwnerInviteCodeSent();
  },
});

/** @param {{ tokenFromPath?: string | null }} props */
export default function OwnerLinkClient({ tokenFromPath = null }) {
  return (
    <OwnerInviteClient
      tokenFromPath={tokenFromPath}
      link={CLAIM_LINK}
      otherwise={<ClaimClient tokenFromPath={tokenFromPath} />}
    />
  );
}
