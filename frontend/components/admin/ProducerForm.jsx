// @ts-check
"use client";

import { serverTextLimit } from "@/lib/server-text-limit";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { ArrowSquareOut, Cow, Medal } from "@phosphor-icons/react";
import AdminPhotoGrid from "@/components/admin/AdminPhotoGrid";
import AdminLogoField from "@/components/admin/AdminLogoField";
import AdminVideoRemove from "@/components/admin/AdminVideoRemove"; // MEH-4856
import AdminOwnerStoryFields from "@/components/admin/AdminOwnerStoryFields";
import AdminDescriptionFields from "@/components/admin/AdminDescriptionFields";
import { GALLERY_MAX } from "@/lib/business-text-limits";
import api from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { HEALTH_MINISTRY_FOOD_REGISTRY_URL } from "@/lib/official-registries";
import { useAdminAction } from "@/lib/use-admin-action";
import useGalleryUpload from "@/components/admin/useGalleryUpload";
import { showToast } from "@/lib/toast";
import { detailToMessage } from "@/lib/errors";
import { makeDeliveryCodeResolver } from "@/lib/delivery-errors";
import { ProducerAdminCreatedSchema } from "@/lib/api-responses";
import useIsraelToday from "@/lib/use-israel-today";
import { MIN_ESTABLISHED_YEAR, currentIsraelYear } from "@/lib/established-year";
import CitiesAutocomplete from "@/components/CitiesAutocomplete";
import CitySearch from "@/components/CitySearch";
import AddressSearch from "@/components/AddressSearch";
// MEH-3333: the owner's locations editor, reused with an admin base path.
import LocationsEditor from "@/app/[locale]/producer/dashboard/edit/LocationsEditor";
import LocationHoursField from "@/app/[locale]/producer/dashboard/edit/LocationHoursField";
// MEH-4423: the stand rows of registration step 2, reused on admin create.
import MarketStandsField from "@/app/[locale]/register/producer/steps/MarketStandsField";
import { marketStandsForPayload, marketStandsProblem } from "@/app/[locale]/register/producer/registerProducerShared";
import InfoTooltip from "@/components/InfoTooltip";
import Input from "@/components/ui/Input";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import DateField from "@/components/ui/DateField";
import Textarea from "@/components/ui/Textarea";
import { EMPTY_PRODUCER_FORM, formFromInitial, seedFromInitial } from "@/components/admin/producer-form-initial";
import {
  hasLicenseFormatWarning,
  requiresProducerLicense,
} from "@/lib/license-required-categories";
import DietaryScopeNotes from "@/components/DietaryScopeNotes";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import { formatDate } from "@/lib/format-date";
import InlineMessage from "@/components/ui/InlineMessage";
import AdminLoadError from "@/components/admin/AdminLoadError";
import AdminDuplicateMatches, { duplicateMatchesOf } from "@/components/admin/AdminDuplicateMatches";
import Checkbox from "@/components/ui/Checkbox";
import PartnerStoresField from "@/components/PartnerStoresField"; // MEH-3977
import PlaceWhenField from "@/components/PlaceWhenField";
import useExtensionPrefill from "@/components/admin/useExtensionPrefill";
import SHARED from "@/lib/server-constants.json";
import FORM_SHARED from "@/lib/server-form-constants.json";
import ExternalLink from "@/components/ui/ExternalLink";
import Select from "@/components/ui/Select";
import Pressable from "@/components/ui/Pressable";
import { withSeen } from "@/lib/use-seen";

// MEH-1297: a producer may hold at most 5 categories (MEH-2925: was 3); the first-selected is the
// primary (drives categories[0] on the card/map pin). Reads the backend cap
// (schemas.MAX_PRODUCER_CATEGORIES) and the register CategorySelector.
const MAX_CATEGORIES = SHARED.max_producer_categories;

// MEH-1506: under this review count (backend MIN_REVIEWS) the public rating line
// won't render, so candidates show a note. Still selectable — the admin decides.
const GOOGLE_MIN_REVIEWS = SHARED.google_min_reviews;

/**
 * MEH-530: license-number input with the same required/optional branching
 * the public register form uses. Defined at module scope (rather than
 * inside ProducerForm) so it doesn't get recreated on every render.
 *
 * Required path → renders directly with "(חובה)" suffix.
 * Optional path → collapsed behind a "יש לי רישיון יצרן ↓" toggle.
 *
 * Format check is inline + non-blocking — backend deliberately doesn't
 * enforce the regex (manual-approval flow per MEH-530 spec).
 */
function ProducerLicenseField({ form, categories, update }) {
  const t = useTranslations("admin");
  const [optionalExpanded, setOptionalExpanded] = useState(false);
  const required = requiresProducerLicense(categories, form.category_ids);
  const warning = hasLicenseFormatWarning(form.producer_license_number);

  // Auto-expand the optional path if a value is already present (edit flow)
  // so the admin sees what's persisted rather than a blank toggle.
  //
  // MEH-2072 added `license_expires_at` to the disjunction deliberately. The
  // two fields are independently nullable, so a producer can carry an expiry
  // date with no number (imported row, or a number cleared afterwards). Gating
  // the reveal on the number alone would render that date invisible while it
  // still drove the 30-day reminder list — a value affecting the admin's queue
  // that she cannot see or correct from the form that owns it.
  const showField =
    required ||
    optionalExpanded ||
    !!form.producer_license_number ||
    !!form.license_expires_at;

  if (!showField) {
    return (
      <div className="pt-4 border-t border-border mt-4">
        <Pressable
          type="button"
          onClick={() => setOptionalExpanded(true)}
          className="tap-area text-xs text-primary underline hover:text-primary-dark"
        >
          {t("producers.form.fields.license_optional_toggle")}
        </Pressable>
      </div>
    );
  }

  return (
    <div className="pt-4 border-t border-border mt-4">
      <label
        htmlFor="admin-producer-license"
        className="block text-sm text-muted mb-1"
      >
        {t("producers.form.fields.license_label")}
        {required ? t("producers.form.fields.license_required_suffix") : ""}
      </label>
      {required && (
        <p className="text-xs text-fg-muted mb-2">
          {t("producers.form.fields.license_required_hint")}
        </p>
      )}
      {/* label-less Input — the htmlFor label + hint above keep their
          layout (Input's own label slot would move the hint below). */}
      <Input
        id="admin-producer-license"
        value={form.producer_license_number}
        onChange={(e) => update("producer_license_number", e.target.value)}
        maxLength={FORM_SHARED.field_max.ProducerAdminCreate.producer_license_number}
        inputMode="numeric"
        dir="ltr"
      />
      {warning && (
        <p role="status" className="text-xs text-warning-800 mt-1">
          {t("producers.form.fields.license_format_warning")}
        </p>
      )}
      {/* MEH-2072: the licence's expiry, captured from the same document as
          the number above — which is why it renders here rather than in its
          own section. Optional: a business whose document the admin has not
          seen yet stays empty, and empty means "not captured", never
          "no expiry". No `min` (unlike vacation_until): a past date is
          legitimate input when the licence has already lapsed. */}
      <div className="mt-3">
        <DateField
          size="md"
          id="admin-producer-license-expires"
          label={t("producers.form.fields.license_expires_at")}
          value={form.license_expires_at}
          onChange={(v) => update("license_expires_at", v)}
        />
        <p className="text-xs text-fg-muted mt-1">
          {t("producers.form.fields.license_expires_at_hint")}
        </p>
      </div>
      {/* MEH-1271: manual cross-check against the Ministry of Health food
          manufacturers registry (by business name / license number). */}
      <ExternalLink
        href={HEALTH_MINISTRY_FOOD_REGISTRY_URL}
        newTab
        className="tap-area inline-flex items-center gap-1 text-xs text-primary hover:underline mt-2"
      >
        <ArrowSquareOut size={14} weight="bold" aria-hidden="true" />
        {t("producers.form.fields.license_registry_link")}
      </ExternalLink>
    </div>
  );
}


