// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle, Leaf, Envelope, Timer, WhatsappLogo } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { PrivacyNotice } from "@/app/[locale]/recommend/RecommendFormParts";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import Link from "@/components/ui/Link";
import CollectionNotice from "@/components/CollectionNotice";
import api from "@/lib/api";
import { humanCheck } from "@/lib/human-check"; // MEH-4467
import { detailToMessage } from "@/lib/errors";
import { CONTACT_EMAIL } from "@/lib/env.client";
import { env } from "@/lib/env";
import { getWhatsAppChatHref } from "@/lib/utils";
import Button from "@/components/ui/Button";
import { CONTACT_TOPICS, DEFAULT_CONTACT_TOPIC, contactTopicFrom } from "@/lib/contact-topics";
import SectionHeading from "@/components/ui/SectionHeading";
import EmailTypoHint from "@/components/EmailTypoHint";
import { useAccountPrefill } from "@/lib/use-account-prefill";
import { useResetAfterSend } from "@/lib/use-reset-after-send";
import { useUrlSearch } from "@/lib/use-client-store";
import PageTitle from "@/components/ui/PageTitle";
import ExternalLink from "@/components/ui/ExternalLink";
import EmailAddress from "@/components/ui/EmailAddress";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import Pressable from "@/components/ui/Pressable";

// form field → account field (MEH-3112).
/** @type {Record<string, import("@/lib/use-account-prefill").AccountField>} */
const CONTACT_PREFILL = { name: "name", email: "email" };

// MEH-653: CONTACT_EMAIL now read from NEXT_PUBLIC_CONTACT_EMAIL (lib/env.client)
// with a "contact@mehamakor.co.il" fallback. Must still match the backend
// CONTACT_EMAIL env var (backend/.env.example, backend/app/config.py::
// Settings.contact_email) so the visible address matches where POST /contact
// actually delivers.

const EMPTY_FORM = { name: "", email: "", message: "", topic: DEFAULT_CONTACT_TOPIC };

