// @ts-check
"use client";
/**
 * Module:   CustomRequestSheet
 * Purpose:  The custom request form («בקשה להזמנה אישית»): which day, how many
 *           guests, what she wants in her words, an optional photo, pickup or
 *           delivery, her name and phone (proved by a WhatsApp code as on an
 *           order), and «שליחת הבקשה». It goes without a price; the business
 *           sends one and she accepts it on the order's status page.
 * Does NOT: price anything, or check closed days (POST /product-orders/custom
 *           answers in her words). The phone and code fields are
 *           OrderSheetPhone.jsx; the photo is CustomRequestPhoto.jsx.
 * Related:  lib/custom-request.js (bounds, body, send), CustomRequestRow.jsx
 *           (opens it), app/[locale]/order/[id]/ (where it lands)
 * History:  MEH-4389 step 2ד (creation); MEH-3684 no code for a guest whose
 *           device proved the phone in the last 30 days.
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import DialogFooter from "@/components/ui/DialogFooter";
import Heading from "@/components/ui/Heading";
import Input from "@/components/ui/Input";
import DateField from "@/components/ui/DateField";
import Textarea from "@/components/ui/Textarea";
import InlineMessage from "@/components/ui/InlineMessage";
import revealOnMount from "@/lib/reveal-on-mount";
import IconButton from "@/components/ui/IconButton";
import ButtonSpinner from "@/components/ButtonSpinner";
import SlowLoadingWatch from "@/components/ui/SlowLoadingWatch";
import OrderSheetPhone from "@/components/public/OrderSheetPhone";
import OrderAddressFields from "@/components/public/OrderAddressFields"; // MEH-4467
import OrderSheetAllergy from "@/components/public/OrderSheetAllergy";
import CustomRequestPhoto from "@/components/public/CustomRequestPhoto";
import { NameField, WayChoice } from "@/components/public/OrderSheetChoices";
import { X } from "@phosphor-icons/react";
import { useRouter } from "@/i18n/navigation";
import { useOptionalAuth } from "@/lib/auth-context";
import { detailToMessage } from "@/lib/errors";
import { isolate } from "@/lib/bidi";
import { formatDate } from "@/lib/format-date";
import { dayLabel } from "@/lib/product-orders";
import { sameIlPhone } from "@/lib/order-sheet";
import { answerLost, sendOnce } from "@/lib/send-once";
import { CUSTOM_MAX_GUESTS, CUSTOM_REQUEST_INTENT, CUSTOM_TEXT_MAX, customDayBounds, customRequestBody, customRequestDraft, customRequestKey, sendCustomRequest } from "@/lib/custom-request";
import { markOrderSent } from "@/lib/order-sent-mark";
import { setPendingAction } from "@/lib/pending-action";
import { loginHrefBackHere } from "@/lib/safe-redirect";
import { useNow } from "@/lib/use-israel-today";
import { useKeptDraft } from "@/lib/use-kept-draft";
import { useKnownPhone } from "@/lib/use-known-phone";
import { useLatestPhoneProof } from "@/lib/use-latest-phone-proof";
import { readUserCity } from "@/lib/use-user-city";
import SHARED from "@/lib/server-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";

const UNPROCESSABLE = 422;

/** @param {any} me @param {string[]} ways @param {any} [draft] what she wrote before the form closed */
function blankForm(me, ways, draft = null) {
  const kept = customRequestDraft(draft ?? {});
  if (kept.fulfilment && !ways.includes(kept.fulfilment)) delete kept.fulfilment;
  return {
    day: "", guests: "", text: "", imageUrl: "",
    fulfilment: /** @type {"pickup" | "delivery"} */ (ways[0] ?? "pickup"),
    // Her saved city starts the field, as on the order sheet (MEH-4231).
    city: readUserCity() ?? "", address: "", details: "",
    name: me?.name ?? "",
    phone: me?.phone ?? "", // MEH-4467: an unproved one too; the code step stays
    code: "",
    ...kept,
    // Only an account has a photo of its own (CustomRequestPhoto).
    ...(me && draft?.imageUrl ? { imageUrl: draft.imageUrl } : {}),
  };
}

/**
 * One titled part of the form (MEH-4389). A real fieldset, so a screen
 * reader names the group before its fields.
 * @param {{ title: string, testId: string, children: import("react").ReactNode }} props
 */
function FormPart({ title, testId, children }) {
  return (
    <div className="border-t border-border-subtle pt-5 first:border-t-0 first:pt-0">
      <fieldset className="space-y-4" data-testid={testId}>
        <legend className="text-base font-semibold text-text">{title}</legend>
        {children}
      </fieldset>
    </div>
  );
}

/**
 * @param {{ producer: any, leadDays: number, ways: string[], onClose: () => void }} props
 */