/** MEH-3475: the delivery fields the edit page's panel owns. */
const DELIVERY_GROUP = [
  "has_physical_location",
  "by_arrangement",
  "offers_delivery",
  "delivery_nationwide",
  "delivery_area_cities",
  "delivery_excluded_cities",
];

/**
 * MEH-3333 — the edit PUT drops city / lat / lng unless the admin changed them.
 *
 * Every admin save used to send them, and `admin.py` mirrors lat/lng onto the
 * primary location row (`upsert_primary_branch_location`). With the locations
 * editor on the same page, moving the primary there and then saving any other
 * field put the page-open coordinates back (or NULLed a primary created in
 * the editor). The coordinates travel as a pair: the helper needs both.
 *
 * @param {Record<string, any>} payload
 * @param {Record<string, any>} form
 * @param {Record<string, any>} seed
 */
function changedOnly(payload, form, seed) {
  const out = { ...payload };
  const same = (a, b) => String(a ?? "") === String(b ?? "");
  if (same(form.city, seed.city)) delete out.city;
  if (same(form.lat, seed.lat) && same(form.lng, seed.lng)) {
    delete out.lat;
    delete out.lng;
  }
  // MEH-3338 (review): the owner can change her bio / photo in the dashboard
  // while this form is open; an unrelated admin save must not put the
  // page-open values back. Same rule as reservist_owned.
  if (same(form.owner_bio?.trim(), seed.owner_bio?.trim?.() ?? seed.owner_bio)) delete out.owner_bio;
  // MEH-3611: logo too. MEH-4467: Instagram, or a value saved before the
  // server checked it would refuse a save that never touched it.
  for (const k of ["owner_photo_url", "logo_url", "instagram"]) if (same(form[k], seed[k])) delete out[k];
  // MEH-3339: each travels only when the admin changed it — the server judges
  // the pair on the stored state, so an unchanged number need not be resent
  // (resending it would revert a number the owner changed meanwhile).
  if (same(form.secondary_phone?.trim(), String(seed.secondary_phone ?? "").trim())) {
    delete out.secondary_phone;
  }
  if (same(form.secondary_phone_label?.trim(), String(seed.secondary_phone_label ?? "").trim())) {
    delete out.secondary_phone_label;
  }
  // MEH-3475: on the edit page the delivery block is the owner's DeliveryCard
  // (AdminDeliveryPaymentPanel), the one writer of these fields there. This
  // form renders no delivery controls on edit, so it never sends them — a
  // page-open copy could only put old cities back over the panel's save.
  for (const k of DELIVERY_GROUP) delete out[k];
  return out;
}

// Focus-retention fix: Section + Field live at MODULE scope. Defining them
// inside ProducerForm recreated their component identity on every render, so
// React remounted the whole subtree and dropped input focus mid-typing.
/** @param {{ title: import("react").ReactNode, children?: import("react").ReactNode, testId?: string }} props */
function Section({ title, children, testId }) {
  return (
    <Card padding="wide" data-testid={testId}>
      <Heading level={2} size={3} className="mb-4">{title}</Heading>
      {children}
    </Card>
  );
}

// MEH-2274: ProducerUpdate.recommended_note's limit, read from the server
// (MEH-4443). The server is the enforcer — this only stops the admin from
// typing past the limit and getting a 422 after she has written the note.
const RECOMMENDED_NOTE_MAX = FORM_SHARED.field_max.ProducerUpdate.recommended_note;

function Field({ label, children, full = false }) {
  return (
    <label className={`block ${full ? "md:col-span-2" : ""}`}>
      <span className="block text-sm text-muted mb-1">{label}</span>
      {children}
    </label>
  );
}

/**
 * @param {{ initial?: any, producerId?: any, unsavedSections?: string[],
 *   reportDirty?: (key: string, dirty: boolean) => void,
 *   prefill?: Record<string, any> | null,
 *   galleryExtra?: ((upload: (files: File[]) => Promise<void>, busy: boolean) => any) | null,
 *   onPrefillApplied?: (() => void) | null, logoCandidate?: string | null }} props
 *   unsavedSections — MEH-3915: titles of the edit page's sections that have
 *   their own save and hold unsaved edits; while any does, the save waits.
 *   reportDirty — this form reports itself as "form"; also handed to the
 *   locations editor below, which is one of them.
 *   prefill — MEH-4049/4141: the «הוסף למהמקור» extension's values (create: and
 *   tick «טיוטה»; a draft's edit: its empty fields only, lib/extension-import.js).
 *   galleryExtra — MEH-4049: drawn under the gallery picker with its uploader
 *   (the extension's photo picker on the new page and a draft's edit page).
 */
