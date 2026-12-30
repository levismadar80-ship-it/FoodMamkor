// @ts-check
"use client";

/**
 * Module:   BillingNoticeAction
 * Purpose:  One business's line on /admin/billing about the written notice of
 *           business terms §4: a button that sends it, after a confirmation, or what
 *           already happened (MEH-3180 stage 3).
 * Touches:  POST /admin/producers/{id}/billing/notice (an email to the owner;
 *           it cannot be taken back, so it asks first).
 * Does NOT: decide who can get it: `noOwner` is the server's answer.
 * Related:  BillingNotices.jsx (mounts it for every business, and only while
 *           pricing.BILLING_NOTICES_OPEN is True on the server).
 * History:  MEH-3180 (creation, 2026-12-23).
 */

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import api from "@/lib/api";
import { AdminSendBillingNoticeAdminProducersProducerIdBillingNoticePostResponse as NoticeOut } from "@/lib/generated/api.zod";
import { detailToMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import InlineMessage from "@/components/ui/InlineMessage";

/**
 * @param {{
 *   producerId: string,
 *   name: string,
 *   state: string,
 *   endsOn: string | null | undefined,
 *   noOwner: boolean,
 *   days: number,
 *   onSent: (endsOn: string) => void,
 * }} props
 */
export default function BillingNoticeAction({ producerId, name, state, endsOn, noOwner, days, onSent }) {
  const t = useTranslations("admin.billing.notice");
  const tCommon = useTranslations("admin.common");
  const locale = useLocale();
  const titleId = useId();
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [justSent, setJustSent] = useState(false);

  if (state !== "launch" && state !== "notice") {
    return <p className="mt-2 text-sm text-text">{t(`state.${state}`)}</p>;
  }
  if (endsOn) {
    return (
      <p className="mt-2 text-sm text-text" role={justSent ? "status" : undefined} data-testid="billing-notice-sent">
        {t("sent", { until: formatDate(endsOn, locale) })}
      </p>
    );
  }
  if (noOwner) {
    return <p className="mt-2 text-sm text-fg-muted" data-testid="billing-notice-no-owner">{t("no_owner")}</p>;
  }

  const close = () => {
    setAsking(false);
    setError(null);
  };
  const send = async () => {
    setSending(true);
    setError(null);
    try {
      const answer = await api.post(`/admin/producers/${producerId}/billing/notice`);
      const sent = NoticeOut.parse(answer.data); // rule 19
      setAsking(false);
      setJustSent(true);
      onSent(sent.ends_on); // the list keeps it: a page turn unmounts this row
    } catch (/** @type {any} */ err) {
      setError(detailToMessage(err?.response?.data?.detail) ?? t("error"));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mt-3">
      <Button variant="outlined" size="sm" onClick={() => setAsking(true)} data-testid="billing-notice-open">
        {t("button")}
      </Button>
      <Dialog open={asking} onClose={close} dismissible={!sending} labelledBy={titleId} size="sm" testId="billing-notice-dialog">
        <p id={titleId} className="font-medium text-base">
          {t("confirm_title", { name })}
        </p>
        <p className="mt-2 text-sm text-text">{t("confirm_body", { days })}</p>
        {error && <InlineMessage className="mt-3">{error}</InlineMessage>}
        <ActionRow className="mt-5">
          <Button onClick={send} loading={sending} data-testid="billing-notice-send">
            {t("confirm")}
          </Button>
          <Button variant="outlined" onClick={close} disabled={sending} data-autofocus>
            {tCommon("cancel")}
          </Button>
        </ActionRow>
      </Dialog>
    </div>
  );
}