export default function ContactClient() {
  const t = useTranslations("contact");
  // MEH-1981: same namespace pair CategoryRequestModal.jsx:17-18 uses — one
  // privacy-link label site-wide, not a new string.
  const tNotice = useTranslations("privacy.collection_notice");
  const tPrivacyLink = useTranslations("auth.register.consumer.terms");
  const [form, setForm] = useState(EMPTY_FORM);
  // MEH-3112: a signed-in visitor finds her own name and email in place.
  const refillFromAccount = useAccountPrefill(setForm, CONTACT_PREFILL);
  // MEH-2832 (moved from /about, MEH-1113): every «כתבו לנו» on the site links
  // here with ?topic=. A whitelisted value preselects the topic; anything else
  // falls back to "general" silently. Client-side only (MEH-517), seeded in
  // render once per query string, so a topic she picks herself stays —
  // useSearchParams would need a Suspense boundary in page.js (the
  // RecommendClient prefill pattern).
  // Keyed on the topic value itself, so another param added to the address
  // (utm, replaceState) never resets a topic she picked.
  const urlTopic = new URLSearchParams(useUrlSearch()).get("topic");
  const [seededTopic, setSeededTopic] = useState(/** @type {string | null} */ (null));
  if (urlTopic && urlTopic !== seededTopic) {
    setSeededTopic(urlTopic);
    setForm((prev) => ({ ...prev, topic: contactTopicFrom(urlTopic) }));
  }
  const [status, setStatus] = useState("idle"); // idle | loading | success | error
  const [errorMsg, setErrorMsg] = useState("");
  // The page is kept alive on the way out: next visit opens on the form (its
  // fields were already emptied by the send), on the address's own topic.
  const sentRef = useResetAfterSend(() => {
    setStatus("idle");
    setSeededTopic(null);
  });
  // MEH-3191: our own field errors instead of the browser's bubbles, which
  // speak the browser's language and set no aria-invalid. Strings reuse the
  // approved required / email-invalid copy (registration.signup.*).
  const tField = useTranslations("registration.signup");
  const [fieldErrors, setFieldErrors] = useState(
    /** @type {{ name?: string, email?: string, message?: string }} */ ({})
  );

  // The send button is far down the form, and the form is replaced by a short
  // thank-you: without this a phone is left looking at the footer.
  const successRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    if (status !== "success") return;
    successRef.current?.scrollIntoView?.({ block: "center" });
    successRef.current?.focus({ preventScroll: true });
  }, [status]);

  // MEH-3191: editing a field clears its own error, so a fixed field stops
  // announcing aria-invalid before the next submit.
  const set = (field) => (e) => {
    setForm({ ...form, [field]: e.target.value });
    if (fieldErrors[field]) setFieldErrors({ ...fieldErrors, [field]: undefined });
  };

  const validate = () => {
    const errs = {};
    if (!form.name.trim()) errs.name = tField("required");
    if (!form.email.trim()) errs.email = tField("required");
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errs.email = tField("email_invalid");
    if (!form.message.trim()) errs.message = tField("required");
    return errs;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = validate();
    setFieldErrors(errs);
    const first = ["name", "email", "message"].find((k) => errs[k]);
    if (first) {
      document.getElementById(`contact-${first}`)?.focus();
      return;
    }
    // A second message has its own outcome to keep.
    sentRef.current = false;
    setStatus("loading");
    setErrorMsg("");
    try {
      await api.post("/contact", form, ...(await humanCheck("contact", e.currentTarget)));
      sentRef.current = true;
      setStatus("success");
      setForm(EMPTY_FORM);
      // «שלחו הודעה נוספת» opens the form again with her details in place.
      refillFromAccount();
    } catch (err) {
      setStatus("error");
      setErrorMsg(detailToMessage(err.response?.data?.detail) || t("error_default"));
    }
  };

  const mailtoHref = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(
    t("mailto_subject")
  )}&body=${encodeURIComponent(
    `${t("mailto_body_prefix")} ${form.name}\n${t("mailto_body_email")} ${form.email}\n\n${form.message}`
  )}`;

  return (
    <section className="min-h-svh">
      <div className="max-w-2xl mx-auto px-4 py-16">
        {/* MEH-2565: card from md up only — on a phone the form uses the full width. */}
        <div className="md:bg-surface md:rounded-lg md:p-8 md:border md:border-border md:shadow-sm">
          {/* MEH-2827 (FinalContact): the standard page title, start-aligned. */}
          <PageTitle kind="page" className="mb-3 text-start">
            {t("title")}
          </PageTitle>
          {/* MEH-2571: the "3 business days" line that sat here repeated the
              response_sla row in the box below — said once now, in the box. */}
          <p className="text-fg-muted text-start">
            {t("subtitle")}
          </p>
          <p className="text-fg-muted text-start mt-1 mb-8" data-testid="contact-help-line">
            {t.rich("help_line", { link: (chunks) => <Link href="/help">{chunks}</Link> })}
          </p>

          <div className="bg-green-50/60 border border-border rounded-md p-4 mb-6 text-sm">
            {/* MEH-3720: WhatsApp first, as in the dashboard sheet — one contact pattern.
                Same copy as dashboard.producer.status.support; the dashboard
                namespace is route-scoped (lib/client-messages.js), so /contact
                carries its own keys. */}
            <p className="flex items-center gap-2 flex-wrap mb-2">
              <WhatsappLogo size={16} weight="fill" className="text-[#25D366]" aria-hidden="true" />
              <ExternalLink
                href={getWhatsAppChatHref(env.NEXT_PUBLIC_SUPPORT_PHONE || "972500000000")}
                newTab
                data-testid="contact-whatsapp"
                // MEH-4821: 44px to a finger with nothing moved. The two lines are
                // 28px apart, so this one grows up and the email line grows down.
                className="relative before:absolute before:inset-x-0 before:-top-5 before:-bottom-1 before:content-[''] text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current font-medium"
              >
                {t("whatsapp_label")}
              </ExternalLink>
              <span className="text-fg-muted">{t("whatsapp_hours")}</span>
            </p>
            <p className="flex items-center gap-2 flex-wrap">
              <Envelope size={16} className="text-primary" aria-hidden="true" />
              <span>{t("email_label")}</span>
              <ExternalLink
                href={`mailto:${CONTACT_EMAIL}`}
                className="relative before:absolute before:inset-x-0 before:-top-1 before:-bottom-5 before:content-[''] text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current font-medium"
                dir="ltr"
              >
                <EmailAddress email={CONTACT_EMAIL} />
              </ExternalLink>
            </p>
            <p className="flex items-center gap-2 mt-2">
              <Timer size={16} className="text-primary" aria-hidden="true" />
              <span>{t("response_sla")}</span>
            </p>
          </div>

          {status === "success" ? (
            <div
              ref={successRef}
              tabIndex={-1}
              data-testid="contact-success"
              className="text-center py-8 focus:outline-none"
            >
              <div className="mb-4 flex justify-center">
                <CheckCircle size={64} weight="fill" className="text-primary" aria-hidden="true" />
              </div>
              <SectionHeading size="content" className="mb-2">
                {t("success_title")}
              </SectionHeading>
              <p className="text-fg-muted inline-flex items-center gap-1.5">
                {t("success_message")}
                <Leaf size={14} className="text-primary" aria-hidden="true" />
              </p>
              <Pressable
                type="button"
                onClick={() => setStatus("idle")}
                className="mt-6 text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current text-sm"
              >
                {t("success_send_another")}
              </Pressable>
            </div>
          ) : (
            <form onSubmit={handleSubmit} data-chat-hide="" noValidate className="space-y-4">
              {/* MEH-1145 Wave E2: plain labeled fields → ui/Input (canon 44px
                  boxed recipe; value/onChange/required pass through unchanged). */}
              <Input
                id="contact-name"
                type="text"
                autoComplete="name"
                label={t("field_name_label")}
                value={form.name}
                onChange={set("name")}
                required
                error={fieldErrors.name}
              />
              <Input
                id="contact-email"
                type="email"
                autoComplete="email"
                label={t("field_email_label")}
                value={form.email}
                onChange={set("email")}
                required
                dir="ltr"
                error={fieldErrors.email}
              />
              <EmailTypoHint fieldId="contact-email" value={form.email} onAccept={(email) => set("email")({ target: { value: email } })} />
              {/* MEH-2832: topic select (moved from the /about form, MEH-1113).
                  Sent in the POST body; the backend prepends «נושא: <label>». */}
              <div>
                <label htmlFor="contact-topic" className="block text-sm font-medium mb-1 text-text">
                  {t("topic_label")}
                </label>
                <Select inline size="md"
                  id="contact-topic"
                  data-testid="contact-topic"
                  value={form.topic}
                  onChange={set("topic")}
                  className="w-full min-h-touch"
                >
                  {CONTACT_TOPICS.map((key) => (
                    <option key={key} value={key}>
                      {t(`topic_options.${key}`)}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label htmlFor="contact-message" className="block text-sm font-medium mb-1 text-text">
                  {t("field_message_label")}{" "}
                  <span className="text-error" aria-hidden="true">
                    *
                  </span>
                </label>
                <Textarea inline size="md"
                  id="contact-message"
                  value={form.message}
                  onChange={set("message")}
                  required
                  rows={5}
                  aria-invalid={fieldErrors.message ? true : undefined}
                  aria-describedby={fieldErrors.message ? "contact-message-error" : undefined}
                  className="w-full resize-none py-2"
                />
                {fieldErrors.message && (
                  <InlineMessage id="contact-message-error" size="xs" className="text-start mt-1">
                    {fieldErrors.message}
                  </InlineMessage>
                )}
              </div>

              {/* MEH-1981: notice-at-collection (Privacy Law Amendment 13 §11)
                  — purpose + recipient of what is typed above, at the point of
                  collection. The `privacy_notice` line under the submit button
                  stays: it carries the consent wording, this carries the
                  purpose. Copy derived from the five lines approved 02/09. */}
              <CollectionNotice
                message={tNotice("contact")}
                linkLabel={tPrivacyLink("privacy_link")}
                testId="contact-collection-notice"
              />

              {status === "error" && (
                <InlineMessage as="div" variant="box" className="rounded-md p-3">
                  <p>{errorMsg}</p>
                  <ExternalLink
                    href={mailtoHref}
                    className="tap-area text-primary underline inline-block mt-2"
                  >
                    {t("open_mail_fallback")}
                  </ExternalLink>
                </InlineMessage>
              )}

              <Button
                type="submit"
                disabled={status === "loading"}
                variant="primary" size="lg" className="w-full"
              >
                {status === "loading" ? t("submit_loading") : t("submit")}
              </Button>

              <PrivacyNotice className="text-xs text-fg-muted text-center" />
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