export default function ProducerForm({ initial = null, producerId = null, unsavedSections = [], reportDirty = undefined, prefill = null, galleryExtra = null, onPrefillApplied = null, logoCandidate = null }) {
  // MEH-3861: the first date a picker allows, the same in both renders.
  const today = useIsraelToday();
  // MEH-3333: the page-open values of the fields another editor can change
  // while this form is open (the locations editor below writes the primary
  // row, which is where city / lat / lng come from).
  // MEH-4208: seeded from the business on the first render, like `form`.
  const [seed, setSeed] = useState(() => initial ? seedFromInitial(initial) : {
    city: "",
    lat: "",
    lng: "",
    owner_bio: "",
    owner_photo_url: "", logo_url: "", // MEH-3611
    secondary_phone: "",
    secondary_phone_label: "",
  });
  const t = useTranslations("admin");
  // MEH-1242 PR2: reuse the owner LocationCard's Hebrew copy for the admin
  // address search — no new i18n keys (see dashboard.producer.location).
  const tLoc = useTranslations("dashboard.producer.location");
  const tStands = useTranslations("market_stands"); // MEH-4423
  const tRoot = useTranslations(); // MEH-4423: MarketStandsField reads full keys
  // MEH-1508 ch2: the admin cross-check selects reuse the owner form's locked
  // dietary-scope copy (§6.5) — one SoT, no admin-specific strings.
  const tDiet = useTranslations("dashboard.producer.dietaryScope");
  // MEH-1943 chunk 3: the delivery 422s resolve to the owner DeliveryCard's
  // copy (dashboard.producer.delivery.errors.<code>) — one home per sentence.
  const tDelivery = useTranslations("dashboard.producer.delivery");
  const tPlaces = useTranslations("settings.locations");
  const tAvail = useTranslations("dashboard.producer.availability");
  const router = useRouter();
  const { run, isBusy } = useAdminAction();
  // MEH-4208: start from the business, not an empty form.
  const [form, setForm] = useState(() => (initial ? formFromInitial(initial) : EMPTY_PRODUCER_FORM));
  // MEH-2325: create-only. Kept out of `form` so the edit payload can never
  // carry it — a draft is born as a draft, never turned into one later.
  const [asDraft, setAsDraft] = useState(false);
  // MEH-3883: create-only. The 409 list of businesses we already have, with
  // the compared values it was checked against; a second, explicit click
  // resends the form with allow_duplicate. Edit a compared field and the list
  // (and its «create anyway») goes away: the new values were never checked.
  const [dup, setDup] = useState(/** @type {{ matches: any[], total: number, key: string } | null} */ (null));
  const allowDuplicateRef = useRef(false);
  const formRef = useRef(/** @type {HTMLFormElement | null} */ (null));
  const dupKey = [form.phone, form.secondary_phone, form.contact_email, form.instagram, form.website, form.facebook].join("|");
  const [blockedByUnsaved, setBlockedByUnsaved] = useState(false);
  // MEH-4364: a failed save stays on screen beside the button. The toast alone
  // lasted 2.8 s at the bottom of a long form, so «צור עסק» looked dead.
  // REUSES: app/[locale]/producer/dashboard/edit/cards/ContactChannelsCard.jsx errorMsg
  const [saveError, setSaveError] = useState(/** @type {string | null} */ (null));
  // Once every section is saved the note goes, and a section edited after
  // that brings it back only on the next press of save. Reset during render
  // (React's «adjusting state when a prop changes»), not in an effect.
  if (blockedByUnsaved && !unsavedSections.length) setBlockedByUnsaved(false);
  // MEH-3818: through the shared read cache. The edit and new pages read the
  // same key before they draw the form, so the list is here on the form's
  // first paint instead of being inserted into it a moment later and pushing
  // every field below it down (CLS 0.12–0.20, MEH-3809 guard; field p75
  // 0.28 on edit and 1.0 on new, Sentry 25/11).
  const categoriesRead = useApi("/categories");
  const categoriesData = categoriesRead.data;
  const categories = Array.isArray(categoriesData) ? categoriesData : [];
  // MEH-1242 PR2: free-text address backing the AddressSearch combobox.
  const [addressText, setAddressText] = useState("");
  // MEH-1506: admin-only Google Place lookup — search by the producer's own
  // name+city, admin PICKS a candidate to fill google_place_id. NO auto-select:
  // even a single candidate is a click. Nothing here is persisted except the
  // chosen place_id (ToS §3.2.3(b) — count is display-only).
  const [placeCandidates, setPlaceCandidates] = useState(null);
  const [placeSearching, setPlaceSearching] = useState(false);
  const [placeSearchState, setPlaceSearchState] = useState(null); // null | "empty" | "error"

  // MEH-4208: the form and its seed start from the business (the useState
  // initialisers above), so this only refills them when the page hands a new
  // `initial` (after a save or a page fill). Done during render, so the new
  // values are on screen in the same frame (MEH-4467: was an effect).
  const [formFor, setFormFor] = useState(initial);
  // MEH-4467: the hours picker seeds its rows once, so a refill remounts it.
  const [hoursSeed, setHoursSeed] = useState(0);
  // MEH-4467: the form as the server has it now, after a save and after an
  // owner photo (stored by its upload); what differs from it is unsaved.
  const [stored, setStored] = useState(() => (initial ? formFromInitial(initial) : null));
  const [hoursValid, setHoursValid] = useState(true);
  const [hoursBlocked, setHoursBlocked] = useState(false);
  const hoursRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  if (initial !== formFor) {
    setFormFor(initial);
    if (initial) {
      setHoursSeed((n) => n + 1);
      setHoursValid(true);
      setSeed(seedFromInitial(initial));
      setForm(formFromInitial(initial));
      setStored(formFromInitial(initial));
    }
  }

  // MEH-4467: the page-fill save refills this form, so it waits while there is
  // unsaved text here.
  const unsaved = useMemo(
    () => Boolean(stored) && JSON.stringify(form) !== JSON.stringify(stored),
    [form, stored],
  );
  useEffect(() => {
    reportDirty?.("form", unsaved);
  }, [reportDirty, unsaved]);

  // MEH-4049: the extension's values, on the create form only, once.
  useExtensionPrefill(prefill, producerId, setForm, setAsDraft, onPrefillApplied);

  const update = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  // MEH-1242 PR2: Nominatim address pick → fill lat/lng/city. Never clobber an
  // existing city when the result lacks one. REUSES edit/cards.jsx LocationCard.
  const handleAddressSelect = (picked) => {
    setForm((f) => ({
      ...f,
      lat: picked.lat ?? f.lat,
      lng: picked.lng ?? f.lng,
      city: picked.city || f.city,
    }));
  };

  // MEH-1506: run Places Text Search for this producer (name+city, server-side)
  // and show up to 3 candidates. 204 / empty → "no results"; reject → "error".
  // Only available in edit mode — the endpoint reads name+city from the DB row.
  const handleGooglePlaceSearch = async () => {
    if (!producerId || placeSearching) return;
    setPlaceSearching(true);
    setPlaceCandidates(null);
    setPlaceSearchState(null);
    try {
      const r = await api.get(`/admin/producers/${producerId}/google-place-candidates`);
      const candidates = r.data?.candidates;
      if (r.status === 204 || !candidates?.length) {
        setPlaceSearchState("empty");
      } else {
        setPlaceCandidates(candidates);
      }
    } catch {
      setPlaceSearchState("error");
    } finally {
      setPlaceSearching(false);
    }
  };

  // MEH-1506: admin clicks a candidate → fill google_place_id, clear the list.
  const pickPlaceCandidate = (placeId) => {
    update("google_place_id", placeId);
    setPlaceCandidates(null);
    setPlaceSearchState(null);
  };

  const toggleCategory = (id) => {
    setForm((f) => {
      const exists = f.category_ids.includes(id);
      return {
        ...f,
        category_ids: exists
          ? f.category_ids.filter((x) => x !== id)
          : [...f.category_ids, id],
      };
    });
  };

  // MEH-3915: one photo at a time, each kept as soon as it is up; a failure
  // stays under the picker (useGalleryUpload) instead of a passing toast.
  const gallery = useGalleryUpload((url) =>
    setForm((f) => ({ ...f, images: [...(f.images || []), url] })),
  );
  const handleImageUpload = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = ""; // the same file can be picked again after a failure
    gallery.upload(files.slice(0, Math.max(0, GALLERY_MAX - (form.images?.length ?? 0)))); // MEH-4229
  };

  const removeImage = (url) => {
    setForm((f) => ({ ...f, images: f.images.filter((u) => u !== url) }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    // MEH-3883: read-and-clear, so only the «create anyway» send carries it.
    const allowDuplicate = allowDuplicateRef.current;
    allowDuplicateRef.current = false;
    setSaveError(null);
    // MEH-3915: a save leaves the page, so edits waiting in a section with
    // its own «שמירה» (delivery, order window, payment) would be lost unseen.
    if (unsavedSections.length) {
      setBlockedByUnsaved(true);
      return;
    }
    setHoursBlocked(!hoursValid);
    if (!hoursValid) {
      // The picker is far above «שמירה»: bring the wrong day to her.
      hoursRef.current?.querySelector('[role="alert"]')?.scrollIntoView?.({ block: "center" });
      return;
    }
    // Explicit field list (no {...form} spread): the legacy delivery_cities
    // column is never sent — delivery_area_cities is the sole cities channel
    // (MEH-903). Save routes through useAdminAction (MEH-228): per-key
    // in-flight lock + central error toast (no swallowed failures).
    const payload = {
      name: form.name,
      // MEH-2432: the server rejects "" for a name field, so blank goes as null.
      contact_name: form.contact_name?.trim() || null,
      opening_hours: form.opening_hours,
      phone: form.phone,
      instagram: form.instagram,
      website: form.website,
      whatsapp_group: form.whatsapp_group,
      primary_contact_method: form.primary_contact_method,
      // MEH-17 — Pydantic's EmailStr rejects empty strings; null is fine.
      contact_email: form.contact_email?.trim() || null,
      facebook: form.facebook,
      tiktok: form.tiktok, // MEH-4564
      external_order_form: form.external_order_form,
      reservation_url: form.reservation_url, // MEH-4564
      city: form.city,
      lat: form.lat === "" ? null : parseFloat(form.lat),
      lng: form.lng === "" ? null : parseFloat(form.lng),
      slug: form.slug,
      // MEH-1490: admin-only Google Place ID mapping. Blank → null (clears the
      // mapping). The value round-trips (pre-filled from ProducerDetailOut) so
      // an unrelated save never wipes an existing mapping.
      google_place_id: form.google_place_id?.trim() || null,
      description: form.description,
      short_description: form.short_description,
      // MEH-3338: blank bio → null clears it. The photo is uploaded (and saved)
      // by its own admin route; null here is the «הסרת תמונה» path.
      owner_bio: form.owner_bio?.trim() || null,
      // MEH-3339: a label only travels with a number (the API refuses a
      // label alone), so clearing the number clears the label too.
      secondary_phone: form.secondary_phone?.trim() || null,
      // MEH-3339 (review): sent as typed. The server clears the label with an
      // emptied number and refuses a label with no number (a visible error,
      // not a silently dropped label).
      secondary_phone_label: form.secondary_phone_label?.trim() || null,
      owner_photo_url: form.owner_photo_url || null, logo_url: form.logo_url || null, // MEH-3611
      top_product_name: form.top_product_name?.trim() || null,
      price_range: form.price_range,
      // MEH-1541: "" clears the year; else send the integer (server validates 1800..now).
      established_year:
        String(form.established_year).trim() === ""
          ? null
          : Number(form.established_year),
      category_ids: form.category_ids,
      grass_fed: form.grass_fed,
      // MEH-1508 ch2: admin sets/cross-checks the declared dietary scope.
      vegan_scope: form.vegan_scope,
      vegetarian_scope: form.vegetarian_scope,
      gluten_free_facility: form.gluten_free_facility,
      is_recommended: form.is_recommended,
      producer_license_number: form.producer_license_number,
      // MEH-2072: "" means "not captured" and must reach the API as null, not
      // as an empty string — the column is DATE and "" would 422. Sending null
      // explicitly (rather than omitting the key) is what lets the admin CLEAR
      // a date she entered by mistake.
      license_expires_at: form.license_expires_at || null,
      // MEH-1287 chunk B: same ""-is-not-a-date reasoning as the line above,
      // and the same reason for sending null rather than omitting the key —
      // clearing the mark is how a season ends early.
      in_season_until: form.in_season_until || null,
      // MEH-2274: same ""-is-not-a-value reasoning. `recommended_at` is NOT
      // sent — it is stamped from the transition in admin.py, and supplying it
      // here would be a second authority over the same clock (schemas.py says
      // so on the field itself).
      recommended_note: form.recommended_note || null,
      admin_notes: form.admin_notes,
      images: form.images,
      // MEH-213 — location mode
      has_physical_location: form.has_physical_location,
      by_arrangement: form.has_physical_location && form.by_arrangement,
      offers_delivery: form.offers_delivery,
      delivery_nationwide: form.delivery_nationwide,
      // MEH-903 A: delivery_area_cities → delivery_areas table (single SoT);
      // the legacy delivery_cities column is intentionally omitted.
      delivery_area_cities: form.delivery_cities,
      ...(producerId ? {} : { partner_stores: form.partner_stores }), // MEH-3977: create only
      // MEH-4423: create only too — the edit page's DeliveryCard sends it there.
      ...(producerId ? {} : { sells_at_markets: form.sells_at_markets }),
      ...(!producerId && form.sells_at_markets ? { market_stands: marketStandsForPayload(form.market_stands) } : {}),
      // MEH-1255: exclusion list only meaningful in nationwide mode; the
      // toggle already clears it otherwise, and the backend guard enforces it.
      delivery_excluded_cities: form.delivery_nationwide
        ? form.delivery_excluded_cities
        : [],
      // MEH-291 — unified availability; clear vacation_until when not on vacation.
      availability_state: form.availability_state,
      vacation_until:
        form.availability_state === "on_vacation" && form.vacation_until
          ? form.vacation_until
          : null,
      // MEH-4571: «נפתח בקרוב» until this day; empty = already open.
      opening_date: form.opening_date || null,
    };

    run(
      "producer-save",
      async () => {
        if (producerId) {
          // MEH-2699: reservist_owned rides the EDIT payload only — the admin
          // PUT accepts it (ProducerUpdate) while ProducerAdminCreate has no
          // such field, and the checkbox renders on edit only. It is sent only
          // when the admin changed it: the owner can flip it from the
          // dashboard while this form is open, and an unrelated admin save
          // must not overwrite that with the value loaded at page open.
          const reservistChanged =
            !!form.reservist_owned !== !!initial?.reservist_owned;
          // MEH-3625: this form resends nearly the whole business; `seen` keeps
          // what the owner saved meanwhile in the fields nobody touched here.
          await api.put(`/admin/producers/${producerId}`, withSeen({
            ...changedOnly(payload, form, seed),
            ...(reservistChanged && { reservist_owned: !!form.reservist_owned }),
          }, initial));
          setStored(form);
          showToast.success(tRoot("settings.profile.saved_msg"));
        } else if (asDraft) {
          // MEH-2325: land on the draft's edit page, where the claim-link
          // panel lives — the next thing the admin does is mint the link.
          const r = await api.post("/admin/producers", { ...payload, as_draft: true, allow_duplicate: allowDuplicate });
          showToast.success(t("producers.form.toast_draft"));
          const created = ProducerAdminCreatedSchema.safeParse(r.data);
          // The draft exists either way; without an id the list is where she finds it.
          router.push(created.success ? `/admin/producers/${created.data.id}/edit` : "/admin/producers");
          return;
        } else {
          await api.post("/admin/producers", { ...payload, allow_duplicate: allowDuplicate });
          showToast.success(t("producers.form.toast_created"));
        }
        router.push("/admin/producers");
      },
      (err) => {
        const found = duplicateMatchesOf(err);
        setDup(found && { ...found, key: dupKey });
        if (found) return;
        const message =
          detailToMessage(err.response?.data?.detail, makeDeliveryCodeResolver(tDelivery)) ||
          t("producers.form.errors.save");
        setSaveError(message);
        showToast.error(message);
      },
    );
  };

  // Create only: what keeps «save» off. Said beside the fields and again beside
  // the button, which is a full screen further down.
  const noReach = !producerId && !form.has_physical_location && !form.offers_delivery && form.partner_stores.length === 0 && !form.sells_at_markets;
  const standsProblem = !producerId && form.sells_at_markets ? marketStandsProblem(form.market_stands) : null;

  return (
    <>
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-6 max-w-4xl">
      <Section title={t("producers.form.sections.basic")}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* MEH-1128 Wave C: single-line fields via ui/Input (labels move to
              the primitive's htmlFor slot). Field stays for the selects. */}
          <Input
            label={t("producers.form.fields.name")}
            required
            value={form.name}
            onChange={(e) => update("name", e.target.value)}
            {...serverTextLimit(FORM_SHARED.field_max.ProducerAdminCreate.name)}
          />
          <Input
            label={t("producers.form.fields.contact_name")}
            value={form.contact_name}
            {...serverTextLimit(SHARED.person_name_max)}
            onChange={(e) => update("contact_name", e.target.value)}
          />
          <Input
            type="tel"
            label={t("producers.form.fields.phone")}
            value={form.phone}
            onChange={(e) => update("phone", e.target.value)}
            placeholder={t("producers.form.fields.phone_placeholder")}
          />
          <Input
            type="tel"
            dir="ltr"
            label={t("producers.form.fields.secondary_phone")}
            value={form.secondary_phone}
            onChange={(e) => update("secondary_phone", e.target.value)}
          />
          <Input
            label={t("producers.form.fields.secondary_phone_label")}
            value={form.secondary_phone_label}
            {...serverTextLimit(FORM_SHARED.field_max.ProducerAdminCreate.secondary_phone_label)}
            onChange={(e) => update("secondary_phone_label", e.target.value)}
          />
          <Input
            label={t("producers.form.fields.instagram")}
            value={form.instagram}
            onChange={(e) => update("instagram", e.target.value)}
            placeholder={t("producers.form.fields.instagram_placeholder")}
            dir="ltr"
          />
          <Input
            label={t("producers.form.fields.website")}
            value={form.website}
            {...serverTextLimit(FORM_SHARED.field_max.ProducerUpdate.website)}
            onChange={(e) => update("website", e.target.value)}
            placeholder={t("producers.form.fields.website_placeholder")}
            dir="ltr"
          />
          <Input
            label={t("producers.form.fields.whatsapp_group")}
            value={form.whatsapp_group}
            {...serverTextLimit(FORM_SHARED.field_max.ProducerUpdate.whatsapp_group)}
            onChange={(e) => update("whatsapp_group", e.target.value)}
            placeholder={t("producers.form.fields.whatsapp_group_placeholder")}
            dir="ltr"
            // MEH-2626: group OR channel; the hint recommends a channel.
            helperText={t("producers.form.fields.whatsapp_group_hint")}
          />
          {/* MEH-17 — primary contact method + business email. */}
          <Field label={t("producers.form.fields.primary_contact")}>
            <Select inline size="md"
              value={form.primary_contact_method}
              onChange={(e) => update("primary_contact_method", e.target.value)}
              className="w-full"
            >
              <option value="whatsapp">{t("producers.form.fields.primary_contact_whatsapp")}</option>
              <option value="phone">{t("producers.form.fields.primary_contact_phone")}</option>
              <option value="website">{t("producers.form.fields.primary_contact_website")}</option>
              <option value="email">{t("producers.form.fields.primary_contact_email")}</option>
              <option value="instagram">{t("producers.form.fields.primary_contact_instagram")}</option>
              <option value="facebook">{t("producers.form.fields.primary_contact_facebook")}</option>
              <option value="external_order">{t("producers.form.fields.primary_contact_external_order")}</option>
              <option value="reservation">{t("producers.form.fields.primary_contact_reservation")}</option>
            </Select>
          </Field>
          <Input
            type="email"
            label={t("producers.form.fields.contact_email")}
            value={form.contact_email}
            {...serverTextLimit(FORM_SHARED.field_max.ProducerUpdate.contact_email)}
            onChange={(e) => update("contact_email", e.target.value)}
            placeholder={t("producers.form.fields.contact_email_placeholder")}
            dir="ltr"
          />
          {/* MEH-296 3d — new contact channels */}
          <Input
            label={t("producers.form.fields.facebook")}
            value={form.facebook}
            {...serverTextLimit(FORM_SHARED.field_max.ProducerUpdate.facebook)}
            onChange={(e) => update("facebook", e.target.value)}
            placeholder={t("producers.form.fields.facebook_placeholder")}
            dir="ltr"
          />
          <Input
            label={t("producers.form.fields.tiktok")}
            value={form.tiktok}
            {...serverTextLimit(FORM_SHARED.field_max.ProducerUpdate.tiktok)}
            onChange={(e) => update("tiktok", e.target.value)}
            placeholder="@hasade"
            dir="ltr"
          />
          <Input
            label={t("producers.form.fields.external_order_form")}
            value={form.external_order_form}
            {...serverTextLimit(FORM_SHARED.field_max.ProducerUpdate.external_order_form)}
            onChange={(e) => update("external_order_form", e.target.value)}
            placeholder={t("producers.form.fields.external_order_form_placeholder")}
            dir="ltr"
          />
          {/* MEH-4564: the table-booking link. */}
          <Input
            label={t("producers.form.fields.reservation_url")}
            value={form.reservation_url}
            {...serverTextLimit(FORM_SHARED.field_max.ProducerUpdate.reservation_url)}
            onChange={(e) => update("reservation_url", e.target.value)}
            placeholder={t("producers.form.fields.external_order_form_placeholder")}
            dir="ltr"
          />
          {/* MEH-2452: the same city list as registration and the owner's
              locations editor (LocationsEditor.jsx), not free text — the city
              filter matches exactly, so an off-list spelling hid the business
              under its own city. Off-list text is still accepted, on purpose
              and like LocationsEditor: the label is «עיר / אזור», and an
              admin sometimes enters a region the list does not carry. */}
          <CitySearch
            id="admin-producer-city"
            labelVisible
            label={t("producers.form.fields.city")}
            value={form.city}
            onChange={(v) => update("city", v)}
          />
          <Input
            label={t("producers.form.fields.slug")}
            value={form.slug}
            onChange={(e) => update("slug", e.target.value)}
            placeholder={t("producers.form.fields.slug_placeholder")}
          />
          {/* MEH-1490: admin-only Google Place ID mapping. The public trust
              line shows only when this is set AND the live Google profile has
              ≥10 reviews. place_id only — never a Maps URL (validated server-side).
              MEH-1506: "חפשי בגוגל" runs Places Text Search (name+city) and the
              admin PICKS a candidate to fill this field — no auto-select. */}
          <div className="md:col-span-2 space-y-2">
            <Input
              label={t("producers.form.fields.google_place_id")}
              value={form.google_place_id}
              onChange={(e) => update("google_place_id", e.target.value)}
              placeholder={t("producers.form.fields.google_place_id_placeholder")}
              helperText={t("producers.form.fields.google_place_id_hint")}
            />
            {producerId && (
              <div>
                <Button
                  type="button"
                  onClick={handleGooglePlaceSearch}
                  disabled={placeSearching}
                  variant="outlined" size="sm"
                >
                  {placeSearching
                    ? t("producers.form.fields.google_place_searching")
                    : t("producers.form.fields.google_place_search")}
                </Button>
                <p className="mt-1 text-xs text-muted">
                  {t("producers.form.fields.google_place_search_hint")}
                </p>
                {placeSearchState === "empty" && (
                  <p className="mt-2 text-sm text-muted" role="status">
                    {t("producers.form.fields.google_place_no_results")}
                  </p>
                )}
                {placeSearchState === "error" && (
                  <InlineMessage className="mt-2">
                    {t("producers.form.fields.google_place_error")}
                  </InlineMessage>
                )}
                {placeCandidates?.length > 0 && (
                  <ul className="mt-2 space-y-1.5">
                    {placeCandidates.map((c) => {
                      const lowReviews = c.user_rating_count < GOOGLE_MIN_REVIEWS;
                      return (
                        <li key={c.place_id}>
                          <Pressable
                            type="button"
                            onClick={() => pickPlaceCandidate(c.place_id)}
                            className="w-full rounded-lg border border-border p-2.5 text-start text-sm hover:bg-background-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <span className="block font-medium text-text">
                              {c.display_name}
                            </span>
                            {c.formatted_address && (
                              <span className="block text-xs text-muted">
                                {c.formatted_address}
                              </span>
                            )}
                            <span className="block text-xs text-muted">
                              {t("producers.form.fields.google_place_reviews", {
                                count: c.user_rating_count,
                              })}
                            </span>
                            {lowReviews && (
                              <span className="mt-0.5 block text-xs text-error">
                                {t("producers.form.fields.google_place_low_reviews")}
                              </span>
                            )}
                          </Pressable>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
          {/* MEH-1242 PR2: raw lat/lng inputs replaced by AddressSearch
              (Nominatim geocode) — onSelect fills lat/lng/city. Raw coords
              stay editable behind the collapsed manual-edit disclosure below
              (admin escape hatch). REUSES: components/AddressSearch.jsx +
              edit/cards.jsx LocationCard. */}
          <div className="md:col-span-2">
            <label htmlFor="admin-producer-address" className="block text-sm text-muted mb-1">
              {tLoc("heading")}
            </label>
            <AddressSearch
              id="admin-producer-address"
              value={addressText}
              onChange={setAddressText}
              onSelect={handleAddressSelect}
            />
            <p className="text-xs text-muted mt-1">{tLoc("subtitle")}</p>
            {form.lat !== "" && form.lng !== "" && (
              <p className="text-xs text-muted mt-2">
                {tLoc("current_prefix")}{" "}
                <span className="text-text">
                  {form.city ? `${form.city} · ` : ""}
                  <span dir="ltr">{form.lat}, {form.lng}</span>
                </span>
              </p>
            )}
            <details className="mt-3">
              <summary className="-my-3.5 md:-my-2 py-3.5 md:py-2 min-w-touch md:min-w-0 text-xs text-primary underline cursor-pointer w-fit">
                {t("common.edit")}
              </summary>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
                <Input
                  type="number"
                  step="any"
                  label={t("producers.form.fields.lat")}
                  value={form.lat}
                  onChange={(e) => update("lat", e.target.value)}
                />
                <Input
                  type="number"
                  step="any"
                  label={t("producers.form.fields.lng")}
                  value={form.lng}
                  onChange={(e) => update("lng", e.target.value)}
                />
              </div>
            </details>
          </div>
        </div>
      </Section>

      <Section title={t("producers.form.sections.categories_tags")}>
        {/* MEH-1297: primary-first + ≤3 cap hint (parity with the register CategorySelector) */}
        <p className="text-xs text-fg-muted mb-2">
          {t("producers.form.category_cap_hint")}
        </p>
        {categoriesData === undefined && categoriesRead.error && !categoriesRead.isValidating && (
          // Not the owner's «רעננו את הדף»: a refresh here loses what was typed.
          <div className="mb-4">
            <AdminLoadError onRetry={() => categoriesRead.mutate()} testId="admin-categories-error" />
          </div>
        )}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(6rem,100%),1fr))] md:grid-cols-3 gap-2 mb-4">
          {categories.map((c) => {
            // MEH-1297: first-selected = primary; cap blocks new picks at 3.
            const checked = form.category_ids.includes(c.id);
            const isPrimary = form.category_ids[0] === c.id;
            const capDisabled =
              !checked && form.category_ids.length >= MAX_CATEGORIES;
            return (
              <Checkbox
                key={c.id}
                className="flex items-center gap-2 text-sm"
                checked={checked}
                disabled={capDisabled}
                onChange={() => toggleCategory(c.id)}
              >
                <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                  <span className="min-w-0">{c.name}</span>
                  {isPrimary && (
                    <span
                      data-testid="admin-primary-badge"
                      className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-compact font-medium text-primary-dark"
                    >
                      {t("producers.form.primary_badge")}
                    </span>
                  )}
                </span>
              </Checkbox>
            );
          })}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pt-4 border-t border-border">
          <Checkbox
            className="flex items-center gap-2 text-sm"
            checked={form.grass_fed}
            onChange={(e) => update("grass_fed", e.target.checked)}
          >
            <Cow size={16} className="inline align-[-2px] text-primary" aria-hidden="true" /> {t("producers.form.fields.grass_fed")}
          </Checkbox>
          {/* MEH-2699: owner-declared reservist claim — shown on edit so the
              admin can see it and correct a false declaration. */}
          {producerId && (
            <Checkbox
              className="flex items-center gap-2 text-sm"
              name="reservist_owned"
              checked={!!form.reservist_owned}
              onChange={(e) => update("reservist_owned", e.target.checked)}
            >
              <Medal size={16} className="inline align-[-2px] text-primary" aria-hidden="true" /> {t("producers.form.fields.reservist_owned")}
            </Checkbox>
          )}
          {/* MEH-293: dietary checkboxes (gluten_free / vegan / lactose_free) moved to per-product. */}
          {/* MEH-766 ch3: "verified" checkbox removed — verification is the
              admin doc-grant flow (grant-verified → verified_at), not a free toggle. */}
          <Checkbox
            className="flex items-center gap-2 text-sm"
            boxClassName="accent-accent"
            checked={!!form.is_recommended}
            onChange={(e) => update("is_recommended", e.target.checked)}
          >
            {t("producers.form.fields.recommended")}
          </Checkbox>
          {/* MEH-2274 (MEH-1494 chunk B, frontend half). Three deliberate
              choices here, each of which the backend already decided:

              1. ALWAYS RENDERED, not gated on `is_recommended`. admin.py
                 does not clear the note on an un-pick — it is the record of
                 why the decision was made, and hiding it behind the toggle
                 would make an un-picked business look like it never had one.
              2. `recommended_at` is READ-ONLY. It is stamped from the
                 transition in admin.py, so there is no input for it; showing
                 it as an editable date would invite a second authority over
                 a clock the server owns.
              3. NULL on a PICKED business is not missing data — it means the
                 pick predates the column, and admin.py's review-due clause
                 counts exactly that row as due. So it renders the review
                 string, never a blank date. On an UNPICKED business there is
                 nothing to say, so nothing is rendered. */}
          <div className="md:col-span-2">
            <Field label={t("producers.form.fields.recommended_note")}>
              {/* eslint-disable-next-line design-system/no-placeholder-as-label -- labelled by the local <Field> wrapper, which is a <label> */}
              <Textarea
                id="admin-producer-recommended-note"
                value={form.recommended_note}
                onChange={(e) => update("recommended_note", e.target.value)}
                maxLength={RECOMMENDED_NOTE_MAX}
                placeholder={t(
                  "producers.form.fields.recommended_note_placeholder"
                )}
                className="h-20 resize-none"
              />
            </Field>
            <p className="text-xs text-fg-muted mt-1">
              {t("producers.form.fields.recommended_note_hint")}
            </p>
            {/* MEH-2276 — `initial?.recommended_at` (load-time) under a
                `form.is_recommended` (live) condition looks like a stale-data
                bug and is not one, for a reason that lives at the OTHER end of
                this file: a successful save calls
                `router.push("/admin/producers")` (:525), so the form
                navigates away and no one is ever left looking at a stamp the
                save has just invalidated. Re-entering through the edit page
                refetches. Before a save, ticking the box shows «מעולם לא»,
                which is accurate — the server has not stamped anything yet.

                Written down because the dependency is non-local: swap that
                push for a toast that keeps the admin on the form, and this
                line starts lying with nothing here to show it. */}
            {form.is_recommended && (
              <p className="text-xs text-fg-muted mt-1">
                {initial?.recommended_at
                  ? `${t("producers.form.fields.recommended_at")} ${formatDate(initial.recommended_at, "he")}`
                  : t("producers.form.fields.recommended_at_never")}
              </p>
            )}
          </div>
          {/* MEH-1287 chunk B: the seasonal mark lives beside the editorial
              "מומלץ" toggle because it is the same kind of decision — the
              editor's, never the owner's (`in_season_until` is on the admin
              write schema only). A DATE and not a checkbox: the mark expires
              by itself, so nobody has to remember to clear it at the end of a
              season. No `min` — re-reading an old season is legitimate. */}
          <div>
            <DateField
              size="md"
              id="admin-producer-in-season-until"
              label={t("producers.form.fields.in_season_until")}
              value={form.in_season_until}
              onChange={(v) => update("in_season_until", v)}
            />
            <p className="text-xs text-fg-muted mt-1">
              {t("producers.form.fields.in_season_until_hint")}
            </p>
          </div>
          {/* MEH-1508 ch2: business-level dietary scope — admin sees + cross-checks
              the owner's declaration during manual approval. YES/NO → all/some for
              vegan/vegetarian; 3-way facility state for gluten. Lactose omitted
              (§6.3). Copy is the owner form's locked §6.5 strings (tDiet).
              One grid cell per question: alone in the grid, a note stood
              beside the next question (MEH-4467). */}
          <div className="space-y-1">
            <Field label={tDiet("q_vegan")}>
              <Select inline size="sm"
                value={form.vegan_scope}
                onChange={(e) => update("vegan_scope", e.target.value)}
                className="w-full"
              >
                <option value="all">{tDiet("opt_yes")}</option>
                <option value="some">{tDiet("opt_no")}</option>
                <option value="unknown">{tDiet("opt_unknown")}</option>
              </Select>
            </Field>
            {/* MEH-3982: outside the <label>, so it is not read as the select's name. */}
            <DietaryScopeNotes
              axis="vegan"
              scope={form.vegan_scope}
              categories={categories.filter((cat) => form.category_ids.includes(cat.id))}
            />
          </div>
          <div className="space-y-1">
            <Field label={tDiet("q_vegetarian")}>
              <Select inline size="sm"
                value={form.vegetarian_scope}
                onChange={(e) => update("vegetarian_scope", e.target.value)}
                className="w-full"
              >
                <option value="all">{tDiet("opt_yes")}</option>
                <option value="some">{tDiet("opt_no")}</option>
                <option value="unknown">{tDiet("opt_unknown")}</option>
              </Select>
            </Field>
            {/* MEH-3982: outside the <label>, so it is not read as the select's name. */}
            <DietaryScopeNotes
              axis="vegetarian"
              scope={form.vegetarian_scope}
              categories={categories.filter((cat) => form.category_ids.includes(cat.id))}
            />
          </div>
          <div className="space-y-1">
            <Field label={tDiet("q_gluten")}>
              <Select inline size="sm"
                value={form.gluten_free_facility}
                onChange={(e) => update("gluten_free_facility", e.target.value)}
                className="w-full"
              >
                <option value="dedicated">{tDiet("gluten_dedicated")}</option>
                <option value="shared">{tDiet("gluten_shared")}</option>
                <option value="unknown">{tDiet("opt_unknown")}</option>
              </Select>
            </Field>
            <DietaryScopeNotes
              axis="gluten"
              scope={form.gluten_free_facility}
              categories={categories.filter((cat) => form.category_ids.includes(cat.id))}
              text={`${form.short_description ?? ""} ${form.description ?? ""}`}
            />
          </div>
        </div>

        {/* MEH-530: producer-license field — required when any selected
            category needs it, optional+collapsed otherwise. Format warning
            is inline + non-blocking (manual-approval flow per spec). */}
        <ProducerLicenseField
          form={form}
          categories={categories}
          update={update}
        />
      </Section>

      {/* MEH-213 — location type. MEH-3475: create only — on the edit page
          the owner's DeliveryCard below the form owns these fields. */}
      {!producerId && (
      <Section title={t("producers.form.sections.business_type")} testId="business-type-section">
        <div className="space-y-3">
          {/* MEH-2447: fixed hours or by arrangement, so a farm is no longer
              saved as «חנות פיזית». MEH-4006: the same field as the owner's
              DeliveryCard and /join — the place box, «מתי» only after it. */}
          <PlaceWhenField
            testIdPrefix="admin-place"
            boxClassName="flex items-center gap-2 text-sm"
            hasPlace={form.has_physical_location}
            arranged={form.has_physical_location && form.by_arrangement}
            labels={{
              place: t("producers.form.fields.place_onsite"),
              when: t("producers.form.fields.place_when"),
              onsite: t("producers.form.fields.when_onsite"),
              arranged: t("producers.form.fields.when_arranged"),
            }}
            onPlace={(on) => {
              update("has_physical_location", on);
              update("by_arrangement", false);
            }}
            onWhen={(v) => {
              update("has_physical_location", true);
              update("by_arrangement", v === "arranged");
            }}
          />
          <Checkbox
            className="flex items-center gap-2 text-sm"
            checked={form.offers_delivery}
            onChange={(e) => {
                const on = e.target.checked;
                update("offers_delivery", on);
                // MEH-1879: the delivery block below is CONDITIONALLY RENDERED
                // (`form.offers_delivery &&`), and unmounting it leaves its
                // state untouched — so unticking here used to submit
                // delivery_nationwide=true alongside offers_delivery=false,
                // which CHECK producer_nationwide_requires_delivery (MEH-1849)
                // rejects as a 500 on the manual-approval path.
                // All THREE fields the block owns are cleared, mirroring the
                // owner dashboard's normalisation (edit/cards.jsx). delivery_
                // cities is included deliberately: it submits as
                // delivery_area_cities ungated, so leaving it would write
                // delivery_areas rows onto a business declaring no delivery —
                // the cross-table contradiction no CHECK can express.
                if (!on) {
                  update("delivery_nationwide", false);
                  update("delivery_cities", []);
                  update("delivery_excluded_cities", []);
                }
              }}
          >
            {t("producers.form.fields.offers_delivery")}
          </Checkbox>
          {form.offers_delivery && (
            <div className="ms-[min(1.5rem,7.5vw)] space-y-3 border-s-2 border-border ps-[min(1rem,5vw)] pt-1">
              <Checkbox
                className="flex items-center gap-2 text-sm"
                checked={form.delivery_nationwide}
                onChange={(e) => {
                    update("delivery_nationwide", e.target.checked);
                    // Clear cities entering nationwide; clear exclusions leaving it.
                    if (e.target.checked) update("delivery_cities", []);
                    else update("delivery_excluded_cities", []);
                  }}
              >
                {t("producers.form.fields.delivery_nationwide")}
              </Checkbox>
              {!form.delivery_nationwide && (
                <div data-testid="delivery-cities-block">
                  <span className="block text-sm text-muted mb-1">{t("producers.form.fields.delivery_cities_label")}</span>
                  <CitiesAutocomplete
                    value={form.delivery_cities}
                    onChange={(cities) => update("delivery_cities", cities)}
                    showRegionChips
                  />
                  {/* MEH-3972: no cities is a valid state («משלוחים בתיאום מראש»),
                      not an error — an Instagram-only business says «יש משלוח»
                      without saying where. */}
                  {form.delivery_cities.length === 0 && (
                    <p className="text-xs text-muted mt-1">{tDelivery("delivery_cities_optional_hint")}</p>
                  )}
                </div>
              )}
              {/* MEH-1255: nationwide exclusion list — "לכל הארץ חוץ מ:" */}
              {form.delivery_nationwide && (
                <div>
                  <span className="block text-sm text-muted mb-1">{t("producers.form.fields.delivery_excluded_label")}</span>
                  <p className="text-xs text-fg-muted mb-1">{t("producers.form.fields.delivery_excluded_hint")}</p>
                  <CitiesAutocomplete
                    value={form.delivery_excluded_cities}
                    onChange={(cities) => update("delivery_excluded_cities", cities)}
                    showRegionChips
                  />
                </div>
              )}
            </div>
          )}
          {/* MEH-3977: same control as the owner's DeliveryCard. */}
          <PartnerStoresField
            value={form.partner_stores}
            onChange={(stores) => update("partner_stores", stores)}
            testId="admin-partner-stores"
          />
          {/* MEH-4423 (T9): «דוכן בשוק», as in the owner's DeliveryCard. */}
          <Checkbox
            className="flex items-center gap-2 text-sm"
            data-testid="admin-sells-at-markets"
            checked={form.sells_at_markets}
            onChange={(e) => update("sells_at_markets", e.target.checked)}
          >
            {tStands("field_label")}
          </Checkbox>
          {form.sells_at_markets && (() => {
            // Same rule as registration step 2; save stays off until it holds,
            // so the reason is shown, as the location-mode line below does.
            return (
              <>
                <MarketStandsField
                  stands={form.market_stands}
                  problem={standsProblem}
                  errorId="admin-market-stands-error"
                  onChange={(next) => update("market_stands", next)}
                  t={tRoot}
                />
                {standsProblem && (
                  <p id="admin-market-stands-error" className="text-xs text-danger-600" data-testid="admin-market-stands-error">
                    {standsProblem.messageKeys.map((key) => <span key={key} className="block">{tRoot(key)}</span>)}
                  </p>
                )}
              </>
            );
          })()}
          {noReach && (
            <p className="text-xs text-danger-600">{t("producers.form.fields.type_validation")}</p>
          )}
        </div>
      </Section>
      )}

      {/* MEH-3333: a business being created has no id for the locations editor
          below, so the create form keeps the pointer text. On the edit page this
          section had nothing in it (MEH-4467). */}
      {!producerId && (
        <Section title={t("producers.form.sections.delivery_pickup")}>
          <p className="text-sm text-fg-muted">
            {t("producers.form.fields.pickup_managed_in_locations")}
          </p>
        </Section>
      )}

      <Section title={t("producers.form.sections.description_price")}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* MEH-4229: same caps and counters as the owner's dashboard. */}
          <AdminDescriptionFields tagline={form.short_description} description={form.description} onChange={update} />
          <Input
            label={t("producers.form.fields.top_product")}
            value={form.top_product_name}
            onChange={(e) => update("top_product_name", e.target.value)}
            placeholder={t("producers.form.fields.top_product_placeholder")}
          />
          <Input
            label={t("producers.form.fields.price_range")}
            value={form.price_range}
            {...serverTextLimit(FORM_SHARED.field_max.ProducerUpdate.price_range)}
            onChange={(e) => update("price_range", e.target.value)}
            placeholder={t("producers.form.fields.price_range_placeholder")}
          />
          {/* MEH-1541: founding year (optional) — numeric, dir="ltr".
              MEH-1581: bounds derive from the shared helper (Israel-tz year),
              parity with the server validator (1800..israel_today().year). */}
          <Input
            type="number"
            label={t("producers.form.fields.established_year")}
            value={form.established_year}
            onChange={(e) => update("established_year", e.target.value)}
            min={MIN_ESTABLISHED_YEAR}
            max={currentIsraelYear()}
            dir="ltr"
            inputMode="numeric"
            placeholder={t("producers.form.fields.established_year_placeholder")}
          />
        </div>
      </Section>

      <Section title={t("producers.form.sections.owner_story")} testId="owner-story-section">
        <AdminOwnerStoryFields
          producerId={producerId}
          bio={form.owner_bio}
          photoUrl={form.owner_photo_url}
          onBioChange={(v) => update("owner_bio", v)}
          onPhotoChange={(v) => update("owner_photo_url", v)}
          onPhotoStored={(v) => {
            update("owner_photo_url", v);
            setStored((s) => (s ? { ...s, owner_photo_url: v } : s));
          }}
        />
      </Section>

      <Section title={t("producers.form.sections.images")}>
        <AdminLogoField url={form.logo_url} onChange={(v) => update("logo_url", v)} candidate={logoCandidate} />
        {/* MEH-4467: the native control read «Choose Files» in a Hebrew page. */}
        <label className="inline-flex rounded-full focus-within:ring-2 focus-within:ring-primary">
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={handleImageUpload}
            disabled={gallery.busy || (form.images?.length ?? 0) >= GALLERY_MAX}
            className="peer sr-only"
          />
          <span className="inline-flex items-center min-h-touch md:min-h-0 cursor-pointer whitespace-nowrap rounded-full border border-border px-4 py-2 text-sm peer-disabled:cursor-default peer-disabled:opacity-50">
            {t("producers.form.fields.add_images")}
          </span>
        </label>
        {gallery.busy && <p className="text-sm text-muted mt-2">{t("producers.form.uploading")}</p>}
        {gallery.failure && (
          <InlineMessage className="mt-2" data-testid="gallery-upload-error">
            {gallery.failure}
          </InlineMessage>
        )}
        {galleryExtra?.(gallery.upload, gallery.busy)}
        {/* MEH-3320: main-photo marker + «make main» live in AdminPhotoGrid. */}
        <AdminPhotoGrid
          images={form.images ?? []}
          onChange={(images) => setForm((f) => ({ ...f, images }))}
          onRemove={removeImage}
        />
        <AdminVideoRemove key={initial?.video?.url} producerId={producerId} video={initial?.video} />
      </Section>

      <Section title={t("producers.form.sections.hours")}>
        {/* The owner's own day picker. A saved value nobody touches is sent
            back as it was, and one the picker cannot read is shown above it. */}
        <div ref={hoursRef}>
          <LocationHoursField
            key={hoursSeed}
            value={form.opening_hours}
            onChange={(v) => update("opening_hours", v)}
            onValidityChange={setHoursValid}
            // Not a location, so no «where these hours appear» line.
            kind="business"
          />
        </div>
      </Section>

      <Section title={<>{t("producers.form.sections.availability")} <InfoTooltip content={t("producers.form.sections.availability_tooltip")} label={t("producers.form.sections.availability_tooltip_label")} position="bottom" /></>}>
        {/* MEH-2759 / MEH-2782: pause-only — these are the only two values. */}
        <div className="flex flex-wrap gap-2 mb-3">
          {[
            { value: "accepting_orders", labelKey: "producers.form.fields.avail_accepting" },
            { value: "on_vacation",      labelKey: "producers.form.fields.avail_vacation" },
          ].map(({ value, labelKey }) => (
            <Pressable
              key={value}
              type="button"
              onClick={() => update("availability_state", value)}
              className={`min-h-touch md:min-h-0 px-4 py-1.5 rounded-full text-sm border transition ${
                form.availability_state === value
                  ? "bg-primary text-white border-primary"
                  : "border-border text-text hover:border-primary"
              }`}
            >
              {t(labelKey)}
            </Pressable>
          ))}
        </div>
        {form.availability_state === "on_vacation" && (
          <DateField
            size="md"
            label={t("producers.form.fields.vacation_until")}
            value={form.vacation_until}
            // MEH-1983: Israel's today, not UTC's — the server validates
            // vacation_until against israel_today().
            min={today}
            onChange={(v) => update("vacation_until", v)}
          />
        )}
        {/* MEH-4571: «נפתח בקרוב». No `min`: a past date is simply open, and
            the form resubmits it on every save. */}
        <div className="mt-3">
          <DateField
            size="md"
            label={tAvail("opening_date_label")}
            helperText={t("producers.form.fields.opening_date_hint")}
            value={form.opening_date}
            onChange={(v) => update("opening_date", v)}
          />
        </div>
      </Section>

      <Section title={t("producers.form.sections.admin_notes")}>
        <Textarea
          value={form.admin_notes}
          aria-label={t("producers.form.sections.admin_notes")}
          onChange={(e) => update("admin_notes", e.target.value)}
          {...serverTextLimit(FORM_SHARED.field_max.ProducerUpdate.admin_notes)}
          className="h-20 resize-none"
        />
      </Section>

      {!producerId && (
        <Section title={t("producers.claim.title")} testId="as-draft-section">
          <Checkbox
            className="flex items-start gap-2"
            boxClassName="mt-1"
            data-testid="as-draft-checkbox"
            checked={asDraft}
            onChange={(e) => setAsDraft(e.target.checked)}
          >
            <span>
              <span className="block text-sm font-medium">{t("producers.form.fields.as_draft")}</span>
              <span className="block text-xs text-muted mt-1">{t("producers.form.fields.as_draft_hint")}</span>
            </span>
          </Checkbox>
        </Section>
      )}

      {!producerId && dup && dup.key === dupKey && (
        <AdminDuplicateMatches
          matches={dup.matches}
          total={dup.total}
          busy={isBusy("producer-save")}
          onCreateAnyway={() => {
            allowDuplicateRef.current = true;
            // Through the form, so native validation still runs.
            formRef.current?.requestSubmit();
          }}
        />
      )}
      {blockedByUnsaved && unsavedSections.length > 0 && (
        <InlineMessage data-testid="unsaved-sections-error">
          {t("producers.form.errors.unsaved_sections", { sections: unsavedSections.join(", ") })}
        </InlineMessage>
      )}
      {hoursBlocked && !hoursValid && (
        <InlineMessage data-testid="hours-invalid-error">{t("producers.form.errors.hours_invalid")}</InlineMessage>
      )}
      {saveError && (
        <InlineMessage data-testid="producer-save-error">{saveError}</InlineMessage>
      )}
      {(noReach || standsProblem) && (
        <InlineMessage tone="info" data-testid="producer-save-locked">
          {noReach ? t("producers.form.fields.type_validation_by_save") : standsProblem?.messageKeys.map((key) => tRoot(key)).join(" ")}
        </InlineMessage>
      )}
      <ActionRow>
        <Button
          type="submit"
          disabled={
            isBusy("producer-save") ||
            // MEH-3915: a save mid-upload wrote the gallery without the photos
            // still on their way and left the page.
            gallery.busy ||
            noReach ||
            // MEH-4423: a stand-only business needs at least one complete stand.
            standsProblem !== null
          }
          variant="primary" size="lg"
        >
          {isBusy("producer-save") ? t("common.saving") : producerId ? t("producers.form.submit_update") : t("producers.form.submit_create")}
        </Button>
        <Button
          type="button"
          onClick={() => router.push("/admin/producers")}
          variant="outlined" size="lg"
        >
          {t("common.cancel")}
        </Button>
      </ActionRow>
    </form>
    {/* MEH-3333: the locations editor lives OUTSIDE the form above. It has its
        own <form> per location, and nested inside this one its submit bubbled
        up and saved the whole business (and left the page) on every location
        save. It saves by itself, so it needs nothing from the form's button. */}
    {producerId && (
      <div className="mt-6 max-w-4xl" data-testid="admin-locations-editor">
        <Section title={tPlaces("section_heading")}>
          <LocationsEditor basePath={`/admin/producers/${producerId}/locations`} reportDirty={reportDirty} />
        </Section>
      </div>
    )}
    </>
  );
}
