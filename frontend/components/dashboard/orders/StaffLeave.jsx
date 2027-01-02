// @ts-check
"use client";

/**
 * Module:   StaffLeave
 * Purpose:  MEH-4242 — a staff member of a business (MEH-3526) leaves its team
 *           on her own. The server route existed (DELETE
 *           /users/me/staff-membership) with no button anywhere, so the only
 *           way out was asking the owner.
 * Touches:  DELETE /users/me/staff-membership, then /auth/me via refreshUser.
 * Does NOT: remove a member from the owner's side — the owner's staff card
 *           does that (producer_staff.py `remove_staff`).
 * Related:  app/[locale]/producer/dashboard/orders/page.js (the one screen a
 *           staff member has, where this sits under «כאן מטפלים בהזמנות של…»)
 *           · components/admin/BlockUserConfirm.jsx (the Dialog it mirrors).
 * History:  MEH-4242 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import Dialog from "@/components/ui/Dialog";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useRouter } from "@/i18n/navigation";

/** @param {{ name: string }} props */
export default function StaffLeave({ name }) {
  const tOrders = useTranslations("dashboard.producer.orders");
  const tBack = useTranslations("common");
  const { refreshUser } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // Home first, then the fresh /auth/me: refreshing first clears staff_of
  // while she is still on the dashboard, which flashes its «no access» state.
  async function done() {
    router.replace("/");
    await refreshUser({ roleChanged: true });
  }

  async function leave() {
    setBusy(true);
    setFailed(false);
    try {
      await api.delete("/users/me/staff-membership");
    } catch (err) {
      // 404 = she is no longer on the team (left in another tab): the same end.
      if (/** @type {any} */ (err)?.response?.status !== 404) {
        setFailed(true);
        setBusy(false);
        return;
      }
    }
    await done();
  }

  return (
    <>
      <Button variant="text" size="sm" onClick={() => setOpen(true)} data-testid="staff-leave">
        {tOrders("staff_leave")}
      </Button>
      {open && (
        <Dialog
          labelledBy="staff-leave-title"
          size="sm"
          dismissible={!busy}
          onClose={() => setOpen(false)}
          className="space-y-4"
        >
          <p id="staff-leave-title" className="font-medium text-base">
            {tOrders("staff_leave_title", { name })}
          </p>
          <p className="text-sm text-fg-muted">{tOrders("staff_leave_body", { name })}</p>
          {failed && <InlineMessage tone="error">{tOrders("staff_leave_error")}</InlineMessage>}
          <ActionRow>
            <Button variant="danger" size="sm" loading={busy} onClick={leave} data-testid="staff-leave-confirm">
              {tOrders("staff_leave_confirm")}
            </Button>
            <Button variant="outlined" size="sm" disabled={busy} data-autofocus onClick={() => setOpen(false)}>
              {tBack("back")}
            </Button>
          </ActionRow>
        </Dialog>
      )}
    </>
  );
}
