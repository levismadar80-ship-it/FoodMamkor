// @ts-check
/**
 * Module:   AccountLinkPanel
 * Purpose:  ONE place on the admin edit page to hand a business to its owner,
 *           under one name, «הקישור לשיוך החשבון». It picks the mechanism by
 *           the page's state, so the admin never has to choose between two
 *           links (MEH-4273: senders kept sending the wrong one, 04/12).
 * Touches:  nothing itself — the two panels it renders do:
 *           draft, no owner        → ClaimLinkPanel  (POST …/claim-link, /c/)
 *           approved / hidden      → OwnerInvitePanel (POST …/owner-invite;
 *                                    it shows «יש בעלים» itself once owned)
 *           draft that has an owner → «יש בעלים», no button, nothing minted.
 * Does NOT: merge the two server mechanisms. They stay separate on purpose —
 *           different precondition, different token (see the header of
 *           backend/app/routers/producer_owner_invite.py). Any other status
 *           (pending, rejected) renders nothing, as before.
 * Related:  app/[locale]/admin/producers/[id]/edit/page.js (the one caller).
 * History:  MEH-4273 (creation).
 *
 * `has_owner === true`, not truthy: a route that did not hydrate the field
 * sends null, and null keeps the claim panel (the server answers a claimed
 * draft with 409, shown verbatim) — the behaviour before this panel.
 */
"use client";

import { useTranslations } from "next-intl";
import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";
import ClaimLinkPanel from "@/components/admin/ClaimLinkPanel";
import OwnerInvitePanel, {
  OWNER_INVITABLE_STATUSES,
} from "@/components/admin/OwnerInvitePanel";

/** @param {{ producerId: string, producer: any, onChanged: () => void }} props */
export default function AccountLinkPanel({ producerId, producer, onChanged }) {
  const t = useTranslations("admin.producers.account_link");
  if (producer?.status === "draft") {
    if (producer.has_owner === true) {
      return (
        <Card as="section" padding="wide"
          data-testid="account-link-has-owner"
          className="mb-6 max-w-4xl"
        >
          <Heading level={2} tone="primary" className="mb-2">{t("label")}</Heading>
          <p className="text-sm text-text">{t("has_owner")}</p>
        </Card>
      );
    }
    return <ClaimLinkPanel producerId={producerId} />;
  }
  if (OWNER_INVITABLE_STATUSES.includes(producer?.status)) {
    return (
      <OwnerInvitePanel producerId={producerId} producer={producer} onChanged={onChanged} />
    );
  }
  return null;
}
