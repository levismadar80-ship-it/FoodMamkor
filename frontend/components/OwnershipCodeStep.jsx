// @ts-check
"use client";
/**
 * Module:   OwnershipCodeStep
 * Purpose:  The second step of «לניהול החנות»: the code that reached the phone
 *           saved on the shop. A right one opens the owner-invite page, where
 *           the account is made (MEH-4590).
 * Touches:  POST /producers/{id}/ownership-request/code, then navigation to
 *           /owner-invite/{token}.
 * Does NOT: send the code (the first step did), or show which phone got it: a
 *           visitor who is not the owner reads this too. DO NOT keep or log
 *           the token: it opens the shop.
 * Related:  OwnershipRequestModal.jsx (the only parent) ·
 *           app/[locale]/owner-invite/OwnerInviteClient.jsx
 * History:  MEH-4590 (creation)
 */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import ModalSendRow from "@/components/ModalSendRow";
import InlineMessage from "@/components/ui/InlineMessage";
import OneTimeCodeInput, { CODE_DIGITS } from "@/components/ui/OneTimeCodeInput";
import { useRouter } from "@/i18n/navigation";
import api from "@/lib/api";
import { OwnershipCodeResponseSchema } from "@/lib/api-responses";
import ContactUsLink from "@/components/ContactUsLink";

/** @param {{ producerId: string, name: string, onClose: () => void }} props */
export default function OwnershipCodeStep({ producerId, name, onClose }) {
  const t = useTranslations("modals.ownership_request");
  const tRow = useTranslations("modals.report_info");
  const tCode = useTranslations("producer.detail.order_sheet");
  const router = useRouter();
  const [code, setCode] = useState("");
  const form = useRef(/** @type {HTMLFormElement | null} */ (null));
  // The step replaces the form inside an open dialog, so the dialog's own
  // first focus is over, and the pressed button is gone.
  useEffect(() => form.current?.querySelector("input")?.focus(), []);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState("");

  /** @param {import("react").FormEvent<HTMLFormElement>} e */
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    if (code.length !== CODE_DIGITS) {
      setFailure(t("code_wrong"));
      return;
    }
    setFailure("");
    setLoading(true);
    try {
      const res = await api.post(`/producers/${producerId}/ownership-request/code`, { name, code });
      // Stays loading: the next page is on its way.
      router.push(`/owner-invite/${OwnershipCodeResponseSchema.parse(res?.data).token}`);
    } catch (err) {
      const status = /** @type {any} */ (err)?.response?.status;
      setFailure(t(status === 422 ? "code_wrong" : "code_failed"));
      setLoading(false);
    }
  };

  return (
    <form ref={form} noValidate onSubmit={handleSubmit} className="space-y-4" data-testid="ownership-code-step">
      <p className="text-sm text-text" role="status">{t("code_sent")}</p>
      <OneTimeCodeInput
        size="sm"
        id="ownership-code"
        required
        label={tCode("code")}
        value={code}
        onChange={setCode}
      />
      {failure && <InlineMessage>{failure}</InlineMessage>}
      <p className="text-sm text-text">
        {t.rich("code_help", { contact: (words) => <ContactUsLink className="whitespace-nowrap">{words}</ContactUsLink> })}
      </p>
      <ModalSendRow t={tRow} submitLabel={t("code_submit")} loading={loading} onClose={onClose} />
    </form>
  );
}
