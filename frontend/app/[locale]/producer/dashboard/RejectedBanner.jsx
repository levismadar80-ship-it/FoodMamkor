// @ts-check
"use client";

/**
 * Module:   RejectedBanner (producer dashboard Overview)
 * Purpose:  The rejected → resubmit loop, owner side (MEH-2210 chunk B). Shows
 *           WHAT did not pass, keyed on the admin's structured reason code,
 *           with a deep link to the card that fixes it, the admin's free text
 *           as a quote, and the "שליחה לבדיקה חוזרת" CTA with its
 *           "שליחה n מתוך 3" caption — or, once the cap is used, the "הגעתן
 *           למספר השליחות המקסימלי" line and the support trigger only.
 * Touches:  POST /producers/me/request-review (producer_me.py, MEH-2210 chunk
 *           A: from `rejected` → `pending`, count += 1, 409 at the cap, 422
 *           from the completeness gate). Nothing else.
 * Does NOT: decide who may resubmit — the cap and the gate are server-side;
 *           this component only mirrors the count it is given. It also does
 *           NOT render for any status but `rejected` (page.js owns that gate).
 * Related:  ChangesRequestedBanner.jsx (the MEH-1236 sibling for the
 *           non-terminal request-changes path — same api call, different
 *           status, deliberately separate components: one is a nag inside
 *           `pending`, this one is the exit from `rejected`);
 *           backend/app/routers/admin.py PRODUCER_REJECTION_PRESETS — the
 *           ONE vocabulary the `code` prop comes from (ruling 2, 04/09).
 * History:  MEH-2210 chunk B (creation; replaces the MEH-1355 rejected block
 *           in page.js, whose three generic tips did not depend on the reason).
 */

import { useState } from "react";
import { PaperPlaneTilt, XCircle } from "@phosphor-icons/react";
import { Link as LocaleLink } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import Button, { buttonLook } from "@/components/ui/Button";
import Pressable from "@/components/ui/Pressable";
import OwnerStatusCard from "@/components/producer/OwnerStatusCard";
import InlineMessage from "@/components/ui/InlineMessage";
import SHARED from "@/lib/server-constants.json";
import MarkedText from "@/components/ui/MarkedText";

// constants.MAX_PRODUCER_RESUBMISSIONS. The server is the authority (409 past
// it); this only decides whether to draw the button at all.
export const MAX_RESUBMISSIONS = SHARED.max_producer_resubmissions;

const EDIT_HUB = "/producer/dashboard/edit";

// preset_key (backend) → the edit-hub card that fixes it. Anchors are the
// edit page's KEY_TO_ANCHOR values (edit/page.js): `license` opens the trust
// group, `images` the profile group, `contact-channels` the contact card that
// holds address / phone / description. `not_eligible` has no card to point
// at — the hint below tells her what to do instead. `other` and a legacy NULL
// code render the free text only.
const CARD_BY_CODE = {
  missing_docs: `${EDIT_HUB}#license`,
  missing_image: `${EDIT_HUB}#images`,
  incomplete_info: `${EDIT_HUB}#contact-channels`,
  not_eligible: null,
};

export default function RejectedBanner({
  reason,
  code,
  count,
  onResubmitted,
  onSupport,
}) {
  const t = useTranslations("dashboard.producer.status.rejected");
  const tSupport = useTranslations("dashboard.producer.status.support");
  const [status, setStatus] = useState("idle"); // idle | sending | error
  const [errorMsg, setErrorMsg] = useState(null);

  const used = Number.isInteger(count) && count > 0 ? count : 0;
  const capped = used >= MAX_RESUBMISSIONS;
  const known = code != null && Object.prototype.hasOwnProperty.call(CARD_BY_CODE, code);
  const href = known ? CARD_BY_CODE[code] : null;

  const resubmit = async () => {
    setStatus("sending");
    setErrorMsg(null);
    try {
      const res = await api.post("/producers/me/request-review");
      const next = Number.isInteger(res?.data?.resubmission_count)
        ? res.data.resubmission_count
        : used + 1;
      showToast.success(t("resubmit_toast"));
      setStatus("idle");
      onResubmitted?.(next);
    } catch (err) {
      setErrorMsg(detailToMessage(err?.response?.data?.detail) || t("resubmit_error"));
      setStatus("error");
    }
  };

  const support = capped ? (
    <Button onClick={onSupport} data-testid="status-rejected-support"><MarkedText mark="next">{tSupport("heading")}</MarkedText></Button>
  ) : (
    <Pressable
      type="button"
      onClick={onSupport}
      data-testid="status-rejected-support"
      className="min-h-touch inline-flex items-center text-sm text-fg-muted hover:text-text hover:underline focus-ring rounded"
    >
      <MarkedText mark="next">{tSupport("heading")}</MarkedText>
    </Pressable>
  );

  return (
    <OwnerStatusCard
      icon={XCircle}
      tone="danger"
      title={t("title")}
      role="alert"
      data-testid="status-rejected-banner"
      data-reason-code={code ?? ""}
      data-resubmissions={used}
      actions={
        capped ? support : (
          <>
            {href && (
              <LocaleLink
                href={href}
                className={buttonLook("primary", "md")}
                data-testid="status-rejected-fix-link"
              >
                {t("fix_cta")}
              </LocaleLink>
            )}
            <Button
              variant={href ? "outlined" : "primary"}
              onClick={resubmit}
              loading={status === "sending"}
              leadingIcon={<PaperPlaneTilt size={18} weight="bold" aria-hidden="true" />}
              data-testid="status-rejected-resubmit"
            >
              {t("resubmit_cta")}
            </Button>
          </>
        )
      }
      footer={capped ? null : support}
    >
      {known && (
        <p data-testid="status-rejected-line" data-code={code}>{t(`by_code.${code}`)}</p>
      )}
      {code === "not_eligible" && !capped && (
        <p data-testid="status-rejected-hint">{t("by_code.not_eligible_hint")}</p>
      )}
      {reason && (
        <blockquote className="border-s-2 border-border ps-3 text-fg-muted" data-testid="status-rejected-reason">
          {reason}
        </blockquote>
      )}
      {capped ? (
        <p data-testid="status-rejected-capped">{t("capped")}</p>
      ) : (
        <p className="text-sm text-fg-muted" data-testid="status-rejected-caption">
          {t("resubmit_caption", { n: used + 1, max: MAX_RESUBMISSIONS })}
        </p>
      )}
      {status === "error" && errorMsg && (
        <InlineMessage size="inherit" data-testid="status-rejected-error">{errorMsg}</InlineMessage>
      )}
    </OwnerStatusCard>
  );
}
