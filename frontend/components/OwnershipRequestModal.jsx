// @ts-check
"use client";
/**
 * Module:   OwnershipRequestModal
 * Purpose:  «לניהול החנות» on a business page that no account owns: a name and
 *           an email, sent to us. We then write to the phone or email saved on
 *           the business, never to the address typed here (MEH-4590). The
 *           server may do that at once: a code to the saved phone (the next
 *           step is OwnershipCodeStep) or a link to the saved email.
 * Touches:  POST /producers/{id}/ownership-request (one email to the admin).
 * Does NOT: give access to anything, or say what contact we have saved.
 *           DO NOT treat a 200 as sent: `{ sent: false }` is a refusal (the
 *           day's limit, or an owner who came since the page was drawn).
 * Related:  ShopOwnershipLine.jsx (opens it) · ReportInfoModal.jsx (the same
 *           window shape, and the words of its send row) ·
 *           RegisterIdentityCheck.jsx (the same request at sign-up)
 * History:  MEH-4590 (creation)
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import ModalSendRow from "@/components/ModalSendRow";
import OwnershipCodeStep from "@/components/OwnershipCodeStep";
import Dialog from "@/components/ui/Dialog";
import DoneMessage from "@/components/ui/DoneMessage";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import EmailField from "@/components/ui/EmailField";
import Link from "@/components/ui/Link";
import api from "@/lib/api";
import { OwnershipRequestResponseSchema } from "@/lib/api-responses";
import { refusalText } from "@/lib/errors";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check";
import SHARED from "@/lib/server-form-constants.json";
import { useAccountPrefillValue } from "@/lib/use-account-prefill";
import { useKeptDraft } from "@/lib/use-kept-draft";
import { useMissingFields } from "@/lib/use-missing-fields";
import { validateEmail } from "@/lib/validators";

const MAX = SHARED.field_max.OwnershipRequestIn;
// The server's own rule (schemas/identity_check.py): letters and the signs a
// name carries, at least two letters. It refuses the rest either way.
const NAME = /^[\p{L}\p{Mn}\s'"׳״’‘”“־–-]+$/u;
/** @param {string} name */
const isName = (name) => NAME.test(name) && (name.match(/\p{L}/gu)?.length ?? 0) > 1;

/** @param {{ onClose: () => void, producerId: string }} props */
export default function OwnershipRequestModal({ onClose, producerId }) {
  const t = useTranslations("modals.ownership_request");
  const tSend = useTranslations("modals");
  const tMissing = useTranslations("forms.missing");
  const tRow = useTranslations("modals.report_info");
  const [name, setName, forgetName] = useKeptDraft(`ownership-name:${producerId}`, "");
  const [email, setEmail, forgetEmail] = useKeptDraft(`ownership-email:${producerId}`, "");
  useAccountPrefillValue(setName, "name");
  useAccountPrefillValue(setEmail, "email");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(/** @type {"code" | "link" | "request" | null} */ (null));
  const [failure, setFailure] = useState(/** @type {import("react").ReactNode} */ (null));

  const missing = useMissingFields([
    { id: "ownership-name", problem: !isName(name.trim()) && tMissing("person_name") },
    { id: "ownership-email", problem: !validateEmail(email) && tMissing(email.trim() ? "email_invalid" : "email") },
  ]);

  /** @param {import("react").FormEvent<HTMLFormElement>} e */
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (missing.stop()) return;
    const host = e.currentTarget;
    setFailure(null);
    setLoading(true);
    try {
      const res = await api.post(
        `/producers/${producerId}/ownership-request`,
        { name: name.trim(), email: email.trim() },
        ...(await humanCheck("access_request", host)),
      );
      const answer = OwnershipRequestResponseSchema.parse(res?.data);
      if (!answer.sent) throw new Error("not sent");
      if (answer.next !== "code") forgetName(); // the next step still needs it
      forgetEmail();
      setSent(answer.next ?? "request");
    } catch (err) {
      setFailure(
        refusalText(err) || robotRefusal(err) ||
          t.rich("failed", { contact: (words) => <Link href="/contact" className="whitespace-nowrap">{words}</Link> }),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog labelledBy="ownership-request-title" size="sm" mobileSheet onClose={onClose}>
      <Heading level={2} size={3} id="ownership-request-title" className="mb-4">{t("title")}</Heading>
      {sent === "code" ? (
        <OwnershipCodeStep producerId={producerId} name={name.trim()} onClose={onClose} />
      ) : sent ? (
        <DoneMessage
          heading="panel"
          title={t(sent === "link" ? "link_title" : "sent_title")}
          body={t(sent === "link" ? "link_body" : "sent_body")}
          primary={{ label: tRow("close"), onClick: onClose, variant: "outlined" }}
          testId="ownership-request-sent"
        />
      ) : (
        <form noValidate onSubmit={handleSubmit} onPointerDown={() => startHumanCheck("access_request")} onChange={() => startHumanCheck("access_request")} className="space-y-4">
          <p className="text-sm text-text">{t("intro")}</p>
          <Input
            size="sm"
            id="ownership-name"
            error={missing.of("ownership-name")}
            data-autofocus
            required
            label={t("name_label")}
            autoComplete="name"
            maxLength={MAX.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="text-start"
          />
          <EmailField
            size="sm"
            id="ownership-email"
            error={missing.of("ownership-email")}
            required
            autoComplete="email"
            maxLength={MAX.email}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {failure && <InlineMessage>{failure}</InlineMessage>}
          <ModalSendRow t={tRow} submitLabel={tSend("send_request")} loading={loading} onClose={onClose} />
        </form>
      )}
    </Dialog>
  );
}
