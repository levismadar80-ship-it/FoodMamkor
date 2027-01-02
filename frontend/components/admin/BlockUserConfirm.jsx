// @ts-check
"use client";

/**
 * Module:   BlockUserConfirm
 * Purpose:  MEH-3375 — the confirm step before an admin blocks a user. Blocking
 *           the only owner of a live business hides it and cancels its open
 *           bookings, each mailed (MEH-2871); this shows the business and the
 *           count BEFORE the click, instead of after it.
 *           MEH-4467: it also shows what the account itself still has open as
 *           a customer. Its weekly repeats stop with the block; its orders are
 *           cancelled only when the admin ticks it, because a block can be
 *           lifted and a cancel cannot be undone.
 * Touches:  GET /admin/users/{id}/block-impact (read only). The block itself
 *           is the caller's onConfirm({ cancelOrders }).
 * Does NOT: unblock — that stays one click on /admin/users. Does not restore a
 *           hidden business: an admin uses «הפעל» on /admin/producers.
 * Related:  backend/app/routers/admin_extra.py block_impact ·
 *           app/[locale]/admin/users/page.js (the role/delete Dialog it mirrors).
 * History:  MEH-3375 (creation) · MEH-4467 (the account's own orders).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Dialog from "@/components/ui/Dialog";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import api from "@/lib/api";
import { BlockImpactAdminUsersUserIdBlockImpactGetResponse as BlockImpactOut } from "@/lib/generated/api.zod";
import { uiNames } from "@/components/ui/UiNames";

/** @param {{ count: number, t: (key: string, values?: object) => string }} props */
function BookingsLine({ count, t }) {
  if (count === 0) return <>{t("users.confirm.block_none")}</>;
  if (count === 1) return <>{t("users.confirm.block_one")}</>;
  return <>{t("users.confirm.block_many", { count })}</>;
}

/** @param {{ impact: any, cancelOrders: boolean, onChange: (v: boolean) => void, busy: boolean }} props */
function OwnOrders({ impact, cancelOrders, onChange, busy }) {
  const t = useTranslations("admin");
  const { own_orders: orders, own_repeats: repeats } = impact;
  return (
    <>
      {repeats > 0 && (
        <p className="text-sm" data-testid="block-confirm-repeats">
          {t("users.confirm.block_own_repeats", { count: repeats })}
        </p>
      )}
      {orders > 0 && (
        <div data-testid="block-confirm-own-orders">
          <p className="text-sm">{t("users.confirm.block_own_orders", { count: orders })}</p>
          <Checkbox
            className="text-sm"
            checked={cancelOrders}
            disabled={busy}
            onChange={(/** @type {import("react").ChangeEvent<HTMLInputElement>} */ e) => onChange(e.target.checked)}
            aria-describedby="block-cancel-hint"
            data-testid="block-cancel-orders"
          >
            {t("users.confirm.block_own_orders_cancel", { count: orders })}
          </Checkbox>
          <p id="block-cancel-hint" className="text-sm text-muted">
            {t("users.confirm.block_own_orders_hint")}
          </p>
        </div>
      )}
    </>
  );
}

/**
 * @param {{ user: { id: string, name?: string }, busy: boolean,
 *   onConfirm: (choice: { cancelOrders: boolean }) => void, onClose: () => void }} props
 */
export default function BlockUserConfirm({ user, busy, onConfirm, onClose }) {
  const t = useTranslations("admin");
  const tError = useTranslations("error");
  // null = loading; { error: true } = the read failed; else the impact.
  const [impact, setImpact] = useState(/** @type {any} */ (null));
  const [cancelOrders, setCancelOrders] = useState(false);

  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .get(`/admin/users/${user.id}/block-impact`)
      .then((r) => {
        // Rule 19: a shape we do not expect reads as a failed read, so the
        // block button stays disabled rather than confirming on a guess.
        const parsed = BlockImpactOut.safeParse(r.data);
        if (live) setImpact(parsed.success ? parsed.data : { error: true });
      })
      .catch(() => live && setImpact({ error: true }));
    return () => {
      live = false;
    };
  }, [user.id, tries]);

  const ready = impact !== null && !impact.error;
  const name = user.name || "";

  return (
    <Dialog
      labelledBy="block-confirm-title"
      size="sm"
      dismissible={!busy}
      onClose={onClose}
      className="space-y-4"
    >
      <div data-testid="block-confirm" className="space-y-2">
        {impact?.error ? (
          <p id="block-confirm-title" className="font-medium text-base">
            {t("users.confirm.block_impact_error")}
          </p>
        ) : !ready ? (
          <p id="block-confirm-title" className="font-medium text-base text-muted">
            {t("users.confirm.submitting")}
          </p>
        ) : impact.business_name ? (
          <>
            <p id="block-confirm-title" className="font-medium text-base">
              {t("users.confirm.block_business", { name, business: impact.business_name })}
            </p>
            <p className="text-sm" data-testid="block-confirm-bookings">
              <BookingsLine count={impact.open_bookings} t={t} />
            </p>
            <p className="text-sm text-muted">{uiNames(t("users.confirm.block_restore"))}</p>
          </>
        ) : (
          <p id="block-confirm-title" className="font-medium text-base">
            {t("users.confirm.block", { name })}
          </p>
        )}
        {ready && (
          <OwnOrders
            impact={impact}
            cancelOrders={cancelOrders}
            onChange={setCancelOrders}
            busy={busy}
          />
        )}
      </div>
      <ActionRow>
        {impact?.error ? (
          <Button
            data-testid="block-confirm-retry"
            onClick={() => {
              setImpact(null);
              setTries((n) => n + 1);
            }}
          >
            {tError("retry")}
          </Button>
        ) : (
          <Button
            variant="danger"
            data-testid="block-confirm-submit"
            disabled={!ready}
            loading={busy}
            onClick={() => onConfirm({ cancelOrders })}
          >
            {t("users.confirm.block_submit")}
          </Button>
        )}
        <Button variant="outlined" data-autofocus onClick={onClose}>
          {t("common.cancel")}
        </Button>
      </ActionRow>
    </Dialog>
  );
}
