// @ts-check
"use client";

/**
 * Module:   RecommendClient
 * Purpose:  The public form a visitor uses to recommend a business that is not
 *           on Mehamakor yet. Posts to POST /business-suggestions, which files
 *           it as an outreach lead for the team to work by hand.
 * Touches:  POST /business-suggestions (anonymous or authenticated).
 * Does NOT: publish anything, create a producer, or tell the visitor whether
 *           the business is already in the outreach queue — every outcome
 *           renders the same success panel, because the endpoint answers the
 *           same body either way (see business_suggestions.py).
 * Related:  app/[locale]/contact/ContactClient.jsx (the public-form pattern
 *           this follows); components/CitySearch.jsx (MEH-1767 canonical
 *           component); backend/app/routers/business_suggestions.py.
 * History:  MEH-2633 (creation, chunk B); MEH-2642 (the email field is gone:
 *           the update opt-in shows only to a signed-in visitor, and the
 *           server uses the account address).
 *
 * THE FIVE STATES (CLAUDE.md conditional-UI rule)
 * -----------------------------------------------
 *   idle          form, nothing pending
 *   submitting    button disabled + "בשליחה…"; blocks a double submit
 *   success       form replaced by the thank-you panel
 *   error         form kept, generic message above the button
 *   rate_limited  form kept, its OWN message (429) — deliberately not folded
 *                 into `error`, because "try again in an hour" and "try again
 *                 in a moment" are opposite instructions
 *
 * `error_contact_missing` is a sixth, FIELD-level message rather than a form
 * state: it is caught client-side so a visitor who filled nothing in the
 * contact group is told immediately instead of after a round trip. The server
 * enforces the same rule (422), so disabling JS does not bypass it.
 */

import { WIDE_PANEL } from "@/components/ui/surface-look";
import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import { ArrowLeft } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import Input from "@/components/ui/Input";
import Box from "@/components/ui/Box";
import PhoneField from "@/components/ui/PhoneField";
import { AutofillScope } from "@/components/ui/autofill-scope";
import CitySearch from "@/components/CitySearch";
import CollectionNotice from "@/components/CollectionNotice";
import api from "@/lib/api";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check"; // MEH-4467
import { fieldRefusal, isInstagramRefusal } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import Button from "@/components/ui/Button";
import DoneMessage from "@/components/ui/DoneMessage";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import ShareClient from "@/app/[locale]/share/ShareClient";
import { HoneypotField, PrivacyNotice, RecommendTitle } from "./RecommendFormParts";
import InlineMessage from "@/components/ui/InlineMessage";
import { useAccountPrefill } from "@/lib/use-account-prefill";
import { useResetAfterSend } from "@/lib/use-reset-after-send";
import { useUrlSearch } from "@/lib/use-client-store";
import Checkbox from "@/components/ui/Checkbox";
import SHARED from "@/lib/server-constants.json";
import FORM_SHARED from "@/lib/server-form-constants.json";

// The recommender's own fields → account field (MEH-3112). Never the
// business fields: those describe someone else.
// MEH-2642: name only — the address is never typed or sent; the server
// reads the verified account email.
/** @type {Record<string, import("@/lib/use-account-prefill").AccountField>} */
const SUGGESTER_PREFILL = { suggester_name: "name" };

const EMPTY = {
  name: "",
  city: "",
  instagram: "",
  phone: "",
  website: "",
  reason: "",
  suggester_name: "",
  // MEH-2642: no suggester_email — the server takes the address from the
  // signed-in account only, so the form no longer collects one.
  wants_update: false,
  company: "",
};

// MEH-2827 PR 4: the zero-result links arrive with ?name= / ?city=. A query
// string is visitor-controlled text, so it is reduced to one plain line:
// control characters and angle brackets dropped, whitespace collapsed, capped.
// React escapes on render either way; this keeps the FIELD clean, since the
// value is what gets posted.
const PREFILL_CAP = { name: 200, city: 80 };

function prefillValue(raw, cap) {
  if (typeof raw !== "string") return "";
  const plain = Array.from(raw, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127 || ch === "<" || ch === ">" ? " " : ch;
  }).join("");
  // Capped on code points (Array.from), so an emoji at the boundary is never
  // cut into half a surrogate pair.
  return Array.from(plain.replace(/\s+/g, " ").trim())
    .slice(0, cap)
    .join("")
    .trim();
}

/** A host with a dot and no spaces: «אין לי» is not a website. */
function looksLikeSite(url) {
  if (/\s/.test(url)) return false;
  try {
    return /[^.]\.[^.]{2,}$/.test(new URL(url).hostname);
  } catch {
    // not a URL: not a site
    return false;
  }
}

