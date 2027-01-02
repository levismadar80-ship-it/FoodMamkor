// @ts-check
"use client";

/**
 * Module:   OwnBusinessRequestClient
 * Purpose:  The form a business owner uses to ask for a sample page of her own
 *           business (/recommend?mine=1, linked from the /join draft card).
 *           We build a draft and send her the /v/ link on WhatsApp.
 * Touches:  POST /business-suggestions with `own_business: true` — filed as an
 *           outreach lead with source `self_request` (business_suggestions.py
 *           _submit_own_business).
 * Does NOT: build the draft or send anything; the admin does both from
 *           /admin/outreach (components/admin/OutreachDemoRequest.jsx). Not the
 *           community recommendation form, which is RecommendClient.jsx.
 * Related:  app/[locale]/recommend/RecommendClient.jsx (the shape this follows:
 *           the same honeypot, the same state names) · page.js (picks the form).
 *
 * States: idle · submitting (button disabled) · success (form replaced) ·
 * error (form kept, message above the button; a 429 shows the same message).
 */

import { WIDE_PANEL } from "@/components/ui/surface-look";
import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import { useTranslations } from "next-intl";
import Input from "@/components/ui/Input";
import PhoneField from "@/components/ui/PhoneField";
import Textarea from "@/components/ui/Textarea";
import Button from "@/components/ui/Button";
import DoneMessage from "@/components/ui/DoneMessage";
import CitySearch from "@/components/CitySearch";
import ContactChannelFields from "@/components/ContactChannelFields";
import ReviewPhotoPicker from "@/components/ReviewPhotoPicker";
import InlineMessage from "@/components/ui/InlineMessage";
import api from "@/lib/api";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check"; // MEH-4467
import { fieldRefusal, isInstagramRefusal, refusalText } from "@/lib/errors";
import { trackEvent } from "@/lib/analytics";
import { useResetAfterSend } from "@/lib/use-reset-after-send";
import serverConstants from "@/lib/server-constants.json";
import formServerConstants from "@/lib/server-form-constants.json";
import { HoneypotField, PrivacyNotice, RecommendTitle } from "./RecommendFormParts";

// The server's cap (backend services/request_photos.py), read, never copied.
const MAX_REQUEST_PHOTOS = serverConstants.max_request_photos;

const CHANNELS = ["instagram", "website", "contact_email", "facebook"];
const EMPTY = {
  name: "",
  city: "",
  instagram: "",
  website: "",
  contact_email: "",
  facebook: "",
  extra_links: "",
  phone: "",
  company: "",
};

