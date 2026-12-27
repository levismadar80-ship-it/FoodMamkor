// @ts-check
"use client";

/**
 * Module:   EventForm
 * Purpose:  Shared create/edit form for producer events. Owns the form state,
 *           image upload, and submit (POST /events on create, PUT /events/{id}
 *           on edit). Extracted from events/new/page.js for MEH-1405 so the new
 *           manage/edit page can reuse the exact fields + validation.
 * Touches:  POST /upload/image (cover), POST|PUT /events.
 * Does NOT: own page chrome (breadcrumb, heading, the pending-approval screen) —
 *           the consuming page renders those and passes onSuccess/onCancel.
 * Related:  app/[locale]/producer/dashboard/events/new/page.js (create wrapper),
 *           events/[id]/edit/page.js (edit wrapper), components/AddressSearch.jsx.
 * History:  MEH-1405 (extraction); MEH-1404 (AddressSearch + lat/lng, moved here);
 *           MEH-1809 (client-side required/range validation, inline per field
 *           via ui/Input + focus to the first invalid one — the top banner now
 *           carries server/network errors only);
 *           MEH-2932 (pick one of the business's SAVED locations instead of
 *           retyping it — see the saved-locations block below);
 *           MEH-3751 (create mode opens with «יש לכם מודעה על האירוע?»,
 *           FormFillBox: a pasted post fills the fields as a draft, nothing is
 *           saved until the owner presses publish);
 *           MEH-3873 (`adminProducerId`: the same form, saved by an admin for
 *           that business through /admin/producers/{id}/events and
 *           /admin/events/{id}, with a required «בית העסק אישר» box whose
 *           value goes out as `owner_consent: true`);
 *           MEH-4467, 23/12/2026 (one page in three titled parts, ui/FormSection;
 *           the saved places and the sign-up options fold to the one picked;
 *           no «?» beside each field. Same fields, checks and payload).
 */