export default function CustomRequestSheet({ producer, leadDays, ways, onClose }) {
  const t = useTranslations("producer.detail.custom_request");
  const ts = useTranslations("producer.detail.order_sheet");
  const router = useRouter();
  const locale = useLocale();
  const auth = /** @type {any} */ (useOptionalAuth());
  const me = auth?.user ?? null;
  useLatestPhoneProof(auth, true);
  const [form, setForm, forgetForm] = useKeptDraft(customRequestKey(producer.id), (kept) => blankForm(me, ways, kept));
  const [codeAsked, setCodeAsked] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  // Auth can resolve after the sheet opened (as in OrderSheet): fill what is still empty.
  useEffect(() => {
    if (!me) return;
    setForm((old) => ({ ...old, name: old.name || (me.name ?? ""), phone: old.phone || (me.phone ?? "") }));
  }, [me, setForm]);
  const now = useNow();
  const [bounds] = useState(() => customDayBounds(leadDays, now));
  /** @param {Partial<ReturnType<typeof blankForm>>} change */
  const set = (change) => setForm((old) => ({ ...old, ...change }));
  const known = useKnownPhone(form.phone, !me); // MEH-3684, as in OrderSheet
  const verified = !codeAsked && (known || (Boolean(me?.phone_verified) && sameIlPhone(form.phone, me?.phone)));
  const delivery = form.fulfilment === "delivery";

  // A guest taps «צירוף תמונה»: keep what she wrote, sign in, come back to
  // the form open (CustomRequestRow consumes the intent).
  const signInForPhoto = () => {
    setPendingAction(CUSTOM_REQUEST_INTENT, producer.id, customRequestDraft(form));
    window.location.assign(loginHrefBackHere());
  };

  const submit = async (/** @type {any} */ e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = customRequestBody({ ...form, producerId: producer.id, code: verified ? "" : form.code });
      const href = await sendOnce({ kind: "custom", body }, (keyed) => sendCustomRequest(keyed, locale));
      // The code proved her phone and her account kept it (as in OrderSheet).
      if (me && !verified) void auth?.refreshUser?.();
      forgetForm();
      markOrderSent(href);
      router.push(href);
    } catch (err) {
      const res = /** @type {any} */ (err)?.response;
      setError(detailToMessage(res?.data?.detail) || ts(answerLost(res) ? "no_answer" : "failed"));
      if (verified && res?.status === UNPROCESSABLE) setCodeAsked(true);
      setBusy(false);
    }
  };

  return (
    <Dialog mobileSheet onClose={onClose} labelledBy="custom-request-title" size="lg" as="form" onSubmit={submit} closeOnBackdrop={false} testId="custom-request-sheet">
      <div className="flex items-start justify-between gap-3 mb-3">
        <Heading level={2} size={3} id="custom-request-title" className="pt-1.5">{t("title", { name: isolate(producer?.name ?? "") })}</Heading>
        <IconButton label={ts("close")} onClick={onClose} className="-mt-1 -me-2 w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-text hover:bg-primary/[0.06] focus-ring" data-autofocus="">
          <X size={20} aria-hidden="true" />
        </IconButton>
      </div>
      {/* MEH-4389 (Sapir 07/12, «ברור, יפה ונוח»): three titled parts in the
          order she thinks of them: what, when and how, then who. */}
      <div className="space-y-6">
        <FormPart title={t("section_what")} testId="custom-request-section-what">
          <Textarea label={t("text")} required rows={4} maxLength={CUSTOM_TEXT_MAX} value={form.text} placeholder={t("text_placeholder")} onChange={(e) => set({ text: e.target.value })} data-testid="custom-request-text" />
          <Input type="number" inputMode="numeric" label={t("guests")} required min={1} max={CUSTOM_MAX_GUESTS} value={form.guests} onChange={(e) => set({ guests: e.target.value })} className="max-w-40" data-testid="custom-request-guests" />
          <OrderSheetAllergy producer={producer} />
          <CustomRequestPhoto signedIn={Boolean(me)} value={form.imageUrl} onChange={(imageUrl) => set({ imageUrl })} onSignIn={signInForPhoto} />
        </FormPart>
        <FormPart title={t("section_when")} testId="custom-request-section-when">
          <DateField size="md" label={t("day")} required value={form.day} min={bounds.min} max={bounds.max} onChange={(v) => set({ day: v })}
            helperText={t("day_hint", { day: dayLabel(`${bounds.min}T12:00:00+02:00`, locale) || formatDate(bounds.min, locale) })} testId="custom-request-day" />
          <WayChoice ways={ways} value={form.fulfilment} onChange={(way) => set({ fulfilment: /** @type {"pickup" | "delivery"} */ (way) })} />
          {delivery && (
            <>
              <Input label={ts("city")} required value={form.city} {...serverTextLimit(SHARED.max_city_name)} onChange={(e) => set({ city: e.target.value })} autoComplete="address-level2" autoCorrect="off" spellCheck={false} data-testid="custom-request-city" />
              <OrderAddressFields address={form.address} details={form.details} testId="custom-request-address" onAddress={(address) => set({ address })} onDetails={(details) => set({ details })} />
            </>
          )}
        </FormPart>
        <FormPart title={t("section_contact")} testId="custom-request-section-contact">
          <NameField value={form.name} onChange={(name) => set({ name })} testId="custom-request-name" />
          <OrderSheetPhone producerId={producer.id} phone={form.phone} code={form.code} verified={verified} onChange={set} />
          {/* MEH-4232: whoever hands the order over may be someone else. */}
          <p className="text-xs text-fg-muted" data-testid="custom-request-privacy">{ts("privacy_line")}</p>
        </FormPart>
      </div>
      {error && <InlineMessage ref={revealOnMount} tone="error" className="mt-3">{error}</InlineMessage>}
      <DialogFooter>
        <p className="mb-2 text-xs text-fg-muted" data-testid="custom-request-after-send">{t("after_send")}</p>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy} data-testid="custom-request-send" className="flex-1">
            {busy && <><ButtonSpinner /><SlowLoadingWatch kind="action" /></>}
            {ts("send")}
          </Button>
          <Button type="button" variant="outlined" onClick={onClose}>{ts("close")}</Button>
        </div>
      </DialogFooter>
    </Dialog>
  );
}
