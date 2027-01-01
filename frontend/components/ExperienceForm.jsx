// @ts-check
"use client";

/**
 * Module:   ExperienceForm
 * Purpose:  Shared create/edit form for community experiences. Owns form state,
 *           the debounced live-moderation check, and submit (POST /experiences
 *           on create, PUT /experiences/{id} on edit). Extracted from
 *           producer/dashboard/experiences/new/page.js for MEH-1405 so the manage
 *           edit page reuses the exact fields + validation.
 * Touches:  POST /experiences/validate (live verdict), POST|PUT /experiences,
 *           POST /upload/image (cover image).
 * Does NOT: own page chrome (breadcrumb/heading) or post-success navigation —
 *           the consuming page passes onSuccess and renders the surrounding UI.
 * Related:  producer/dashboard/experiences/new/page.js (create wrapper),
 *           producer/dashboard/experiences/[id]/edit/page.js (edit wrapper).
 * History:  MEH-1405 (extraction); MEH-1404 (AddressSearch + lat/lng, moved here);
 *           MEH-1809 (all required/range checks evaluated together and rendered
 *           inline per field + focus to the first invalid one — replaced the
 *           one-at-a-time `return setServerError(...)` chain; the banner now
 *           carries server/moderation errors only);
 *           MEH-2012 (image_url became a file upload against POST /upload/image
 *           — this was the LAST surface still asking an owner to paste a
 *           Cloudinary URL; the client-side URL validation went with it, because
 *           the endpoint can legitimately answer with a relative path);
 *           MEH-3876 (`adminProducerId`: the same form, saved by an admin for
 *           that business through POST /admin/producers/{id}/experiences and
 *           PUT /admin/experiences/{id}, with a required «בית העסק אישר» box
 *           whose value goes out as `owner_consent: true` — the EventForm
 *           shape of MEH-3873);
 *           MEH-3751 follow-up, 04/12 (create mode opens with «יש לכם מודעה
 *           על החוויה?», FormFillBox form=experience; nothing saved until
 *           the owner submits);
 *           MEH-4467, 23/12/2026 (one page in three titled parts,
 *           ui/FormSection, as in EventForm; «מה להביא» and the minimum sit
 *           in ExperienceMoreFields. Same fields, checks and payload).
 */

import { flushSync } from "react-dom";
import { OrganicHint, PriceVatHint } from "@/components/dashboard/ListingHints";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { AI_CHECKED_TIMEOUT_MS, createOnce } from "@/lib/create-once";
import { detailToMessage, isUnverifiedEmailError } from "@/lib/errors";
import useImageUpload from "@/lib/image-upload";
import { Warning, Lightbulb, X, XCircle } from "@phosphor-icons/react";
import CitySearch from "@/components/CitySearch";
import AddressSearch from "@/components/AddressSearch";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import revealOnMount from "@/lib/reveal-on-mount";
import DateField from "@/components/ui/DateField";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import UnverifiedEmailNotice from "@/components/UnverifiedEmailNotice";
import CollectionNotice from "@/components/CollectionNotice";
import RegistrationMethodField from "@/components/RegistrationMethodField";
import { EXPERIENCE_CATEGORIES } from "@/lib/event-categories";
import SubmitCancelRow from "@/components/SubmitCancelRow";
import ExperienceSessionsField, { isHalfSession, courseMeetingsPayload, COURSE_MIN } from "@/components/ExperienceSessionsField";
import Checkbox from "@/components/ui/Checkbox";
import ExperienceWhenField, { whenMode, fieldsForMode } from "@/components/ExperienceWhenField";
import ExperienceMoreFields from "@/components/ExperienceMoreFields";
import FormSection from "@/components/ui/FormSection";
import FormFillBox from "@/components/FormFillBox";
import { formKey, useKeptDraft } from "@/lib/use-kept-draft";
import { useChanged } from "@/lib/use-changed";
import { applyExperienceDraft, experienceDraftKeys, foodPayload } from "@/lib/experience-draft";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import Pressable from "@/components/ui/Pressable";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190
import { withSeen } from "@/lib/use-seen";
import { useAskFirst } from "@/lib/use-ask-first";
import { scrollBehavior } from "@/lib/reduced-motion";
import { clearFieldError, fieldSetter } from "@/lib/field-setter";
import { MARKET } from "@/lib/site-region";
import OptionalMark from "@/components/ui/OptionalMark";
import Notice from "@/components/ui/Notice";
import { usePinTown } from "@/lib/use-pin-town";
import SHARED from "@/lib/server-constants.json";
import FORM_SHARED from "@/lib/server-form-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";

const CATEGORY_KEYS = EXPERIENCE_CATEGORIES.map((c) => ({ value: c.key, labelKey: c.labelKey }));

const LOCATION_TYPE_KEYS = [
  { value: "home", labelKey: "location_home" },
  { value: "public", labelKey: "location_public" },
];

const EMPTY = {
  title: "",
  description: "",
  image_url: "",
  category: "",
  event_date: "",
  event_time: "",
  duration_minutes: "",
  // MEH-2013: no preselection. "סוג מיקום *" is marked required, and a pill
  // row has no visible "unchosen" state — so a default meant the field passed
  // without the owner ever deciding, and always toward "בבית פרטי".
  location_type: "",
  city: "",
  address: "",
  lat: null,
  lng: null,
  price_per_person: "",
  price_on_request: false, // MEH-4423: «מחיר בפנייה»
  max_participants: "",
  min_participants: "",
  requirements: "",
  included: "",
  allergens: [],
  is_recurring: false,
  recurring_schedule: "",
  // MEH-4020: «בתיאום מראש» — no date; is_recurring rides along (the API sets it).
  by_arrangement: false,
  // MEH-3447: a recurring workshop's dates, each with its own places.
  sessions: [],
  // MEH-3898: a course — several meetings, ONE sign-up. Its first meeting
  // is the date the server stores.
  is_course: false,
  course_meetings: [],
  // MEH-2766: «איך נרשמים?» — a new workshop defaults to the on-site form.
  registration_method: "site_form",
  registration_url: "",
};

