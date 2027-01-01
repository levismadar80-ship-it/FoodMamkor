// @ts-check
"use client";

/**
 * Module:   BillingReceiptDetails
 * Purpose:  On whose name the business's receipts are issued, where they are
 *           emailed, and its consent to get them by email (MEH-3180).
 * Touches:  POST /producers/me/billing/receipt-details.
 * Does NOT: decide when to ask (the server's `receipts_open` does), or issue
 *           or show a receipt. The consent sentence is recorded by version:
 *           change it only with RECEIPT_CONSENT_VERSION in
 *           backend/app/pricing.py (ReceiptConsentVersion.test.js).
 * Related:  backend/app/services/billing_receipt_details.py ·
 *           app/[locale]/producer/dashboard/billing/page.js.
 * History:  MEH-3180 (creation, 2026-12-24).
 *
 * States: nothing saved (the form) · saved (one sentence and a button) ·
 * changing (the form again, filled in, the box unticked) · saving · refused.
 */

import { useId, useLayoutEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import api from "@/lib/api";
import { SaveBillingReceiptDetailsProducersMeBillingReceiptDetailsPostResponse as AccountOut } from "@/lib/generated/api.zod";
import { detailToMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import SHARED from "@/lib/server-constants.json";
import FORM_SHARED from "@/lib/server-form-constants.json";
import { useMissingFields } from "@/lib/use-missing-fields";
import { validateEmail } from "@/lib/validators";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import EmailField from "@/components/ui/EmailField";
import Link from "@/components/ui/Link";
import ContactUsButton from "@/components/dashboard/ContactUsButton";
import SectionHeading from "@/components/ui/SectionHeading";

/** @typedef {import("@/components/producer/BillingTrackChoice").BillingAccount} BillingAccount */

const NAME_ID = "billing-receipt-name";
const EMAIL_ID = "billing-receipt-email";
const CONSENT_ID = "billing-receipt-consent";
const CHANGE_ID = "billing-receipt-change";
const MAX = FORM_SHARED.field_max.BillingReceiptDetailsIn;

/** The server's rule (schemas.py _LETTER_REGEX): three Hebrew, Latin or Arabic letters. @param {string} name */
const hasName = (name) => (name.match(/[\u05d0-\u05eaa-zA-Z\u0621-\u063f\u0641-\u064a\u066e\u066f\u0671-\u06d3]/g) ?? []).length >= 3;

/** @param {{ details: BillingAccount["receipt_details"], onSaved: (account: BillingAccount) => void, onCancel?: () => void }} props */
function DetailsForm({ details, onSaved, onCancel }) {
  const t = useTranslations("dashboard.producer.billing.receipts");
  const tReport = useTranslations("report");
  const tForms = useTranslations("forms");
  const [name, setName] = useState(details?.payer_name ?? "");
  const [email, setEmail] = useState(details?.email ?? "");
  // Never ticked in advance: each save is a new consent.
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const missing = useMissingFields([
    { id: NAME_ID, problem: !hasName(name) && t("name_missing") },
    { id: EMAIL_ID, problem: !validateEmail(email.trim()) && tForms(email.trim() ? "missing.email_invalid" : "missing.email") },
    { id: CONSENT_ID, problem: !agreed && t("consent_missing") },
  ]);
  const consentProblem = missing.of(CONSENT_ID);

  const save = async (/** @type {import("react").FormEvent} */ event) => {
    event.preventDefault();
    if (missing.stop()) return;
    setSaving(true);
    setError(null);
    try {
      const answer = await api.post("/producers/me/billing/receipt-details", {
        payer_name: name.trim(),
        email: email.trim(),
        consent: true,
        consent_version: SHARED.receipt_consent_version,
      });
      onSaved(AccountOut.parse(answer.data)); // rule 19
    } catch (/** @type {any} */ err) {
      setError(detailToMessage(err?.response?.data?.detail) ?? t("save_error"));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} noValidate data-testid="billing-receipt-form" className="space-y-4">
      <p className="text-text">{t("intro")}</p>
      <Input
        id={NAME_ID}
        required
        label={t("name")}
        helperText={t("name_hint")}
        error={missing.of(NAME_ID)}
        maxLength={MAX.payer_name}
        value={name}
        onChange={(/** @type {import("react").ChangeEvent<HTMLInputElement>} */ e) => setName(e.target.value)}
      />
      <EmailField
        autoComplete="email"
        id={EMAIL_ID}
        required
        label={t("email")}
        helperText={t("email_hint")}
        error={missing.of(EMAIL_ID)}
        maxLength={MAX.email}
        value={email}
        onChange={(/** @type {import("react").ChangeEvent<HTMLInputElement>} */ e) => setEmail(e.target.value)}
      />
      <div>
        <Checkbox
          id={CONSENT_ID}
          className="items-start text-sm text-text"
          required
          invalid={Boolean(consentProblem)}
          aria-describedby={consentProblem ? `${CONSENT_ID}-error` : undefined}
          checked={agreed}
          onChange={(/** @type {import("react").ChangeEvent<HTMLInputElement>} */ e) => setAgreed(e.target.checked)}
        >
          {t("consent")}
        </Checkbox>
        {consentProblem && <p id={`${CONSENT_ID}-error`} className="mt-1 text-sm text-error">{consentProblem}</p>}
      </div>
      {error && <InlineMessage>{error}</InlineMessage>}
      <ActionRow>
        <Button type="submit" variant="outlined" loading={saving}>{t("save")}</Button>
        {onCancel && <Button variant="outlined" onClick={onCancel} disabled={saving}>{tReport("cancel")}</Button>}
      </ActionRow>
    </form>
  );
}

/** @param {{ account: BillingAccount, onSaved: (account: BillingAccount) => void }} props */
export default function BillingReceiptDetails({ account, onSaved }) {
  const t = useTranslations("dashboard.producer.billing.receipts");
  const locale = useLocale();
  const titleId = useId();
  const details = account.receipt_details;
  const [changing, setChanging] = useState(false);
  // The pressed button is gone once the form opens or closes: the focus follows,
  // in the same commit (a layout effect), so it never rests on <body> between
  // the two; a passive effect can run much later on a busy machine.
  const focusNext = useRef(/** @type {"form" | "saved" | null} */ (null));
  const open = !details || changing;
  useLayoutEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === "form") document.getElementById(NAME_ID)?.focus();
    if (target === "saved") document.getElementById(CHANGE_ID)?.focus();
  }, [open]);
  const turn = (/** @type {boolean} */ toForm) => {
    focusNext.current = toForm ? "form" : "saved";
    setChanging(toForm);
  };

  return (
    <section className="mt-8" aria-labelledby={titleId} data-testid="billing-receipts">
      <SectionHeading id={titleId} size="tool" className="mb-3">{t("title")}</SectionHeading>
      {/* Always mounted, so a screen reader hears the sentence when it lands. */}
      <div aria-live="polite">
        {details && !changing && (
          <p className="break-words text-text" data-testid="billing-receipt-saved">
            {t.rich("saved", {
              name: () => <bdi>{details.payer_name}</bdi>,
              email: () => <bdi dir="ltr" className="[overflow-wrap:anywhere]">{details.email}</bdi>,
              date: formatDate(details.consented_on, locale),
            })}
          </p>
        )}
      </div>
      {!open && (
        <Button id={CHANGE_ID} variant="text" size="sm" className="-ms-3 text-link" onClick={() => turn(true)}>{t("change")}</Button>
      )}
      {open && (
        <DetailsForm
          details={details}
          onCancel={details ? () => turn(false) : undefined}
          onSaved={(next) => {
            turn(false);
            onSaved(next);
          }}
        />
      )}
      <p className="mt-4 text-sm text-fg-muted">
        {t.rich("by_mail", { contact: (chunks) => <ContactUsButton>{chunks}</ContactUsButton> })}
      </p>
    </section>
  );
}