import { useState } from "react";
import { OrganicHint, PriceVatHint } from "@/components/dashboard/ListingHints";
import { useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react";
import api from "@/lib/api";
import { createOnce } from "@/lib/create-once";
import { detailToMessage, isUnverifiedEmailError } from "@/lib/errors";
import useImageUpload from "@/lib/image-upload";
import { showToast } from "@/lib/toast";
import Input from "@/components/ui/Input";
import DateField from "@/components/ui/DateField";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import UnverifiedEmailNotice from "@/components/UnverifiedEmailNotice";
import CollectionNotice from "@/components/CollectionNotice";
import { EVENT_CATEGORIES as CATEGORY_KEYS } from "@/lib/event-categories";
import SubmitCancelRow from "@/components/SubmitCancelRow";
import RegistrationMethodField from "@/components/RegistrationMethodField";
import InlineMessage from "@/components/ui/InlineMessage";
import revealOnMount from "@/lib/reveal-on-mount";
import FormFillBox from "@/components/FormFillBox";
import Checkbox from "@/components/ui/Checkbox"; // MEH-3873
import EventPlaceField, { useEventPlace, EVENT_PLACE_ID } from "@/components/EventPlaceField";
import FormSection from "@/components/ui/FormSection";
import EventRepeatField, { repeatProblem } from "@/components/EventRepeatField"; // MEH-4082
import { formKey, useKeptDraft } from "@/lib/use-kept-draft";
import { useChanged } from "@/lib/use-changed";
import { applyEventDraft, eventDraftKeys } from "@/lib/event-draft";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import Pressable from "@/components/ui/Pressable";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190
import { withSeen } from "@/lib/use-seen";
import { scrollBehavior } from "@/lib/reduced-motion";
import { fieldSetter } from "@/lib/field-setter";
import { MARKET } from "@/lib/site-region";
import OptionalMark from "@/components/ui/OptionalMark";
import SHARED from "@/lib/server-constants.json";
import FORM_SHARED from "@/lib/server-form-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";

const DEFAULTS = {
  title: "",
  description: "",
  event_date: "",
  event_time: "",
  end_time: "", // MEH-2469
  location: "",
  lat: null,
  lng: null,
  city: "",
  image_url: "",
  // MEH-2013: "קטגוריה *" is marked required and the server enforces it
  // (schemas.py EventCreate.category, min_length=1) — but pre-filling "אחר"
  // meant the gate was satisfied by a catch-all nobody chose. Same class as
  // ExperienceForm's location_type: "home".
  category: "",
  price: 0,
  // MEH-4423: «מחיר בפנייה» — off by default, so a new event stays free.
  price_on_request: false,
  max_participants: "",
  // MEH-2766: «איך נרשמים?» — a new event defaults to the on-site form.
  registration_method: "site_form",
  registration_url: "",
};

function seed(initial) {
  if (!initial) return DEFAULTS;
  return {
    title: initial.title ?? "",
    description: initial.description ?? "",
    event_date: initial.event_date ?? "",
    // EventOut.event_time is "HH:MM:SS"; the <input type=time> wants "HH:MM".
    event_time: initial.event_time ? String(initial.event_time).slice(0, 5) : "",
    end_time: initial.end_time ? String(initial.end_time).slice(0, 5) : "", // MEH-2469
    location: initial.location ?? "",
    lat: initial.lat ?? null,
    lng: initial.lng ?? null,
    city: initial.city ?? "",
    image_url: initial.image_url ?? "",
    // MEH-2013: no "אחר" fallback here either — an existing event with no
    // category has to be given one, not silently stamped catch-all on save.
    category: initial.category ?? "",
    price: initial.price ?? 0,
    price_on_request: Boolean(initial.price_on_request), // MEH-4423
    max_participants: initial.max_participants ?? "",
    registration_method: initial.registration_method ?? "site_form",
    registration_url: initial.registration_url ?? "",
  };
}

// MEH-1809: the fields the browser used to police via native `required` / `min`
// attributes. The form is `noValidate` now, so these checks replace them — all
// evaluated together, each landing on its own field. Order = DOM order, which is
// what makes "focus the first invalid field" mean the topmost one.
// MEH-2013: city + category join in DOM order (both sit between the date and
// price inputs), so "first invalid" still means topmost. MEH-4467: category
// moved up, right after the title.
const EVENT_FIELD_ORDER = [
  "title",
  "category",
  "event_date",
  "end_time",
  "repeat_until", // MEH-4082
  "city",
  "price",
  "max_participants",
  "registration_url",
];

// `type="url"` rejects "abc" and "www.example.com" but ACCEPTS "javascript:…"
// and "data:…" — measured in Chromium, not assumed. This mirrors that exactly,
// so the boundary is restored and nothing more: registration_url reaches an
// href (EventDetailClient.jsx:157) with no backend validation of any kind
// (schemas.py:2937), and closing the scheme hole is a security fix that needs
// its own ticket rather than a quiet ride-along here.
function isNativeValidUrl(value) {
  try {
    new URL(value);
    return true;
  } catch {
    // not a URL
    return false;
  }
}

const isWholeNumber = (value) => Number.isInteger(Number(value));

function validateEventForm(f, t, tReg) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!f.title.trim()) errors.title = t("error_title_required");
  if (!f.event_date) errors.event_date = t("error_date_required");
  // MEH-2013: both are labelled `*`. `city` was enforced nowhere; `category`
  // WAS enforced server-side, but the form is noValidate so the native
  // `required` on the <select> is dead — the only failure path was a raw 422
  // with no message beside the field.
  // MEH-2469: same rule as the server (schemas.py event_end_time_problem):
  // an end time needs a start time and must be after it. "HH:MM" strings
  // compare correctly as text.
  if (f.end_time && (!f.event_time || f.end_time <= f.event_time)) {
    errors.end_time = t("error_end_time_after_start");
  }
  if (!f.city.trim()) errors.city = t("error_city_required");
  if (!f.category) errors.category = t("error_category_required");
  if (f.price !== "" && !f.price_on_request) {
    if (Number(f.price) < 0) errors.price = t("error_price_negative");
    // EventCreate.price is `int` — a fractional value 422s with an opaque
    // banner, which is what the browser's implicit step=1 used to prevent.
    else if (!isWholeNumber(f.price)) errors.price = t("error_whole_number");
  }
  if (f.max_participants !== "" && f.registration_method !== "none") {
    if (Number(f.max_participants) < 1) errors.max_participants = t("error_max_participants_min");
    else if (!isWholeNumber(f.max_participants)) errors.max_participants = t("error_whole_number");
  }
  // MEH-2766: the URL is asked for (and sent) only when the owner picked the
  // external link; the server rejects external_url without one.
  if (f.registration_method === "external_url") {
    const url = f.registration_url.trim();
    if (!url) errors.registration_url = tReg("external_needs_url");
    else if (!isNativeValidUrl(url)) errors.registration_url = t("error_invalid_url");
  }
  return errors;
}