/** MEH-3898: a course sends its meetings and dates itself by the first one
 * (the server does the same); anything else sends its own date. */
function whenPayload(form) {
  // MEH-4020: no date at all; the API stores its own placeholder and ignores
  // a date sent with it.
  if (form.by_arrangement) return { by_arrangement: true, event_date: null, event_time: null, course_meetings: [] };
  if (!form.is_course) {
    return { by_arrangement: false, event_date: form.event_date, event_time: form.event_time || null, course_meetings: [] };
  }
  const meetings = courseMeetingsPayload(form.course_meetings);
  return { by_arrangement: false, event_date: meetings[0].date, event_time: meetings[0].time, course_meetings: meetings };
}

/** MEH-3447: the dates as the server takes them — filled rows only. */
function sessionsPayload(rows) {
  return rows
    .filter((s) => s.date && s.time)
    .map((s) => ({ date: s.date, time: s.time, participants_count: s.participants_count ?? 0 }));
}

/** Whether the form has a dates list: it is shown, checked and sent, or none of
 * the three. MEH-4020: a saved by-arrangement workshop opens a date here (that
 * is what emails the visitors who asked); a new one has none (the API drops
 * them). The rows stay in the form while another choice hides the list. */
function hasDatesList(form, isEdit) {
  return form.is_recurring && (!form.by_arrangement || isEdit);
}

/** The people on the saved dates that `kept` leaves out: the server cancels
 * their sign-ups and emails each of them (experience_writes._sessions_edit). */
function peopleLosingDates(saved, kept) {
  const key = (s) => `${s.date} ${String(s.time).slice(0, 5)}`;
  const stay = new Set(kept.map(key));
  return (saved?.sessions ?? []).filter((s) => !stay.has(key(s))).reduce((sum, s) => sum + (s.registered ?? 0), 0);
}

function seed(initial) {
  if (!initial) return EMPTY;
  const str = (v) => (v == null ? "" : String(v));
  return {
    title: initial.title ?? "",
    description: initial.description ?? "",
    image_url: initial.image_url ?? "",
    category: initial.category ?? "",
    // MEH-4020: a by-arrangement row's date is the API's placeholder — never
    // offer it as the date when the owner switches to «תאריך אחד».
    event_date: initial.by_arrangement ? "" : initial.event_date ?? "",
    event_time: initial.by_arrangement ? "" : initial.event_time ? String(initial.event_time).slice(0, 5) : "",
    duration_minutes: str(initial.duration_minutes),
    // MEH-2013: a legacy row with a NULL location_type seeds unselected and
    // has to be chosen before save, rather than being silently recorded as
    // "home" on the next edit.
    location_type: initial.location_type ?? "",
    city: initial.city ?? "",
    address: initial.address ?? "",
    lat: initial.lat ?? null,
    lng: initial.lng ?? null,
    price_per_person: str(initial.price_per_person),
    price_on_request: Boolean(initial.price_on_request), // MEH-4423
    max_participants: str(initial.max_participants),
    min_participants: str(initial.min_participants),
    requirements: initial.requirements ?? "",
    included: initial.included ?? "",
    allergens: initial.allergens ?? [],
    is_recurring: Boolean(initial.is_recurring),
    recurring_schedule: initial.recurring_schedule ?? "",
    by_arrangement: Boolean(initial.by_arrangement),
    sessions: Array.isArray(initial.sessions) ? initial.sessions : [],
    is_course: Array.isArray(initial.course_meetings) && initial.course_meetings.length > 0,
    course_meetings: Array.isArray(initial.course_meetings) ? initial.course_meetings : [],
    registration_method: initial.registration_method ?? "site_form",
    registration_url: initial.registration_url ?? "",
  };
}

// MEH-1809: every required/range rule in one place. The three length/date
// checks were already here as sequential early-returns; the duration/price/
// participant bounds were enforced only by native `min`/`max` attributes, which
// the form's new `noValidate` turns off — so they move here unchanged rather
// than disappearing. Order = DOM order, so "first invalid" means topmost.
// MEH-2013: location_type + city join the list in DOM order (they sit between
// the duration and price inputs), so "first invalid" still means topmost.
const EXPERIENCE_FIELD_ORDER = [
  "title",
  "description",
  "image_url",
  "event_date",
  "course_meetings",
  // MEH-4020: the dates moved up, under «מתי זה קורה?».
  "sessions",
  "duration_minutes",
  "location_type",
  "city",
  "price_per_person",
  "max_participants",
  "registration_url",
  "min_participants", // MEH-4467: last, in the «not required» row
  "owner_consent", // MEH-3876: admin only
];

const EXPERIENCE_FIELD_ID = {
  title: "experience-title",
  description: "experience-description",
  image_url: "experience-image",
  event_date: "experience-date",
  // MEH-3898: the first empty half of a meeting row, or the add button.
  course_meetings: "experience-course-first",
  duration_minutes: "experience-duration",
  // The pill row has no single control to focus — the first pill is the entry
  // point, matching how a radio group focuses its first option.
  location_type: "experience-location-type",
  city: "experience-city",
  price_per_person: "experience-price",
  max_participants: "experience-max-participants",
  min_participants: "experience-min-participants",
  // MEH-3447: the first empty half of an incomplete date row.
  sessions: "experience-session-incomplete",
  registration_url: "registration_url",
  owner_consent: "experience-owner-consent",
};

// MEH-2012: the `isNativeValidUrl` guard that lived here was REMOVED with the
// free-text URL field it validated, not merely left unused — and removing it
// was required, not tidying.
//
// image_url is no longer typed by anyone: it is whatever POST /upload/image
// returned. That endpoint answers with a **relative** path when Cloudinary is
// unconfigured — `/placeholder-image.png?name=…` (upload.py:115) — and
// `new URL("/placeholder-image.png")` THROWS. Keeping the check would have
// rejected the server's own successful response on every environment without
// Cloudinary credentials, blocking submit with "start with https://" on a form
// the owner filled in correctly. Server-side `_image_url_validator` (MEH-1222)
// still governs what the API accepts.