// focus() alone may leave a field it takes to be in view under the sticky
// header, so the field is also brought to the middle, as the event form does.
function showField(form, id) {
  const field = form.querySelector(`#${id}`);
  field?.focus({ preventScroll: true });
  field?.scrollIntoView?.({ block: "center" });
}

export default function RecommendClient() {
  const t = useTranslations("recommend");
  // REUSES contact's approved strings rather than adding copy: the submitting
  // label and the privacy line are identical in meaning on both forms, and one
  // owner per string is the house rule (ContactClient.jsx:22-24 does the same
  // with two other namespaces).
  const tCommon = useTranslations("common");
  const tContact = useTranslations("contact");
  // MEH-2633 (Sapir 04/11): the notice-at-collection line. It lives in the
  // shared privacy namespace with the other seven, because the RULE is
  // site-wide even though the sentence is per-surface.
  const tNotice = useTranslations("privacy.collection_notice");
  // MEH-2827 PR 5: the owner line under the subtitle (recommend a store /
  // sign up your store, side by side).
  const tJoin = useTranslations("join");
  // MEH-2642: same context BusinessCtaLink reads in this tree (it is always
  // under AuthProvider). null = signed out.
  const user = useAuth().user ?? null;
  // The server uses the account address only once it is verified, so the
  // opt-in is offered only then — otherwise the success panel would promise
  // an email nobody will send.
  const canGetUpdate = Boolean(user?.email_verified);
  const [form, setForm] = useState(EMPTY);
  const refillFromAccount = useAccountPrefill(setForm, SUGGESTER_PREFILL);
  const [status, setStatus] = useState("idle");
  const [refusal, setRefusal] = useState(/** @type {string | null} */ (null)); // MEH-4467
  const [badInstagram, setBadInstagram] = useState(false);
  const [contactError, setContactError] = useState(false);
  // 24/12/2026: our own message under an empty required field, in the page's
  // language, instead of the browser's bubble.
  const [missing, setMissing] = useState({ name: false, city: false });
  const [badSite, setBadSite] = useState(false);
  // Captured at submit time: the success copy differs by whether an update was
  // asked for, and clearing the form must not retroactively change the panel.
  const [thanked, setThanked] = useState(false);
  // The page is kept alive on the way out: next visit opens on the form (its
  // fields were already emptied by the send).
  const sentRef = useResetAfterSend(() => setStatus("idle"));

  // Typing in a field takes its message away.
  const set = (field) => (e) => {
    setForm({ ...form, [field]: e.target.value });
    if (field === "name") setMissing((prev) => ({ ...prev, name: false }));
    if (field === "website") setBadSite(false);
  };

  // Seeded in render, not via useSearchParams: that
  // hook would need a Suspense boundary in page.js, which is outside this
  // change. A prefill never overwrites what the visitor already typed.
  // Keyed on the two prefill values, so another param added to the address
  // (utm, replaceState) does not seed again.
  const q = new URLSearchParams(useUrlSearch());
  const name = prefillValue(q.get("name"), PREFILL_CAP.name);
  const city = prefillValue(q.get("city"), PREFILL_CAP.city);
  const prefillKey = name || city ? `${name}\n${city}` : "";
  const [seededFrom, setSeededFrom] = useState("");
  if (prefillKey !== seededFrom) {
    setSeededFrom(prefillKey);
    if (prefillKey) {
      setForm((prev) => ({
        ...prev,
        name: prev.name || name,
        city: prev.city || city,
      }));
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    const hasContact = Boolean(
      form.instagram.trim() || form.phone.trim() || form.website.trim()
    );
    setContactError(!hasContact);
    const empty = { name: !form.name.trim(), city: !form.city.trim() };
    setMissing(empty);
    if (empty.name || empty.city) {
      const id = empty.name ? "recommend-name" : "recommend-city";
      showField(e.currentTarget, id);
      return;
    }
    if (!hasContact) {
      showField(e.currentTarget, "recommend-instagram");
      return;
    }

    // `noValidate` also drops the browser's address check, and an address
    // typed without a scheme («example.co.il») is a website too.
    const site = form.website.trim();
    const website = site && !/^https?:\/\//i.test(site) ? `https://${site}` : site;
    const siteWrong = Boolean(site) && !looksLikeSite(website);
    setBadSite(siteWrong);
    if (siteWrong) {
      showField(e.currentTarget, "recommend-website");
      return;
    }

    setStatus("submitting");
    setBadInstagram(false);
    const sentForm = e.currentTarget;
    try {
      const wantsUpdate = canGetUpdate && form.wants_update;
      await api.post("/business-suggestions", { ...form, website, wants_update: wantsUpdate }, ...(await humanCheck("business_suggestion", e.currentTarget)));
      setThanked(wantsUpdate);
      sentRef.current = true;
      setStatus("success");
      setForm(EMPTY);
      refillFromAccount();
    } catch (err) {
      setRefusal(robotRefusal(err) || fieldRefusal(err));
      if (isInstagramRefusal(err)) {
        setBadInstagram(true);
        showField(sentForm, "recommend-instagram");
      }
      setStatus(err.response?.status === 429 ? "rate_limited" : "error");
    }
  };

  if (status === "success") {
    return (
      // MEH-2827 PR 5: no min-h-svh — the share section follows the
      // thank-you panel, so a full-screen floor would only add an empty band.
      <section>
        <div className="max-w-2xl mx-auto px-4 py-16">
          <DoneMessage
            heading="page"
            testId="recommend-success"
            title={t("success_title")}
            body={thanked ? t("success_wants_update") : t("success")}
          />
          <ShareClient />
        </div>
      </section>
    );
  }

  return (
    <section className="min-h-svh">
      <div className="max-w-2xl mx-auto px-4 py-16">
        <div className={`md:p-8 ${WIDE_PANEL}`}>
          {/* MEH-2827: the standard page title (RecommendFormParts.jsx). */}
          <RecommendTitle>{t("title")}</RecommendTitle>
          <p className="text-fg-muted text-start mb-8">{t("subtitle")}</p>

          {/* `noValidate` (24/12/2026): handleSubmit is the empty-field gate for
              the name and the city, so the two messages are ours and in Hebrew.
              DO NOT drop that check: without it an empty name posts and comes
              back 422 as the generic error (adversarial review, MEH-2015). */}
          {/* MEH-4467: the form is about ANOTHER business (name, city, phone, Instagram);
              the visitor's own name field sets autoComplete="name" and wins. */}
          <AutofillScope>
          <form onSubmit={handleSubmit} onFocus={() => startHumanCheck("business_suggestion")} onChange={() => startHumanCheck("business_suggestion")} noValidate data-testid="recommend-form" data-chat-hide="">
            <Input
              id="recommend-name"
              label={t("field_name_label")}
              value={form.name}
              onChange={set("name")}
              error={missing.name ? t("error_name_missing") : undefined}
              {...serverTextLimit(FORM_SHARED.field_max.BusinessSuggestionCreate.name)}
              required
            />

            {/* MEH-1767 canonical component — a hand-rolled city input is what
                put a city outside the map filter (MEH-1455). */}
            <div className="mt-4">
              <CitySearch
                id="recommend-city"
                label={t("field_city_label")}
                labelVisible
                required
                value={form.city}
                onChange={(next) => {
                  setForm((prev) => ({ ...prev, city: next }));
                  setMissing((prev) => ({ ...prev, city: false }));
                }}
                aria-invalid={missing.city || undefined}
                aria-describedby={missing.city ? "recommend-city-error" : undefined}
              />
              {missing.city && (
                <InlineMessage id="recommend-city-error" className="mt-1">
                  {t("error_city_missing")}
                </InlineMessage>
              )}
            </div>

            {/* Screen review 1/1/2027: the three ways to reach the business are
                one box, so they read as "one of these", not three more fields. */}
            <Box as="fieldset" tone="sand" corner="card" bare
              className="mt-6 p-4"
              aria-describedby={contactError ? "recommend-contact-error" : undefined}
            >
              {/* float: a legend otherwise sits on the box's top edge. */}
              <legend className="float-start w-full text-sm font-medium text-text">
                {t("field_contact_label")}
              </legend>
              <p className="clear-both pt-1 text-xs text-fg-muted mb-2">{t("field_contact_hint")}</p>
              <Input
                id="recommend-instagram"
                label={t("field_instagram_label")}
                value={form.instagram}
                onChange={set("instagram")}
                dir="ltr"
                maxLength={SHARED.instagram_max}
                error={badInstagram && status === "error" ? (refusal ?? undefined) : undefined}
              />
              <div className="mt-3">
                <PhoneField
                  id="recommend-phone"
                  value={form.phone}
                  onChange={set("phone")}
                />
              </div>
              <div className="mt-3">
                <Input
                  id="recommend-website"
                  type="url"
                  label={t("field_website_label")}
                  value={form.website}
                  onChange={set("website")}
                  error={badSite ? t("error_website_invalid") : undefined}
                  // Room for the «https://» added on send.
                  maxLength={FORM_SHARED.field_max.BusinessSuggestionCreate.website - "https://".length}
                />
              </div>
              {/* The rule is about the GROUP — any one of the three satisfies
                  it — so the message belongs to the fieldset, not to a field.
                  It was first hung on `error` of the instagram Input, which
                  red-bordered that one box and read as "instagram is invalid",
                  contradicting the hint right above it. Caught by reading the
                  375 capture (rule 23), not by any test. role="alert" so it is
                  announced; aria-describedby ties it to the whole group. */}
              {contactError && (
                <p
                  id="recommend-contact-error"
                  role="alert"
                  className="mt-2 text-sm text-error"
                  data-testid="recommend-contact-error"
                >
                  {t("error_contact_missing")}
                </p>
              )}
            </Box>

            <p className="mt-8 mb-3 font-semibold text-text">{tCommon("more_optional")}</p>
            <div>
              <Input
                id="recommend-reason"
                label={t("field_reason_label")}
                value={form.reason}
                onChange={set("reason")}
                {...serverTextLimit(FORM_SHARED.field_max.BusinessSuggestionCreate.reason)}
              />
            </div>
            <div className="mt-4">
              <Input
                id="recommend-suggester-name"
                autoComplete="name"
                label={t("field_suggester_name_label")}
                value={form.suggester_name}
                onChange={set("suggester_name")}
                {...serverTextLimit(FORM_SHARED.field_max.BusinessSuggestionCreate.suggester_name)}
              />
            </div>
            {/* MEH-2642 (Sapir 14/11, option 2): no email field. A typed
                address was never verified, so anyone could have put a
                stranger's address on a lead and had our mail sent there. The
                update opt-in is offered only to a signed-in visitor, and the
                server uses the account's address. A guest still recommends,
                with no update. */}
            {canGetUpdate && (
              <div className="mt-4">
                <Checkbox
                  className="flex items-center gap-2 text-sm text-text"
                  checked={form.wants_update}
                  onChange={(e) => setForm({ ...form, wants_update: e.target.checked })}
                  data-testid="recommend-wants-update"
                >
                  {t("wants_update_label")}
                </Checkbox>
                {/* Privacy Protection Law Amendment 13 §11: the notice sits AT
                    the point of collection — now the opt-in, since that is
                    what makes us use the account address — and states purpose
                    + who it does not go to. Wording approved 04/11, unchanged.
                    The link label is surface-owned (`recommend.privacy_link`):
                    the approved text is «מדיניות הפרטיות», while the shared
                    register-page label reads «למדיניות הפרטיות». */}
                <CollectionNotice
                  message={tNotice("business_suggestion")}
                  linkLabel={t("privacy_link")}
                  testId="recommend-collection-notice"
                />
              </div>
            )}

            <HoneypotField id="company" value={form.company} onChange={set("company")} />

            {status === "error" && !(badInstagram && refusal) && (
              <InlineMessage className="mt-4" data-testid="recommend-error">
                {refusal || t("error_generic")}
              </InlineMessage>
            )}
            {status === "rate_limited" && (
              <InlineMessage className="mt-4" data-testid="recommend-rate-limited">
                {t("error_rate_limited")}
              </InlineMessage>
            )}

            <Button
              type="submit"
              disabled={status === "submitting"}
              data-testid="recommend-submit"
              variant="primary" size="lg" className="mt-6 w-full"
            >
              {status === "submitting" ? tContact("submit_loading") : t("submit")}
            </Button>

            <PrivacyNotice />
          </form>
          </AutofillScope>
          {/* MEH-2827 PR 5 — owner line (Too Good To Go: «recommend a store»
              beside «sign up your store»). A text link, not a button, so the
              form stays the primary action. BusinessCtaLink: a producer sees
              «לוח הבקרה שלי», an admin sees no link. */}
          <Box as="p" corner="card" className="mt-8 p-4 flex flex-wrap items-baseline gap-x-2 text-base text-start" data-testid="recommend-owner-line">
            <span className="text-fg-muted">{t("owner_line")}</span>{" "}
            <BusinessCtaLink
              href="/join"
              data-testid="recommend-owner-link"
              className="inline-flex items-center gap-1 min-h-touch font-semibold text-primary hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {tJoin("cta")}
              <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
            </BusinessCtaLink>
          </Box>
        </div>
        <ShareClient line />
      </div>
    </section>
  );
}