export default function OwnBusinessRequestClient() {
  const t = useTranslations("recommend");
  const tContact = useTranslations("contact");
  const tHome = useTranslations("errors.not_found");
  const [form, setForm] = useState(EMPTY);
  const [status, setStatus] = useState("idle");
  const [refusal, setRefusal] = useState(/** @type {string | null} */ (null)); // MEH-4467
  const [badInstagram, setBadInstagram] = useState(false);
  // «הכינו לי אתר» waits while a photo is still uploading.
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photos, setPhotos] = useState(/** @type {string[]} */ ([]));
  // The page is kept alive on the way out: next visit opens on an empty form.
  const sentRef = useResetAfterSend(() => {
    setStatus("idle");
    setForm(EMPTY);
    setPhotos([]);
  });

  const setField = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));
  const set = (field) => (e) => setField(field, e.target.value);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatus("submitting");
    setBadInstagram(false);
    const sentForm = e.currentTarget;
    try {
      await api.post("/business-suggestions", { ...form, photo_urls: photos, own_business: true }, ...(await humanCheck("business_suggestion", e.currentTarget)));
      // MEH-4406 item 4: the /join funnel's second exit (a sample page on
      // request, MEH-4399). No form content, only that it was sent.
      trackEvent("own_page_requested");
      sentRef.current = true;
      setStatus("success");
    } catch (err) {
      setRefusal(refusalText(err) || robotRefusal(err) || fieldRefusal(err));
      if (isInstagramRefusal(err)) {
        setBadInstagram(true);
        const field = sentForm.querySelector('[data-channel="instagram"]');
        field?.focus({ preventScroll: true });
        field?.scrollIntoView?.({ block: "center" });
      }
      setStatus("error");
    }
  };

  if (status === "success") {
    return (
      <section>
        <div className="max-w-2xl mx-auto px-4 py-16">
          <DoneMessage
            heading="page"
            testId="own-request-success"
            title={t("own.success_title")}
            body={t("own.success")}
            secondary={{ href: "/", label: tHome("home") }}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="min-h-svh">
      <div className="max-w-2xl mx-auto px-4 py-16">
        <div className={`md:p-8 ${WIDE_PANEL}`}>
          <RecommendTitle>{t("own.title")}</RecommendTitle>
          <p className="text-fg-muted text-start mb-8">{t("own.subtitle")}</p>

          <form onSubmit={handleSubmit} onFocus={() => startHumanCheck("business_suggestion")} onChange={() => startHumanCheck("business_suggestion")} data-testid="own-request-form" data-chat-hide="">
            <Input
              id="own-name"
              label={t("field_name_label")}
              value={form.name}
              onChange={set("name")}
              {...serverTextLimit(formServerConstants.field_max.BusinessSuggestionCreate.name)}
              required
            />
            <div className="mt-4">
              {/* Required: the link goes to this number, and the /v/ page
                  claims with a code sent to it (MEH-4370). The server holds
                  the same rule (422). Right under the name (Sapir 22/12): the
                  two required fields come first, not after the optional ones. */}
              <PhoneField
                id="own-phone"
                autoComplete="tel"
                label={t("own.field_phone_label")}
                value={form.phone}
                onChange={set("phone")}
                required
              />
            </div>
            <div className="mt-4">
              {/* Sapir 13/12 (MEH-4399): not required; the admin finds the
                  city from the links when it is missing. */}
              <CitySearch
                id="own-city"
                label={t("own.field_city_label")}
                labelVisible
                value={form.city}
                onChange={(next) => setForm((prev) => ({ ...prev, city: next }))}
              />
            </div>
            <div className="mt-4 space-y-4">
              {/* Sapir 07/12: the same contact fields as the dashboard's
                  «ערוצי קשר», none of them required. Their helpers speak to a
                  business that already has a page, so they are left out. */}
              {/* Sapir 22/12: every optional field says «(לא חובה)», so only
                  the starred name and WhatsApp read as required. */}
              <ContactChannelFields
                values={form}
                onChange={setField}
                fields={CHANNELS}
                helpers={false}
                errorFor={(field) => (field === "instagram" && badInstagram && status === "error" ? (refusal ?? undefined) : undefined)}
                labels={{
                  instagram: t("own.field_instagram_label"),
                  website: t("own.field_website_label"),
                  contact_email: t("own.field_email_label"),
                  facebook: t("own.field_facebook_label"),
                }}
              />
            </div>
            <div className="mt-4">
              {/* Sapir 07/12: a business may show itself in several places
                  (Facebook, Wolt, a second Instagram) — one per line, at most
                  10 (the server holds the cap). */}
              <Textarea
                id="own-extra-links"
                label={t("own.field_more_links_label")}
                value={form.extra_links}
                onChange={set("extra_links")}
                {...serverTextLimit(formServerConstants.field_max.BusinessSuggestionCreate.extra_links)}
                rows={3}
                dir="ltr"
              />
            </div>
            <div className="mt-4">
              {/* Sapir 13/12 (MEH-4399): up to 3 photos, optional. The same
                  picker as a review's, pointed at the request upload route
                  (no account needed; only the admin sees them). */}
              <p id="own-photos-label" className="mb-1.5 text-sm font-medium text-text">
                {t("own.field_photos_label")}
              </p>
              <ReviewPhotoPicker
                value={photos}
                onChange={setPhotos}
                onBusy={setPhotoBusy}
                kind="request"
                max={MAX_REQUEST_PHOTOS}
                hint={t("own.field_photos_hint")}
                labelledBy="own-photos-label"
              />
            </div>

            <HoneypotField id="own-company" value={form.company} onChange={set("company")} />

            {status === "error" && !(badInstagram && refusal) && (
              <InlineMessage className="mt-4" data-testid="own-request-error">
                {refusal || t("error_generic")}
              </InlineMessage>
            )}

            <Button
              type="submit"
              disabled={status === "submitting" || photoBusy}
              data-testid="own-request-submit"
              variant="primary"
              size="lg"
              className="mt-6 w-full"
            >
              {status === "submitting" ? tContact("submit_loading") : t("own.submit")}
            </Button>

            <PrivacyNotice />
          </form>
        </div>
      </div>
    </section>
  );
}