const isWholeNumber = (value) => Number.isInteger(Number(value));

// http(s) only — the server's _url_scheme_validator refuses anything else.
function isUrl(value) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    // not a URL, so not an http one
    return false;
  }
}

function validateExperienceForm(f, t, tReg, isEdit) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (f.title.trim().length < 4) errors.title = t("error_title_short");
  if (f.description.trim().length < 20) errors.description = t("error_description_short");
  // MEH-2012: no image_url check — see the note above isWholeNumber. The value
  // comes from our own upload endpoint now, and an upload failure sets
  // fieldErrors.image_url directly from handleImageUpload.
  // MEH-3898: a course's date is its first meeting; it needs two whole ones.
  if (f.is_course) {
    const rows = f.course_meetings ?? [];
    if (rows.some(isHalfSession) || courseMeetingsPayload(rows).length < COURSE_MIN) {
      errors.course_meetings = t("course_error");
    }
  } else if (!f.by_arrangement && !f.event_date) errors.event_date = t("error_date_required");
  // MEH-3447: a date row with only its date or only its time would be dropped
  // on save; the field shows «בחרו מועד.» on it instead.
  if (hasDatesList(f, isEdit) && (f.sessions ?? []).some(isHalfSession)) errors.sessions = "incomplete";
  // MEH-2013: both are labelled `*` and neither was enforced anywhere. city
  // additionally gates /experiences' city filter, so a city-less experience
  // is invisible on the main discovery axis.
  if (!f.location_type) errors.location_type = t("error_location_type_required");
  if (f.city.trim() === "") errors.city = t("error_city_required");
  if (f.duration_minutes !== "") {
    const d = Number(f.duration_minutes);
    // ExperienceCreate.duration_minutes is `int` with ge=15/le=1440.
    if (d < 15 || d > 1440) errors.duration_minutes = t("error_duration_range");
    else if (!isWholeNumber(d)) errors.duration_minutes = t("error_whole_number");
  }
  // price_per_person is a Decimal server-side, so fractions are legitimate here
  // — only the lower bound needs restoring (the schema carries no `ge`).
  if (f.price_per_person !== "" && !f.price_on_request && Number(f.price_per_person) < 0) {
    errors.price_per_person = t("error_price_negative");
  }
  if (f.max_participants !== "") {
    const m = Number(f.max_participants);
    if (m < 1) errors.max_participants = t("error_max_participants_min");
    else if (!isWholeNumber(m)) errors.max_participants = t("error_whole_number");
  }
  // MEH-2665: optional minimum to run it; the server rejects min > max too.
  if (f.min_participants !== "") {
    const n = Number(f.min_participants);
    if (n < 1) errors.min_participants = t("error_max_participants_min");
    else if (!isWholeNumber(n)) errors.min_participants = t("error_whole_number");
    else if (f.max_participants !== "" && n > Number(f.max_participants)) {
      errors.min_participants = t("error_min_above_max");
    }
  }
  // MEH-2766: the URL is asked for (and sent) only with the external link.
  if (f.registration_method === "external_url") {
    const url = f.registration_url.trim();
    if (!url) errors.registration_url = tReg("external_needs_url");
    else if (!isUrl(url)) errors.registration_url = tReg("invalid_url");
  }
  return errors;
}

/**
 * @param {object} props
 * @param {"create"|"edit"} [props.mode]
 * @param {object|null} [props.initial]  experience (ExperienceDetailOut) to prefill
 * @param {(data:object)=>void} props.onSuccess  called with the created/updated row
 * @param {string} [props.cancelHref]
 * @param {boolean} [props.emailUnverified]  MEH-2918: show the verify notice up front
 * @param {string|null} [props.adminProducerId]  MEH-3876: an admin writes for this business
 * @param {() => void} [props.onCancel]  MEH-3876: cancel in place instead of the cancel link
 */