/**
 * @param {object} props
 * @param {"create"|"edit"} [props.mode]
 * @param {object|null} [props.initial]  event (EventOut) to prefill in edit mode
 * @param {(data:object)=>void} props.onSuccess  called with the created/updated event
 * @param {string} [props.cancelHref]  where the cancel link points
 * @param {boolean} [props.emailUnverified]  MEH-2918: show the verify notice up front
 * @param {string|null} [props.adminProducerId]  MEH-3873: an admin writes for this business
 * @param {boolean} [props.consentAtPublish]  MEH-4181: an ownerless draft — no consent box; the business approves the event with the page
 * @param {() => void} [props.onCancel]  MEH-3873: cancel in place instead of the cancel link
 */
// MEH-2918: emailUnverified (from the page's useAuth) shows the verify notice
// up front; a 403 still shows it (and re-mounts it focused) when the prop is stale.
export default function EventForm({ mode = "create", initial = null, onSuccess, cancelHref = "/producer/dashboard", emailUnverified = false, adminProducerId = null, consentAtPublish = false, onCancel = undefined }) {
  const t = useTranslations("sweep_tail.event_new");
  const tReg = useTranslations("registration.form");
  const tCat = useTranslations("events.categories");
  const tForm = useTranslations("events.form"); // MEH-3751
  // MEH-1981: notice-at-collection (copy approved verbatim 02/09, rule 22).
  const tNotice = useTranslations("privacy.collection_notice");
  const tPrivacyLink = useTranslations("auth.register.consumer.terms");
  const tAdmin = useTranslations("admin.business_events"); // MEH-3873
  const tRepeat = useTranslations("events.form.repeat"); // MEH-4082
  const tPrice = useTranslations("product_price"); // MEH-4423
  const tExp = useTranslations("experiences.new"); // MEH-4467: «שעת התחלה» and the price hint, one key for the two forms
  // MEH-4082: «האירוע חוזר כל שבוע» — a new event only; each week is its own row.
  // Leaving the page unsaved keeps what she wrote; «ביטול» drops it.
  // `of`: the choice belongs to the event it was made on, not to the next new one.
  const draftKey = formKey("event", adminProducerId, mode, initial);
  const [{ on: repeat, until: repeatUntil }, setRepeatChoice, forgetRepeat] = useKeptDraft(`${draftKey}:repeat`, { on: false, until: "", of: seed(initial) });
  // MEH-3873: the admin's confirmation that the business agreed, every save.
  const [ownerConsent, setOwnerConsent] = useState(false);

  const [form, setForm, forgetForm] = useKeptDraft(draftKey, seed(initial));
  const changed = useChanged(
    { form, repeat, repeatUntil },
    { form: seed(initial), repeat: false, repeatUntil: "" },
  );
  const forget = () => {
    forgetForm();
    forgetRepeat();
  };
  const place = useEventPlace({ adminProducerId, hasPlace: Boolean(form.location || form.city) });
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [unverifiedHits, setUnverifiedHits] = useState(0); // MEH-2918: 403 count, re-mounts the notice
  const [submitting, setSubmitting] = useState(false);
  const { uploading, pick } = useImageUpload({ words: { failed: t("image_upload_error") }, onError: (m) => m && showToast.error(m) });

  const isEdit = mode === "edit";
  // MEH-3751: a draft replaces what it fills; a drafted address is no longer
  // a saved point, and a filled field stops showing its old error.
  const onDraft = (draft) => {
    const filled = eventDraftKeys(draft);
    setForm((f) => applyEventDraft(f, draft));
    if (filled.includes("location") || filled.includes("city")) place.markEdited();
    setFieldErrors((errs) => {
      const next = { ...errs };
      for (const key of filled) delete next[key];
      return next;
    });
  };
  const update = fieldSetter(setForm, setFieldErrors);

  // MEH-988: click-to-upload replaces the raw Cloudinary-URL input.
  const handleImageUpload = (e) => pick(e, (image_url) => setForm((f) => ({ ...f, image_url })));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setUnverifiedHits(0);

    const errors = validateEventForm(form, t, tReg);
    if (adminProducerId && !consentAtPublish && !ownerConsent) errors.owner_consent = tAdmin("consent_required");
    const repeatIssue = !isEdit && repeat ? repeatProblem(form.event_date, repeatUntil) : null;
    if (repeatIssue) {
      errors.repeat_until = repeatIssue === "until_required" ? t("error_date_required") : tRepeat(`error_${repeatIssue}`);
    }
    if (Object.keys(errors).length > 0) {
      const firstInvalid = [...EVENT_FIELD_ORDER, "owner_consent"].find((field) => errors[field]);
      // MEH-4467: no place picked yet, so the city field is not on screen: the
      // list opens and its row takes the focus.
      const pickPlace = firstInvalid === "city" && !place.fieldsShown;
      if (errors.city && !place.fieldsShown) {
        errors.city = t("error_place_required");
        place.setOpen(true);
      }
      setFieldErrors(errors);
      const el = document.getElementById(pickPlace ? EVENT_PLACE_ID : firstInvalid);
      el?.focus();
      el?.scrollIntoView?.({ behavior: scrollBehavior(), block: "center" });
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        // MEH-2013: required on both sides now — validateEventForm has already
        // rejected an empty/whitespace value by the time we get here.
        city: form.city.trim(),
        // MEH-4423: «מחיר בפנייה» holds no price (the server clears it too).
        price: form.price_on_request ? 0 : Number(form.price) || 0,
        price_on_request: Boolean(form.price_on_request),
        // MEH-4080: «בלי הרשמה» has no places (the server drops a cap too).
        max_participants: form.registration_method !== "none" && form.max_participants ? Number(form.max_participants) : null,
        event_time: form.event_time || null,
        end_time: form.end_time || null, // MEH-2469
        registration_url:
          form.registration_method === "external_url" ? form.registration_url.trim() || null : null,
        ...(!isEdit && repeat ? { repeat_weekly_until: repeatUntil } : {}), // MEH-4082
      };
      // MEH-4181: on an ownerless draft the consent is left out; the server
      // allows that only there, and the consent is recorded at publish.
      const adminBody = consentAtPublish ? payload : { ...payload, owner_consent: true };
      const r = adminProducerId
        ? isEdit
          ? await api.put(`/admin/events/${initial.id}`, withSeen(adminBody, initial))
          : await createOnce("event", { ...adminBody, producer_id: adminProducerId }, (once) => api.post(`/admin/producers/${adminProducerId}/events`, adminBody, once))
        : isEdit
          ? await api.put(`/events/${initial.id}`, withSeen(payload, initial))
          : await createOnce("event", payload, (once) => api.post("/events", payload, once));
      // MEH-3213: awaited, so the button stays disabled while the page decides
      // where to land (events/new may still be asking for the business status).
      // MEH-4082: a weekly repeat says how many events it made.
      if (r.data?.repeat_count > 1) showToast.success(tRepeat("created", { count: r.data.repeat_count }));
      forget();
      await onSuccess?.(r.data);
    } catch (err) {
      if (isUnverifiedEmailError(err)) {
        setUnverifiedHits((h) => h + 1);
      } else {
        setError(detailToMessage(err.response?.data?.detail) || t("error_generic"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      {(unverifiedHits > 0 || emailUnverified) && <UnverifiedEmailNotice key={unverifiedHits} live={unverifiedHits > 0} focusOnMount={unverifiedHits > 0} className="mb-4" />}
      {error && (
        <InlineMessage ref={revealOnMount} as="div" variant="box" className="rounded-sm p-3 mb-4">
          {error}
        </InlineMessage>
      )}

      {/* MEH-3873 kept the box off the admin's copy (it read /producers/me);
          since 04/12 an admin reads the business's post through
          /admin/producers/{id}/ai-fill/event. Create only. */}
      {!isEdit && (
        <div className="mb-5">
          <FormFillBox form="event" title={tForm("fill.title")} intro={tForm("fill.intro")} shortIntro={tForm("fill.short")} onDraft={onDraft} producerId={adminProducerId} photo />
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <FormSection title={tForm("sections.what")}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
            <Input
              id="title"
              {...serverTextLimit(FORM_SHARED.field_max.EventCreate.title)}
              label={t("field_title_label")}
              type="text"
              required
              value={form.title}
              onChange={update("title")}
              placeholder={t("field_title_placeholder")}
              error={fieldErrors.title}
            />
            <Select
              size="md"
              id="category"
              label={t("field_category_label")}
              value={form.category}
              onChange={update("category")}
              required
              error={fieldErrors.category}
            >
              {/* MEH-2013: a disabled placeholder is what gives the select an
                  "unchosen" state at all. Without it the first real option is
                  displayed and submitting looks like a deliberate choice of it —
                  which is how "אחר" used to be picked for everyone. */}
              <option value="" disabled>
                {t("field_category_placeholder")}
              </option>
              {CATEGORY_KEYS.map((c) => (
                <option key={c.key} value={c.key}>
                  {tCat(c.labelKey)}
                </option>
              ))}
            </Select>
          </div>
          <Textarea
            id="description"
            {...serverTextLimit(SHARED.description_max)}
            label={<>{t("field_description_label")} <OptionalMark /></>}
            rows={4}
            value={form.description}
            onChange={update("description")}
            className="resize-none"
            placeholder={t("field_description_full_placeholder")}
          />
          <OrganicHint texts={[form.title, form.description]} />
          <div>
            <span className="block text-sm font-medium text-text mb-1">{t("image_label")}</span>
            {/* MEH-2546: why upload — rows show the event photo first, and only
                fall back to the owner's photo or a category tile without one. */}
            {!form.image_url && (
              <p className="text-xs text-fg-muted mb-2" data-testid="event-image-why">
                {t("image_why")}
              </p>
            )}
            {form.image_url ? (
              <div className="flex items-center gap-3">
                {/* raw img: upload preview. `form.image_url` is whatever POST /upload returned —
                    a Cloudinary secure_url OR the local /placeholder-image.png fallback
                    (upload.py:115). Mixed provenance, authenticated form chrome, 96px. */}
                {/* MEH-2031: NOT alt="" (decorative). A successful upload has no
                    live region, so this preview appearing IS the success state —
                    with an empty alt a screen-reader user is told nothing at all
                    and has to infer it from a remove button materialising nearby.
                    The field label is reused rather than inventing copy, so there
                    is no new key and the en twin already exists.
                    REUSES: components/ExperienceForm.jsx:465-476 (MEH-2012). */}
                {/* eslint-disable-next-line @next/next/no-img-element -- a form preview Cloudinary already sized; next/image would resize it a second time */}
                <img
                  src={optimizeCloudinary(form.image_url, { width: 320 })}
                  alt={t("image_label")}
                  className="w-24 h-24 object-cover rounded-sm border border-border"
                />
                <Pressable
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, image_url: "" }))}
                  className="inline-flex min-h-touch items-center gap-1 text-sm text-danger-600 hover:underline md:min-h-8"
                >
                  <X size={14} weight="bold" aria-hidden="true" />
                  {t("image_remove")}
                </Pressable>
              </div>
            ) : (
              /* MEH-2031: `sr-only`, NOT `hidden`. `hidden` is display:none, which
                 removes the input from the tab order — and the wrapping <label> is
                 not natively focusable, so the whole upload control was unreachable
                 by keyboard (WCAG 2.1.1, Level A). sr-only keeps the input focusable
                 while invisible, and `focus-within` on the wrapper renders the ring
                 the sighted keyboard user needs. Same idiom as AddressSearch.jsx:196
                 and CitiesAutocomplete.jsx:206, and the form this file's widget was
                 copied to. Four more `hidden` file inputs remain (ProductsSection
                 :811/:829, RecipeForm:290, dashboard/edit/cards.jsx:382) — inventory
                 on MEH-2031, deliberately out of this diff.
                 REUSES: components/ExperienceForm.jsx:499-514 (MEH-2012). */
              <label className="flex flex-col items-center justify-center text-center text-sm text-fg-muted border border-dashed border-border rounded-sm px-4 py-6 cursor-pointer hover:bg-green-50 transition focus-within:border-primary focus-within:ring-2 focus-within:ring-primary">
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  disabled={uploading}
                  onChange={handleImageUpload}
                />
                {uploading ? <span>{t("image_uploading")}</span> : <span>{t("image_upload_hint")}</span>}
              </label>
            )}
          </div>
        </FormSection>

        <FormSection title={tForm("sections.when_where")}>
          {/* The two hours hold four selects: in an equal half their digits were cut. */}
          <div className="grid grid-cols-1 md:grid-cols-[2fr_3fr] gap-5 items-start">
            <DateField
              size="md"
              id="event_date"
              label={t("field_date_label")}
              required
              value={form.event_date}
              onChange={(v) => update("event_date")({ target: { value: v } })}
              helperText={fieldErrors.event_date}
              invalid={Boolean(fieldErrors.event_date)}
            />
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(7rem,100%),1fr))] gap-3 items-start">
              <TimeOfDaySelect size="md" id="event_time" optional label={tExp("field_time")} value={form.event_time} onChange={(v) => update("event_time")({ target: { value: v } })} />
              {/* MEH-2469: optional end time — shown as «09:30–15:00». */}
              <TimeOfDaySelect
                size="md"
                id="end_time"
                optional
                label={t("field_end_time_label")}
                value={form.end_time}
                onChange={(v) => update("end_time")({ target: { value: v } })}
                error={fieldErrors.end_time}
              />
            </div>
          </div>
          {!isEdit && (
            <EventRepeatField
              repeat={repeat}
              until={repeatUntil}
              onRepeatChange={(/** @type {boolean} */ on) => setRepeatChoice((old) => ({ ...old, on }))}
              onUntilChange={(/** @type {string} */ until) => setRepeatChoice((old) => ({ ...old, until }))}
              error={fieldErrors.repeat_until}
            />
          )}
          <EventPlaceField
            state={place}
            value={form}
            onChange={(patch) => {
              setForm((f) => ({ ...f, ...patch }));
              // A street typed alone does not answer a missing city; picking a
              // point does answer «no place», even one saved without a city.
              if (!("location" in patch) || "city" in patch) setFieldErrors((errs) => (errs.city ? { ...errs, city: undefined } : errs));
            }}
            error={fieldErrors.city}
          />
        </FormSection>

        <FormSection title={tForm("sections.price_signup")}>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(12rem,100%),1fr))] gap-3 md:gap-5 items-start">
            <div>
              <Input
                id="price"
                label={<>{t("field_price_label")} <OptionalMark /></>}
                startAdornment={MARKET.currencySymbol}
                type="number"
                min="0"
                value={form.price_on_request ? "" : form.price}
                onChange={update("price")}
                disabled={form.price_on_request}
                error={form.price_on_request ? undefined : fieldErrors.price}
                helperText={form.price_on_request ? undefined : tExp("field_price_hint")}
              />
              {/* MEH-4423: a tasting or a class priced per request — the page
                  says «מחיר בפנייה» (the product wording), never «חינם». */}
              <Checkbox
                id="price_on_request"
                className="mt-2 text-sm"
                checked={form.price_on_request}
                onChange={(e) => {
                  const on = e.target.checked;
                  setForm((f) => ({ ...f, price_on_request: on, price: on ? 0 : f.price }));
                  setFieldErrors((errs) => (errs.price ? { ...errs, price: undefined } : errs));
                }}
                data-testid="event-price-on-request"
              >
                {tPrice("varies")}
              </Checkbox>
            </div>
            {/* MEH-4080: no sign-up → no places to cap. */}
            {form.registration_method !== "none" && (
              <Input
                id="max_participants"
                label={<>{t("field_max_participants_label_full")} <OptionalMark /></>}
                type="number"
                min="1"
                value={form.max_participants}
                onChange={update("max_participants")}
                helperText={t("field_max_participants_hint")}
                error={fieldErrors.max_participants}
              />
            )}
            <PriceVatHint className="col-span-full" show={!form.price_on_request} />
          </div>
          <RegistrationMethodField
            value={form.registration_method}
            onChange={(m) => {
              setForm((f) => ({ ...f, registration_method: m }));
              setFieldErrors((errs) => (errs.registration_url ? { ...errs, registration_url: undefined } : errs));
            }}
            url={form.registration_url}
            onUrlChange={(v) => update("registration_url")({ target: { value: v } })}
            urlError={fieldErrors.registration_url}
            businessUrl={adminProducerId ? `/admin/producers/${adminProducerId}` : undefined}
            allowNone
          />
        </FormSection>

        <CollectionNotice
          message={tNotice("event")}
          linkLabel={tPrivacyLink("privacy_link")}
          testId="event-collection-notice"
        />

        {adminProducerId && consentAtPublish && (
          <p className="text-sm text-fg-muted" data-testid="event-consent-at-publish">
            {tAdmin("consent_at_publish")}
          </p>
        )}
        {adminProducerId && !consentAtPublish && (
          <div>
            <Checkbox
              id="owner_consent"
              checked={ownerConsent}
              onChange={(e) => {
                setOwnerConsent(e.target.checked);
                setFieldErrors((errs) => (errs.owner_consent ? { ...errs, owner_consent: undefined } : errs));
              }}
              aria-describedby={fieldErrors.owner_consent ? "owner_consent-error" : undefined}
              data-testid="event-owner-consent"
            >
              {tAdmin("consent_label")}
            </Checkbox>
            {fieldErrors.owner_consent && (
              <span id="owner_consent-error" className="text-xs text-error mt-1 block">
                {fieldErrors.owner_consent}
              </span>
            )}
          </div>
        )}

        <SubmitCancelRow
          submitLabel={submitting ? (isEdit ? t("saving") : t("submit_publishing")) : isEdit ? t("save") : t("submit")}
          disabled={submitting || uploading}
          cancelLabel={t("cancel")}
          beforeCancel={forget}
          changed={changed}
          onCancel={onCancel}
          cancelHref={cancelHref}
        />
      </form>
    </>
  );
}