// MEH-2918: emailUnverified (from the page's useAuth) shows the verify notice
// up front; a 403 still shows it (and re-mounts it focused) when the prop is stale.
export default function ExperienceForm({ mode = "create", initial = null, onSuccess, cancelHref = "/experiences", emailUnverified = false, adminProducerId = null, onCancel = undefined }) {
  const t = useTranslations("experiences.new");
  const tReg = useTranslations("registration.form");
  const tApi = useTranslations("error.api");
  const tCat = useTranslations("experiences.categories");
  // MEH-1981: notice-at-collection (copy approved verbatim 02/09, rule 22).
  const tNotice = useTranslations("privacy.collection_notice");
  const tPrivacyLink = useTranslations("auth.register.consumer.terms");
  const tAdmin = useTranslations("admin"); // MEH-3876
  const tEventForm = useTranslations("events.form"); // the approved fill intro, one key
  const tPrice = useTranslations("product_price"); // MEH-4423
  const tEvent = useTranslations("sweep_tail.event_new"); // MEH-4467: one label for the two forms
  // MEH-3876: the admin's confirmation that the business agreed, every save.
  const [ownerConsent, setOwnerConsent] = useState(false);
  // Leaving the page unsaved keeps what she wrote; «ביטול» drops it.
  const [form, setForm, forgetForm] = useKeptDraft(formKey("experience", adminProducerId, mode, initial), seed(initial));
  const changed = useChanged(form, seed(initial));
  const [verdict, setVerdict] = useState(null); // { status, reason, suggestion }
  const [checking, setChecking] = useState(false);
  // MEH-4467: the last whole town she had, under which the map point stands.
  const townMoves = usePinTown(form);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState("");
  const [fieldErrors, setFieldErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [unverifiedHits, setUnverifiedHits] = useState(0); // MEH-2918: 403 count, re-mounts the notice
  const isEdit = mode === "edit";
  // The row as this form shows it. The page can read it again meanwhile (she
  // left and came back) while the fields stay, so what she was told and what
  // the server compares with come from here, never from the newer row.
  const [opened] = useState(initial);
  const { ask, question } = useAskFirst();

  const setField = fieldSetter(setForm, setFieldErrors);

  // MEH-3751 follow-up (04/12): a draft replaces what it fills, the same as
  // EventForm's onDraft; a filled field stops showing its old error.
  const onDraft = (draft) => {
    const filled = experienceDraftKeys(draft);
    setForm((f) => applyExperienceDraft(f, draft));
    setFieldErrors((errs) => {
      const next = { ...errs };
      for (const key of filled) delete next[key];
      return next;
    });
  };

  const setCityField = useCallback((value, meta) => {
    // MEH-4467: a known town other than the one the map point was set in is
    // another place, so the point goes. CitySearch reports every keystroke:
    // only a whole known town counts, and filling an empty town keeps it.
    const point = townMoves(value, meta);
    setForm((f) => ({ ...f, city: value, ...point }));
    // Same "a field being corrected stops shouting" rule as setField — city
    // does not go through it because CitySearch reports a value, not an event.
    clearFieldError(setFieldErrors, "city");
  }, [setForm, townMoves]);

  const setLocationType = useCallback((value) => {
    setForm((f) => ({ ...f, location_type: value }));
    clearFieldError(setFieldErrors, "location_type");
  }, [setForm]);

  // MEH-2012: click-to-upload replaces the raw Cloudinary-URL input. Experiences
  // were the LAST surface still asking a business owner to paste a CDN URL she
  // has no way to produce — every other one (products, avatar, owner photo,
  // kashrut cert, events) already posts to /upload/image.
  //
  // Two differences from EventForm, both because this form shows its errors
  // inline (MEH-1809): a failure lands on the field and not in a toast, and
  // the photo already attached stays when a new one fails.
  // MEH-2012: an upload is in flight. Gates submit — a form posted mid-upload
  // would save the PREVIOUS image_url while the owner is watching a new one
  // upload, which reads as the upload having been ignored.
  const { uploading, pick } = useImageUpload({
    words: { failed: t("error_image_upload") },
    onError: (m) => setFieldErrors((errs) => (m || errs.image_url ? { ...errs, image_url: m ?? undefined } : errs)),
  });
  const handleImageUpload = (e) => pick(e, (image_url) => setForm((f) => ({ ...f, image_url })));

  // Debounced real-time moderation check (create + edit both re-validate). An
  // answer counts only while the text it was asked about is still in the form:
  // answers can arrive out of order, and an old rejection blocks the submit.
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      if (form.title.length < 4) {
        setVerdict(null);
        setChecking(false);
        return;
      }
      setChecking(true);
      /** @type {any} */
      let answer = null;
      try {
        const r = await api.post("/experiences/validate", {
          title: form.title,
          description: form.description,
          category: form.category || undefined,
          city: form.city || undefined,
          // MEH-2013: omit rather than send "" now that the form starts unselected
          // — matching how category/city above are already sent.
          location_type: form.location_type || undefined,
          price_per_person:
            form.price_per_person && !form.price_on_request ? Number(form.price_per_person) : undefined,
          // MEH-4423: without it the live check reads an empty price as «חינם».
          price_on_request: Boolean(form.price_on_request),
          max_participants: form.max_participants ? Number(form.max_participants) : undefined,
        });
        answer = r.data;
      } catch {
        // No verdict: the server checks again on the submit itself.
      }
      if (!current) return;
      setVerdict(answer);
      setChecking(false);
    }, 1500);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [
    form.title,
    form.description,
    form.category,
    form.city,
    form.location_type,
    form.price_per_person,
    form.price_on_request,
    form.max_participants,
  ]);

  const submit = async (e) => {
    e.preventDefault();
    setServerError("");
    setUnverifiedHits(0);

    const errors = validateExperienceForm(form, t, tReg, isEdit);
    if (adminProducerId && !ownerConsent) errors.owner_consent = tAdmin("business_events.consent_required");
    if (Object.keys(errors).length > 0) {
      // Drawn before the focus: an error on the minimum opens the row it is in,
      // and a hidden field cannot take the focus.
      flushSync(() => setFieldErrors(errors));
      const firstInvalid = EXPERIENCE_FIELD_ORDER.find((field) => errors[field]);
      const el = document.getElementById(EXPERIENCE_FIELD_ID[firstInvalid]);
      el?.focus();
      el?.scrollIntoView?.({ behavior: scrollBehavior(), block: "center" });
      return;
    }
    setFieldErrors({});

    // Not a field error: the moderation verdict belongs to the whole submission
    // and already has its own block above, so it stays in the banner.
    if (verdict?.status === "REJECTED") return setServerError(verdict.reason || t("rejected_fallback"));

    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      image_url: form.image_url.trim() || null,
      category: form.category || null,
      ...whenPayload(form),
      duration_minutes: form.duration_minutes ? Number(form.duration_minutes) : null,
      // MEH-2013: `|| null` is defence in depth, not a live path.
      // validateExperienceForm has already rejected an empty location_type
      // and an empty/whitespace city by the time we get here, so neither can
      // be "" — but building the payload so it does not DEPEND on that is
      // free, and it mirrors the create-side `|| undefined` a few lines up.
      // Without it, relaxing a client rule later would silently start sending
      // `location_type: ""` (422 against ExperienceUpdate's pattern) and
      // `city: ""` (accepted, quietly converting a legacy NULL to an empty
      // string). Guarded by ExperienceFormLegacyRowEdit.test.jsx.
      location_type: form.location_type || null,
      city: form.city.trim() || null,
      address: form.address || null,
      lat: form.lat ?? null,
      lng: form.lng ?? null,
      // MEH-4423: «מחיר בפנייה» holds no price (the server clears it too).
      price_per_person: form.price_per_person && !form.price_on_request ? Number(form.price_per_person) : null,
      price_on_request: Boolean(form.price_on_request),
      max_participants: form.max_participants ? Number(form.max_participants) : null,
      min_participants: form.min_participants ? Number(form.min_participants) : null,
      requirements: form.requirements || null,
      ...foodPayload(form),
      is_recurring: form.is_recurring,
      recurring_schedule: form.is_recurring ? form.recurring_schedule || null : null,
      // MEH-3447: only a recurring workshop has dates; a half-filled row is
      // not sent. The server drops past dates and refuses bad ones (422).
      ...(hasDatesList(form, isEdit) ? { sessions: sessionsPayload(form.sessions) } : {}),
      registration_method: form.registration_method,
      registration_url:
        form.registration_method === "external_url" ? form.registration_url.trim() || null : null,
    };

    // The × of one date asked before it took it off; leaving them all asks here.
    const losing = isEdit ? peopleLosingDates(opened, payload.sessions ?? []) : 0;
    if (losing > 0 && !form.is_recurring) askToCancel(t("sessions_remove_all_confirm", { count: losing }), payload, losing);
    else await send(payload, losing);
  };

  /** Not awaited: the question closes, and the form shows the save and its error. */
  const askToCancel = (title, payload, people) =>
    ask({
      title,
      confirm: t("save_cta"),
      run: () => {
        send(payload, people);
      },
    });

  /** `people`: how many she knows this save cancels. When someone signed up
   * since the form was opened the server refuses, and she is asked again. */
  const send = async (values, people = 0) => {
    const payload = people > 0 ? { ...values, cancels_people: people } : values;
    setSubmitting(true);
    try {
      // REUSES: components/EventForm.jsx (MEH-3873) — the admin routes take the
      // owner's body plus `owner_consent: true`.
      const r = adminProducerId
        ? isEdit
          ? await api.put(`/admin/experiences/${initial.id}`, withSeen({ ...payload, owner_consent: true }, opened))
          : await createOnce("experience", { ...payload, producer_id: adminProducerId }, (once) => api.post(`/admin/producers/${adminProducerId}/experiences`, { ...payload, owner_consent: true }, { ...once, timeout: AI_CHECKED_TIMEOUT_MS }))
        : isEdit
          ? await api.put(`/experiences/${initial.id}`, withSeen(payload, opened))
          : await createOnce("experience", payload, (once) => api.post("/experiences", payload, { ...once, timeout: AI_CHECKED_TIMEOUT_MS }));
      forgetForm();
      onSuccess?.(r.data);
    } catch (err) {
      const detail = err.response?.data?.detail;
      if (isUnverifiedEmailError(err)) setUnverifiedHits((h) => h + 1);
      else if (detail?.code === "workshop_cancels_people") {
        const now = detail.params.count;
        askToCancel(tApi("workshop_cancels_people", { count: now }), values, now);
      }
      else if (detail && typeof detail === "object" && detail.reason) setServerError(detail.reason);
      else if (typeof detail === "string") setServerError(detail);
      // MEH-2766: «איך נרשמים?» prerequisites answer {code, message}.
      else if (detail && typeof detail === "object" && detail.message) setServerError(detailToMessage(detail) || detail.message);
      else setServerError(detailToMessage(detail) || t("error_generic"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {(unverifiedHits > 0 || emailUnverified) && <UnverifiedEmailNotice key={unverifiedHits} live={unverifiedHits > 0} focusOnMount={unverifiedHits > 0} />}
      {serverError && (
        <InlineMessage ref={revealOnMount} as="div" variant="box" className="rounded-md p-3">{serverError}</InlineMessage>
      )}

      {/* MEH-3751 follow-up: the paste-to-fill box, where EventForm has it —
          create only; an admin's copy reads through the admin route. */}
      {!isEdit && (
        <FormFillBox form="experience" title={t("fill.title")} intro={tEventForm("fill.intro")} shortIntro={tEventForm("fill.short")} onDraft={onDraft} producerId={adminProducerId} photo />
      )}

      <FormSection title={t("sections.what")}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
          <Input
            id="experience-title"
            {...serverTextLimit(FORM_SHARED.field_max.ExperienceCreate.title)}
            label={t("field_title")}
            type="text"
            value={form.title}
            onChange={setField("title")}
            placeholder={t("field_title_placeholder")}
            required
            error={fieldErrors.title}
          />
          {/* MEH-2708: id ties the <label> to the control — without it axe
              reported select-name (critical) and a screen reader read no name. */}
          <Field id="experience-category" label={t("field_category")}>
            <Select inline size="md"
              id="experience-category"
              value={form.category}
              onChange={setField("category")}
              className="w-full"
            >
              <option value="">{t("category_none")}</option>
              {CATEGORY_KEYS.map((c) => (
                <option key={c.value} value={c.value}>
                  {tCat(c.labelKey)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field id="experience-description" label={t("field_description")} required error={fieldErrors.description}>
          <Textarea
            id="experience-description"
            aria-required={true}
            {...serverTextLimit(SHARED.experience_description_max)}
            value={form.description}
            onChange={setField("description")}
            rows={5}
            placeholder={t("field_description_placeholder")}
            invalid={!!fieldErrors.description}
            required
            aria-describedby={fieldErrors.description ? "experience-description-error" : undefined}
          />
          <p className="mt-1 text-xs text-fg-muted"><span dir="ltr" className="numeric">{form.description.length}/{SHARED.experience_description_max}</span></p>
        </Field>
        <OrganicHint texts={[form.title, form.description]} />

        {/* Live moderation feedback */}
        {checking && <p className="text-xs text-fg-muted">{t("checking_content")}</p>}
        {verdict?.status === "FLAGGED" && (
          <Notice tone="warning" icon={Warning}>
            {verdict.reason}
            {verdict.suggestion && (
              <p className="text-xs text-text mt-1">
                <Lightbulb size={14} weight="fill" className="inline align-[-2px]" aria-hidden="true" /> {verdict.suggestion}
              </p>
            )}
          </Notice>
        )}
        {verdict?.status === "REJECTED" && (
          <InlineMessage as="div" variant="box" className="rounded-md p-3">
            <XCircle size={16} weight="fill" className="inline align-[-2px]" aria-hidden="true" /> {verdict.reason || t("rejected_fallback")}
          </InlineMessage>
        )}
        {/* MEH-2012: was a free-text `type="url"` input asking for a Cloudinary
            address. REUSES: components/EventForm.jsx:364-399 (markup + states).
            Preview seeds from initial.image_url in edit mode for free, because
            `seed()` already puts it in form state. */}
        <div>
          {/* The field name is a <label htmlFor> only while the input it names is
              on screen. In the preview branch there is no `experience-image`
              element, so a `htmlFor` there would point at nothing — a dangling
              association reads to AT as a labelled control that does not exist.
              A <span> carries the same visible copy with no such claim.
              (CI reviewer, PR #2814.) */}
          {form.image_url ? (
            <span className="block text-sm font-medium text-text mb-1">
              {t("field_image")}
            </span>
          ) : (
            <label
              htmlFor="experience-image"
              className="block text-sm font-medium text-text mb-1"
            >
              {t("field_image")}
            </label>
          )}
          {form.image_url ? (
            <div className="flex items-center gap-3">
              {/* raw img: upload preview. `form.image_url` is whatever POST
                  /upload/image returned — a Cloudinary secure_url OR the local
                  /placeholder-image.png fallback (upload.py:115). Mixed
                  provenance, authenticated form chrome, 96px. */}
              {/* NOT alt="" (decorative). A successful upload has no live region,
                  so this preview appearing IS the success state — and with an
                  empty alt a screen-reader user is told nothing at all, inferring
                  it only from a "הסרת תמונה" button materialising nearby. The
                  field label is reused rather than inventing copy, so there is no
                  new key and the en twin already exists. EventForm.jsx has the
                  same alt="" gap; not touched from here, noted on the PR.
                  (CI reviewer, PR #2814.) */}
              {/* eslint-disable-next-line @next/next/no-img-element -- a form preview Cloudinary already sized; next/image would resize it a second time */}
              <img
                src={optimizeCloudinary(form.image_url, { width: 320 })}
                alt={t("field_image")}
                className="w-24 h-24 object-cover rounded-sm border border-border"
              />
              {/* No aria-label: it carried "הסרת התמונה" while the visible text
                  is "הסרת תמונה", and WCAG 2.5.3 (Label in Name) requires the
                  accessible name to CONTAIN the visible text — the definite ה
                  breaks the substring, so a voice-control user saying what she
                  reads would not match the control. The visible text is already
                  a complete description, so the fix is to delete the override
                  rather than to reword it. (EventForm.jsx:380 has the same
                  mismatch; not touched from here — noted on the PR.)
                  data-testid, not the Hebrew string, is what the QA harness
                  targets, so a copy change cannot silently unhook it. */}
              <Pressable
                type="button"
                onClick={() => setForm((f) => ({ ...f, image_url: "" }))}
                data-testid="experience-image-remove"
                className="inline-flex min-h-touch items-center gap-1 text-sm text-danger-600 hover:underline md:min-h-8"
              >
                <X size={14} weight="bold" aria-hidden="true" />
                {t("field_image_remove")}
              </Pressable>
            </div>
          ) : (
            /* `sr-only`, NOT `hidden`. `hidden` is display:none, which removes the
               input from the tab order — and the wrapping <label> is not natively
               focusable, so the whole upload control became unreachable by
               keyboard. That is a regression this PR would have introduced: the
               field it replaces was a text <Input>, which was reachable. sr-only
               keeps the input focusable while invisible, and `focus-within` on the
               wrapper renders the focus ring the sighted keyboard user needs —
               the same idiom as AddressSearch.jsx:196 / CitiesAutocomplete.jsx:206.
               EventForm.jsx has the original `hidden`; not touched from here, noted
               on the PR. (CI reviewer, PR #2814.) */
            <label className="flex flex-col items-center justify-center text-center text-sm text-fg-muted border border-dashed border-border rounded-sm px-4 py-6 cursor-pointer hover:bg-green-50 transition focus-within:border-primary focus-within:ring-2 focus-within:ring-primary">
              <input
                id="experience-image"
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={uploading}
                onChange={handleImageUpload}
                aria-invalid={fieldErrors.image_url ? true : undefined}
                aria-describedby={fieldErrors.image_url ? "experience-image-error" : undefined}
              />
              {uploading ? (
                <span>{t("field_image_uploading")}</span>
              ) : (
                <span>{t("field_image_upload_hint")}</span>
              )}
            </label>
          )}
          {fieldErrors.image_url && (
            <span id="experience-image-error" role="alert" className="mt-1 block text-sm text-danger-600">
              {fieldErrors.image_url}
            </span>
          )}
        </div>
      </FormSection>

      <FormSection title={tEventForm("sections.when_where")}>
        {/* MEH-4020: «מתי זה קורה?» replaces the «החוויה חוזרת» checkbox. */}
        <ExperienceWhenField
          mode={whenMode(form)}
          onMode={(m) => {
            setForm((f) => ({ ...f, ...fieldsForMode(m) }));
            setFieldErrors((errs) => ({ ...errs, event_date: undefined, course_meetings: undefined, sessions: undefined }));
          }}
          usualDays={form.recurring_schedule}
          onUsualDays={(v) => setField("recurring_schedule")({ target: { value: v } })}
        />
        {/* MEH-4467: on a phone the two sit one under the other; side by
            side «בחירת תאריך» wrapped inside its button. */}
        {!form.is_course && !form.by_arrangement && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-4 items-start">
            <DateField
              size="md"
              id="experience-date"
              label={t("field_date")}
              value={form.event_date}
              onChange={(v) => setField("event_date")({ target: { value: v } })}
              required
              helperText={fieldErrors.event_date}
              invalid={Boolean(fieldErrors.event_date)}
            />
            <TimeOfDaySelect size="md" label={t("field_time")} ariaLabel={t("field_time")} optional value={form.event_time} onChange={(v) => setField("event_time")({ target: { value: v } })} />
          </div>
        )}
        {/* MEH-3898: a course swaps the one date for its list of meetings, in
            the same place. A course is never recurring: ticking one unticks
            the other (the server refuses both). */}
        {!form.is_recurring && !form.by_arrangement && <div>
          <Checkbox
            className="flex items-center gap-2"
            checked={form.is_course}
            onChange={(e) => {
              const on = e.target.checked;
              setForm((f) => ({ ...f, is_course: on, ...(on ? { is_recurring: false } : {}) }));
              setFieldErrors((errs) => ({ ...errs, course_meetings: undefined, event_date: undefined }));
            }}
            data-testid="experience-is-course"
          >
            <span className="text-sm">{t("is_course")}</span>
          </Checkbox>
          {form.is_course && (
            <ExperienceSessionsField
              kind="course"
              sessions={form.course_meetings}
              error={fieldErrors.course_meetings}
              onChange={(course_meetings) => {
                setForm((f) => ({ ...f, course_meetings }));
                setFieldErrors((errs) => (errs.course_meetings ? { ...errs, course_meetings: undefined } : errs));
              }}
            />
          )}
        </div>}
        {/* MEH-3447: «כמה מועדים» — the schedule line and the dates. */}
        {hasDatesList(form, isEdit) && (
          <div>
            {!form.by_arrangement && (
              <Input
                type="text"
                aria-label={t("is_recurring")}
                value={form.recurring_schedule}
                {...serverTextLimit(FORM_SHARED.field_max.ExperienceCreate.recurring_schedule)}
                onChange={setField("recurring_schedule")}
                placeholder={t("recurring_placeholder")}
                className="text-sm"
              />
            )}
            <ExperienceSessionsField
              sessions={form.sessions}
              invalid={Boolean(fieldErrors.sessions)}
              onChange={(sessions) => {
                setForm((f) => ({ ...f, sessions }));
                setFieldErrors((errs) => (errs.sessions ? { ...errs, sessions: undefined } : errs));
              }}
            />
          </div>
        )}
        <div className="w-1/2 pe-1.5 md:pe-2">
          <Input
            id="experience-duration"
            label={<>{t("field_duration")} <OptionalMark /></>}
            type="number"
            min={FORM_SHARED.field_range.ExperienceCreate.duration_minutes.min}
            max={FORM_SHARED.field_range.ExperienceCreate.duration_minutes.max}
            value={form.duration_minutes}
            onChange={setField("duration_minutes")}
            placeholder={t("field_duration_placeholder")}
            error={fieldErrors.duration_minutes}
          />
        </div>
        {/* MEH-2013: this block does NOT use <Field>, deliberately. Field's label
            carries `htmlFor`, and a <button> IS a labelable element — so pointing
            it at the first pill would make a click on the words "סוג מיקום"
            *select* "בבית פרטי". A <span> + aria-labelledby names the group with
            no such side effect, and aria-describedby wires the error the way
            MEH-1809 wires every other field in this form.
            `aria-pressed` was optional while one pill was always preselected and
            the colour carried the state; with a genuinely unselected initial
            state, colour alone leaves a screen-reader user with no answer. */}
        <div>
          <span id="experience-location-type-label" className="block text-sm font-medium text-text mb-1">
            {t("field_location_type")}{" "}
            <span className="text-error" aria-hidden="true">
              *
            </span>
            {/* MEH-2015 chunk B: the asterisk above is aria-hidden and this is a
                button group (no native `required` to announce), so screen
                readers heard nothing marking it required. sr-only text picked up
                by aria-labelledby below carries it instead of `aria-required` on
                role="group" (invalid target per axe-core's aria-allowed-attr —
                that attribute is radiogroup-only). */}
            <span className="sr-only">{t("required_sr")}</span>
          </span>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-labelledby="experience-location-type-label"
            aria-describedby={fieldErrors.location_type ? "experience-location-type-error" : undefined}
          >
            {LOCATION_TYPE_KEYS.map((lt, i) => (
              <Pressable
                key={lt.value}
                id={i === 0 ? EXPERIENCE_FIELD_ID.location_type : undefined}
                type="button"
                aria-pressed={form.location_type === lt.value}
                onClick={() => setLocationType(lt.value)}
                className={`min-h-touch md:min-h-0 px-4 py-2 rounded-full text-sm transition ${
                  form.location_type === lt.value
                    ? "bg-primary text-white"
                    : "bg-surface text-text border border-border hover:bg-green-50"
                }`}
              >
                {t(lt.labelKey)}
              </Pressable>
            ))}
          </div>
          {fieldErrors.location_type && (
            <span id="experience-location-type-error" className="text-xs text-error mt-1 block">
              {fieldErrors.location_type}
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* MEH-2013: `id` on Field associates its <label> with CitySearch's
              input (CitySearch renders its own label only when passed one). */}
          <Field id={EXPERIENCE_FIELD_ID.city} label={t("field_city")} required error={fieldErrors.city}>
            <CitySearch
              id={EXPERIENCE_FIELD_ID.city}
              required
              value={form.city}
              onChange={setCityField}
              placeholder={t("field_city_placeholder")}
              // MEH-2022: Field renders the error as `${id}-error`; point the
              // input at it only while the error exists.
              aria-describedby={fieldErrors.city ? `${EXPERIENCE_FIELD_ID.city}-error` : undefined}
              aria-invalid={fieldErrors.city ? true : undefined}
            />
          </Field>
          <div>
            <label htmlFor="experience-address" className="block text-sm font-medium text-text mb-1">
              {t("field_address")}
            </label>
            {/* MEH-1404: AddressSearch fills address text (onChange) + lat/lng
                (onSelect). MEH-1405: single associated <label htmlFor> above (no
                `label` prop → no duplicate sr-only label). */}
            <AddressSearch
              id="experience-address"
              value={form.address}
              // MEH-4467: a typed address is not the suggestion that set the pin.
              onChange={(val) => setForm((f) => (f.address === val ? f : { ...f, address: val, lat: null, lng: null }))}
              onSelect={(picked) =>
                setForm((f) => ({
                  ...f,
                  address: picked.street || picked.displayName || f.address,
                  lat: picked.lat ?? null,
                  lng: picked.lng ?? null,
                }))
              }
              placeholder={t("field_address_placeholder")}
              aria-describedby="experience-address-hint"
            />
            <p id="experience-address-hint" className="mt-1 text-xs text-fg-muted">{t("field_address_hint")}</p>
          </div>
        </div>
      </FormSection>

      <FormSection title={tEventForm("sections.price_signup")}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(12rem,100%),1fr))] gap-3 md:gap-4 items-start">
          <div>
            <Input
              id="experience-price"
              label={<>{t("field_price")} <OptionalMark /></>}
              startAdornment={MARKET.currencySymbol}
              type="number"
              min="0"
              step="1"
              value={form.price_on_request ? "" : form.price_per_person}
              onChange={setField("price_per_person")}
              placeholder={form.price_on_request ? undefined : t("field_price_placeholder")}
              disabled={form.price_on_request}
              error={form.price_on_request ? undefined : fieldErrors.price_per_person}
              helperText={form.price_on_request ? undefined : t("field_price_hint")}
            />
            {/* MEH-4423: a workshop priced per request (a made-to-order cake
                class) — the page says «מחיר בפנייה», never «חינם». */}
            <Checkbox
              id="experience-price-on-request"
              className="mt-2 text-sm"
              checked={form.price_on_request}
              onChange={(e) => {
                const on = e.target.checked;
                setForm((f) => ({ ...f, price_on_request: on, price_per_person: on ? "" : f.price_per_person }));
                setFieldErrors((errs) => (errs.price_per_person ? { ...errs, price_per_person: undefined } : errs));
              }}
              data-testid="experience-price-on-request"
            >
              {tPrice("varies")}
            </Checkbox>
          </div>
          <Input
            id="experience-max-participants"
            label={<>{tEvent("field_max_participants_label_full")} <OptionalMark /></>}
            type="number"
            min="1"
            value={form.max_participants}
            onChange={setField("max_participants")}
            placeholder={t("field_max_participants_placeholder")}
            error={fieldErrors.max_participants}
          />
          <PriceVatHint className="col-span-full" show={!form.price_on_request} />
        </div>
        <RegistrationMethodField
          url={form.registration_url}
          value={form.registration_method}
          onChange={(m) => {
            setForm((f) => ({ ...f, registration_method: m }));
            setFieldErrors((errs) => (errs.registration_url ? { ...errs, registration_url: undefined } : errs));
          }}
          onUrlChange={(v) => setField("registration_url")({ target: { value: v } })}
          urlError={fieldErrors.registration_url}
          businessUrl={adminProducerId ? `/admin/producers/${adminProducerId}` : undefined}
        />
        <ExperienceMoreFields
          included={form.included}
          onIncluded={setField("included")}
          allergens={form.allergens}
          onAllergens={(allergens) => setForm((f) => ({ ...f, allergens }))}
          requirements={form.requirements}
          onRequirements={setField("requirements")}
          minimum={form.min_participants}
          onMinimum={setField("min_participants")}
          error={fieldErrors.min_participants}
        />
      </FormSection>

      <CollectionNotice
        message={tNotice("experience")}
        linkLabel={tPrivacyLink("privacy_link")}
        testId="experience-collection-notice"
      />

      {adminProducerId && (
        <div>
          <Checkbox
            id={EXPERIENCE_FIELD_ID.owner_consent}
            checked={ownerConsent}
            onChange={(e) => {
              setOwnerConsent(e.target.checked);
              setFieldErrors((errs) => (errs.owner_consent ? { ...errs, owner_consent: undefined } : errs));
            }}
            aria-describedby={fieldErrors.owner_consent ? `${EXPERIENCE_FIELD_ID.owner_consent}-error` : undefined}
            data-testid="experience-owner-consent"
          >
            {tAdmin("business_experiences.consent_label")}
          </Checkbox>
          {fieldErrors.owner_consent && (
            <span id={`${EXPERIENCE_FIELD_ID.owner_consent}-error`} className="text-xs text-error mt-1 block">
              {fieldErrors.owner_consent}
            </span>
          )}
        </div>
      )}

      {/* MEH-2012: `uploading` joins the gate. Submitting mid-upload would
          save the PREVIOUS image_url while the owner watches a new one
          upload — which reads as the upload having been ignored. */}
      <SubmitCancelRow
        submitLabel={submitting
          ? t("submitting")
          : uploading
          ? t("field_image_uploading")
          : verdict?.status === "REJECTED"
          ? t("cannot_publish")
          : isEdit
          ? t("save_cta")
          : t("submit_cta")}
        disabled={submitting || uploading || verdict?.status === "REJECTED"}
        cancelLabel={t("cancel")}
        beforeCancel={forgetForm}
        changed={changed}
        onCancel={onCancel}
        cancelHref={cancelHref}
      />
      {question}
    </form>
  );
}

// MEH-1809: `id` associates the label with its control and `error` renders the
// message under it, matching ui/Input's error slot (text-xs text-error). Both
// are optional, so the callers that pass neither render exactly as before —
// this is the textarea/select path that ui/Input, an <input>-only primitive,
// cannot cover.
// MEH-2015: `required` mirrors ui/Input's marker — the ONE asterisk mechanism.
// The span is aria-hidden; the hosted control carries aria-required itself.
/** @param {{ id?: string, label: import("react").ReactNode, required?: boolean, error?: import("react").ReactNode, children?: import("react").ReactNode }} props */
function Field({ id, label, required, error, children }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-text mb-1">
        {label}
        {required && (
          <span className="text-error" aria-hidden="true">
            {" *"}
          </span>
        )}
      </label>
      {children}
      {error && (
        <span id={id ? `${id}-error` : undefined} className="text-xs text-error mt-1 block">
          {error}
        </span>
      )}
    </div>
  );
}
