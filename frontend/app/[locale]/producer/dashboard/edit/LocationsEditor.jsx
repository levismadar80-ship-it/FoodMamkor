// @ts-check
/**
 * Module:   LocationsEditor
 * Purpose:  Owner CRUD for producer_locations (branch / pickup / market_stand)
 *           in the dashboard — the write UI for the map's per-location pins.
 *           Mirrors ProductsSection's list/add/edit/delete shape.
 * Touches:  GET/POST/PUT/DELETE /producers/me/locations (owner-scoped, IDOR
 *           403 + single-primary + same-city-label enforced server-side).
 * Does NOT: reverse-geocode a dragged pin back into an address, or import
 *           locations. Since MEH-1936 it geocodes via AddressSearch, the same
 *           canonical component the register flow uses. Map rendering of these
 *           rows on the public surfaces lives in MapComponent (chunk 3).
 * Related:  frontend/lib/schemas.js:LocationInputSchema (Rule-19 safeParse);
 *           backend/app/routers/producer_me.py (CRUD + invariants);
 *           frontend/app/[locale]/register/producer/RegisterProducerClient.jsx
 *           :987-1116 (the flow this editor was aligned to).
 * History:  MEH-1421 (creation, MEH-1388 chunk 4a); MEH-1563 (field-guidance
 *           layer per the MEH-1539 standard — card intro, per-field hints,
 *           example placeholders, lat/lng behind a collapsed disclosure);
 *           MEH-1936 (CitySearch + AddressSearch + MiniMap confirmation —
 *           closes the geocoding gap MEH-1421 deferred);
 *           MEH-2144 (progressive disclosure on the new-location form — kind +
 *           place + confirmation map up front, the four detail fields behind
 *           "פרטים נוספים", GBP pattern);
 *           MEH-3512 (pickup days + own order cutoff for a pickup point or a
 *           market stand — PickupScheduleField, shown before the disclosure);
 *           MEH-3790 (`hoursElsewhere`: on the owner's page the hours field
 *           moves to the one «שעות» card, HoursCard.jsx);
 *           MEH-2944 (the pin on the form's map can be dragged; an address
 *           that was not found opens the map on the town, GET /cities/center).
 */
"use client";

import { forwardRef, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useCityLabel } from "@/lib/place-names-context";
// MEH-2805: opening hours are picked from day rows, not typed.
import LocationHoursField from "./LocationHoursField";
// MEH-3512: pickup days + own order cutoff, as fields.
import PickupScheduleField from "./PickupScheduleField";
import PlaceFeaturesField from "./PlaceFeaturesField"; // MEH-4478
import {
  CaretDown,
  CheckCircle,
  MapPin,
  Pencil,
  Plus,
  Star,
  Trash,
  WarningCircle,
  X,
} from "@phosphor-icons/react";

import api from "@/lib/api";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { detailToMessage, sameCityLabelParams, tooLongText } from "@/lib/errors";
import SHARED from "@/lib/server-constants.json";

// MEH-1943: codes this editor maps to settings.locations.errors.<code>.
// MEH-4423: last_market_stand (409 on deleting the only stand of a stand-only business).
import { useAskFirst } from "@/lib/use-ask-first";
// MEH-4467: location_has_reserved_bags (409 while a customer holds a bag to collect there).
const LOCATION_ERROR_CODES = new Set([
  "one_primary_required",
  "primary_must_be_branch",
  "last_market_stand",
  "location_has_reserved_bags",
]);
import { showToast } from "@/lib/toast";
import { CoordSchema, LocationInputSchema, LOCATION_INPUT_ERROR_KEYS } from "@/lib/schemas";
import EmptyState from "@/components/ui/EmptyState";
import Heading from "@/components/ui/Heading";
import CitySearch from "@/components/CitySearch";
import AddressSearch from "@/components/AddressSearch";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import { SkeletonBlock } from "@/components/Skeleton";
import Input from "@/components/ui/Input";
import Checkbox from "@/components/ui/Checkbox";
import IconButton from "@/components/ui/IconButton";
import Select from "@/components/ui/Select";
import { addressLine } from "@/lib/address-line"; // MEH-3959
import { pointNameParts } from "@/lib/pickup-point-name";

// Leaflet touches `window` at import time, so the confirmation map is loaded
// client-side only. REUSES: RegisterProducerClient.jsx:24 — same dynamic import
// for the same component in the same confirmation role.
// MEH-4452: MiniMapLazy reserves the map's box in the server HTML, so the
// map's late arrival moves nothing below it.
import MiniMap from "@/components/MiniMapLazy";
import Pressable from "@/components/ui/Pressable";
import { useSeen } from "@/lib/use-seen";
import { usePinTown } from "@/lib/use-pin-town";
import { sameTown } from "@/lib/city-key";

// Street-level framing for an "is this the right spot?" check, matching the
// register confirmation. MiniMap's own default (neighbourhood) is for reading a
// business page, not for verifying a pin. MEH-1808 added the prop.
const ADDRESS_CONFIRM_ZOOM = 16;
// MEH-2944: the whole town in view, when the pin starts at its centre.
const TOWN_ZOOM = 14;

// AddressSearch's own minimum query length (AddressSearch.jsx:79). Below it no
// lookup has been issued, so nothing has failed yet.
const ADDRESS_QUERY_FLOOR = 3;

const KINDS = ["branch", "pickup", "market_stand"];

/**
 * MEH-2944: the town's centre, or null while it loads, when the town is
 * unknown, and when the read fails (the form then works as it did without a
 * map). The answer carries its town: useKeyedRead keeps the last one while a
 * new town loads, and a pin in the previous town would be wrong.
 * @param {string | null} town
 */
function useTownCenter(town) {
  const { data } = useKeyedRead(town, async () => {
    const res = await api.get("/cities/center", { params: { name: town } });
    const parsed = CoordSchema.safeParse(res.data?.center);
    return { town, center: parsed.success ? parsed.data : null };
  });
  return data && data.town === town ? data.center : null;
}

// MEH-2144: mirrors SAME_CITY_NEEDS_LABEL_CODE (producer_me.py). A literal
// rather than an import because there is no shared constants module across the
// stack; `lib/errors.js:sameCityLabelParams` is what actually matches the wire
// value, and this name is only used to label the state locally.
const SAME_CITY_CODE = "location_same_city_needs_label";
// MEH-3593: same bound as PICKUP_NOTE_MAX in backend/app/schemas/catalog.py.
const PICKUP_NOTE_MAX = SHARED.pickup_note_max;
// MEH-2944: longer than a tap or a click is held down.
const PRESS_MS = 300;

const EMPTY_FORM = {
  kind: "branch",
  label: "",
  city: "",
  address: "",
  // MEH-1936 — UI-ONLY. The town the geocoder resolved for the picked point,
  // used to caption the confirmation. Deliberately absent from buildPayload:
  // LocationInputSchema is unchanged and the backend contract carries no such
  // field. REUSES: RegisterProducerClient.jsx `address_city`, same role.
  address_city: "",
  lat: "",
  lng: "",
  opening_hours: "",
  phone: "",
  // MEH-3593: «הוראות איסוף» for this point.
  pickup_note: "",
  // MEH-4478: what a visitor finds here.
  place_features: [],
  location_precision: "exact",
  is_primary: false,
  // MEH-3512
  pickup_days: [],
  order_cutoff_day: "",
  order_cutoff_time: "",
};

// Form strings → the typed payload LocationInputSchema validates. Empty text →
// null (optional server fields); lat/lng "" → null, else Number (a NaN trips the
// schema's numeric bound → Hebrew toast).
function buildPayload(form) {
  const num = (v) => (String(v).trim() === "" ? null : Number(v));
  const str = (v) => (v && v.trim() !== "" ? v.trim() : null);
  return {
    kind: form.kind,
    label: str(form.label),
    city: str(form.city),
    address: str(form.address),
    lat: num(form.lat),
    lng: num(form.lng),
    opening_hours: str(form.opening_hours),
    phone: str(form.phone),
    // MEH-3593: null clears it (the server stores "" as NULL too).
    pickup_note: str(form.pickup_note),
    // MEH-4478: [] clears. A home point (approximate) shows no picker, and
    // sends [] so a point switched to «משוער» drops what it had.
    place_features: form.location_precision === "exact" ? form.place_features || [] : [],
    location_precision: form.location_precision,
    is_primary: !!form.is_primary,
    // MEH-3512: a branch has no pickup schedule — sent empty so switching a
    // point to «סניף» clears what it had. Day and time travel together.
    ...(form.kind === "branch"
      ? { pickup_days: [], order_cutoff_day: null, order_cutoff_time: null }
      : {
          pickup_days: form.pickup_days || [],
          order_cutoff_day: str(form.order_cutoff_day),
          order_cutoff_time: str(form.order_cutoff_time),
        }),
  };
}

/**
 * MEH-4198: does this pickup point take its days from the order hours? Yes
 * when it has pickup windows of its own, or when the business has a shared
 * pickup week (which covers every point without its own). `id` null = a new
 * point. Mirrors order_places.point_days on the server.
 * @param {any[] | null} week @param {any} id
 */
function hasOrderDays(week, id) {
  const pickup = (week || []).filter((w) => w.fulfilment === "pickup");
  return pickup.some((w) => (w.location_id ?? null) === null || w.location_id === id);
}

function toEditForm(loc) {
  return {
    kind: loc.kind || "branch",
    label: loc.label || "",
    city: loc.city || "",
    address: loc.address || "",
    // Not persisted, so an edit starts without it and the confirmation caption
    // falls back to the saved `city` — which is the right caption for a row
    // whose coordinates were entered by hand and never geocoded at all.
    address_city: "",
    lat: loc.lat != null ? String(loc.lat) : "",
    lng: loc.lng != null ? String(loc.lng) : "",
    opening_hours: loc.opening_hours || "",
    phone: loc.phone || "",
    pickup_note: loc.pickup_note || "",
    place_features: loc.place_features || [], // MEH-4478
    location_precision: loc.location_precision || "exact",
    is_primary: !!loc.is_primary,
    pickup_days: loc.pickup_days || [],
    order_cutoff_day: loc.order_cutoff_day || "",
    order_cutoff_time: loc.order_cutoff_time || "",
  };
}

/** The place's name in the delete question: its label or kind, and its city when the label does not say it. @param {any} loc @param {string} kindLabel @param {(city: string) => string} cityLabel */
function locationLabel(loc, kindLabel, cityLabel) {
  const { name, city } = pointNameParts({ label: loc.label || kindLabel, city: loc.city });
  return city ? `${name} · ${cityLabel(city)}` : name;
}

// MEH-3333: the admin edit page mounts this editor against
// /admin/producers/{id}/locations; the owner dashboard keeps the default.
const OWNER_BASE = "/producers/me/locations";
/** @type {(key: string, dirty: boolean) => void} */
const noopReport = () => {};

/** @param {{ basePath?: string, onLocationsChange?: any, hoursElsewhere?: boolean, daysFromOrders?: boolean, refreshKey?: number, reportDirty?: (key: string, dirty: boolean) => void }} props */
// MEH-3915: `reportDirty("locations", bool)` while the open add / edit form
// holds typed values not yet saved — the admin edit page holds its
// «שמרו שינויים» (which leaves the page) until they are saved or cancelled.
// MEH-3790: `hoursElsewhere` — the owner's edit page shows opening hours in
// its one «שעות» card (HoursCard.jsx), so the location form drops its hours
// field AND stops sending `opening_hours`. The PUT is a partial update
// (`exclude_unset`), so a form opened before an hours save cannot write the
// old value back. `refreshKey` lets that card make this list re-read after it
// saves. The admin page passes neither and keeps the field.
export default function LocationsEditor({
  basePath = OWNER_BASE,
  onLocationsChange,
  hoursElsewhere = false,
  // MEH-4198: a business that takes site orders sets a pickup point's days
  // in its order hours; a point with hours there shows a link to them instead
  // of its own picker (a point with none keeps the picker, and its days).
  daysFromOrders = false,
  refreshKey = 0,
  reportDirty = noopReport,
} = {}) {
  const t = useTranslations("settings.locations");
  const cityLabel = useCityLabel();
  const tPlace = useTranslations("auth.register.producer");
  const tSaved = useTranslations("dashboard.producer.location");
  const tKind = useTranslations("settings.locations.kind");
  const tAsk = useTranslations("ask_first");
  const { ask, question } = useAskFirst();
  const [reloadKey, setReloadKey] = useState(0);
  // One read per (path, reload, parent refresh); a retry starts without the
  // old error, and the list on screen stays while a re-read after a save runs.
  const list = useKeyedRead(`${basePath}|${reloadKey}|${refreshKey}`, () =>
    api.get(basePath).then((r) => r.data),
  );
  const locations = list.data;
  const loadError = Boolean(list.error);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const seen = useSeen(null); // MEH-3625: the place as it was when its edit form opened
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  // MEH-1940: save errors render INSIDE the form, not as a bottom toast. The
  // toast sat in the same bottom strip as the cookie banner, the chat widget
  // and the BottomNav — dimmed at 1440, clipped at 375 — and it auto-dismissed
  // while the owner was still looking at the field that caused it. Crowding was
  // the symptom; the position was the disease. Deliberately NOT fixed by
  // raising a z-index: those three are global surfaces, so the message leaves
  // the strip rather than competing for it.
  // Scope: FORM submissions only. Row actions (delete, set-primary) keep the
  // toast — there is no open form to put their message in.
  const [saveError, setSaveError] = useState(null);
  // MEH-4198: the pickup windows, read once, to tell which points take their
  // days from the order hours (the server rule: order_places.point_days).
  const [orderWeek, setOrderWeek] = useState(/** @type {any[] | null} */ (null));
  useEffect(() => {
    if (!daysFromOrders) return;
    let live = true;
    api.get("/producers/me/order-windows").then(
      (r) => live && setOrderWeek(r.data?.windows || []),
      () => live && setOrderWeek(null),
    );
    return () => {
      live = false;
    };
  }, [daysFromOrders, refreshKey]);
  /** @param {any} id */
  const daysFromOrdersFor = (id) => daysFromOrders && hasOrderDays(orderWeek, id);
  // MEH-2144: the same message, plus WHICH error it was. The rendered string is
  // localized prose and matching on it would be a locale-dependent guess; the
  // backend's `code` is the stable, locale-independent discriminator (the whole
  // reason MEH-1940 introduced it), and the form uses it to decide whether to
  // reveal the תווית field.
  const [saveErrorCode, setSaveErrorCode] = useState(null);
  // Cheap to call on every keystroke: returns the identical value when already
  // null, so React bails out of the re-render.
  const clearSaveError = useCallback(() => {
    setSaveError((prev) => (prev ? null : prev));
    setSaveErrorCode((prev) => (prev ? null : prev));
  }, []);

  // MEH-1940: render the same-town error from he.json, keyed on the backend's
  // `code`. The old message invented label examples ("הדוכן בשוק") — which are
  // KIND names, in a form that already has a kind selector, duplicating the
  // label field's own placeholder two centimetres away. This names the location
  // she ALREADY has instead, from `params`, and states the 3-letter floor
  // (schemas.py:963 _optional_label_letters) UP FRONT rather than letting it
  // arrive as a second, unannounced error.
  const sameCityMessage = useCallback(
    (params) => {
      const city = cityLabel(params?.city);
      const count = params?.existing_count ?? 1;
      const kind = params?.existing_kind;
      let head;
      if (!city) {
        head = t("errors.same_city.generic");
      } else if (count > 1) {
        head = t("errors.same_city.many", { count, city });
      } else if (params?.existing_label) {
        head = t("errors.same_city.labelled", { label: params.existing_label, city });
      } else if (KINDS.includes(kind)) {
        head = t("errors.same_city.unlabelled", { kind: tKind(kind), city });
      } else {
        // An unrecognised kind must not throw inside a catch branch and lose the
        // error entirely — degrade to the town-only sentence.
        head = t("errors.same_city.generic");
      }
      return `${head} ${t("errors.same_city.action")}`;
    },
    [t, tKind, cityLabel],
  );

  // MEH-1943 chunk 1: the backend's location 422s carry a stable `code`; the
  // copy lives in settings.locations.errors.<code> (same sentence, he + en).
  // Unknown codes return null so detailToMessage falls back to `message`.
  const resolveLocationCode = useCallback(
    (code) => (LOCATION_ERROR_CODES.has(code) ? t(`errors.${code}`) : null),
    [t],
  );

  const saveErrorFrom = useCallback(
    (err) => {
      const detail = err?.response?.data?.detail;
      const params = sameCityLabelParams(detail);
      if (params) return sameCityMessage(params);
      // Pre-`code` backend, or any other failure: the bare `message` string.
      return detailToMessage(detail, resolveLocationCode) || t("errors.save_failed");
    },
    [sameCityMessage, resolveLocationCode, t],
  );

  // MEH-2144: true exactly when the server said `location_same_city_needs_label`
  // — read off the same helper the message uses, so the two can never disagree
  // about which error this was.
  const isSameCityError = useCallback(
    (err) => Boolean(sameCityLabelParams(err?.response?.data?.detail)),
    [],
  );

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  // MEH-2937: the accordion summary on the edit page («מיקום אחד») read the
  // profile fetched once on mount, so it stayed on 1 after a second location
  // was added here. The list this editor holds is the live one — report it
  // (the page derives the count and, MEH-2930, the store hours from it).
  useEffect(() => {
    if (Array.isArray(locations) && onLocationsChange) onLocationsChange(locations);
  }, [locations, onLocationsChange]);

  // Rule 19: safeParse before every write. Returns `{data}` or `{error}` so the
  // caller decides where the message goes — MEH-1940 moved that destination
  // from a toast to the in-form slot, and returning the string keeps this
  // helper from knowing about either.
  const validate = useCallback((form) => {
    const payload = buildPayload(form);
    if (hoursElsewhere) delete payload.opening_hours;
    const parsed = LocationInputSchema.safeParse(payload);
    if (!parsed.success) {
      const [issue] = parsed.error.issues;
      // Zod's own words are in English.
      const tooLong = issue.code === "too_big" && issue.origin === "string" ? tooLongText(issue.maximum) : null;
      const message = tooLong ?? issue.message;
      return {
        error: LOCATION_INPUT_ERROR_KEYS.includes(message) ? t(`form.errors.${message}`) : message,
      };
    }
    // Nothing that says where it is: «סניף» alone went up on the business page.
    if (!["label", "city", "address", "lat"].some((key) => payload[key])) return { error: tPlace("validation.city_required") };
    return { data: parsed.data };
  }, [hoursElsewhere, t, tPlace]);

  const handleCreate = useCallback(
    async (form) => {
      const { data: body, error } = validate(form);
      if (error) {
        // A client-side validation failure is never the same-city error (that
        // one only exists server-side), so the code is cleared rather than left
        // pointing at a previous attempt.
        setSaveErrorCode(null);
        return setSaveError(error);
      }
      setSaving(true);
      try {
        await api.post(basePath, body);
        setSaveError(null);
        setAdding(false);
        showToast.success(tSaved("saved"));
        reload();
      } catch (err) {
        setSaveError(saveErrorFrom(err));
        setSaveErrorCode(isSameCityError(err) ? SAME_CITY_CODE : null);
      } finally {
        setSaving(false);
      }
    },
    [validate, reload, saveErrorFrom, isSameCityError, basePath, tSaved],
  );

  const handleUpdate = useCallback(
    async (id, form) => {
      const { data: body, error } = validate(form);
      if (error) {
        // A client-side validation failure is never the same-city error (that
        // one only exists server-side), so the code is cleared rather than left
        // pointing at a previous attempt.
        setSaveErrorCode(null);
        return setSaveError(error);
      }
      setSaving(true);
      try {
        await api.put(`${basePath}/${id}`, seen.add(body));
        setSaveError(null);
        setEditingId(null);
        showToast.success(tSaved("saved"));
        reload();
      } catch (err) {
        setSaveError(saveErrorFrom(err));
        setSaveErrorCode(isSameCityError(err) ? SAME_CITY_CODE : null);
      } finally {
        setSaving(false);
      }
    },
    [validate, reload, saveErrorFrom, isSameCityError, basePath, seen, tSaved],
  );

  const handleSetPrimary = useCallback(
    async (id) => {
      try {
        await api.put(`${basePath}/${id}`, { is_primary: true });
        reload();
      } catch (err) {
        showToast.error(
          detailToMessage(err?.response?.data?.detail, resolveLocationCode) || t("errors.save_failed"),
        );
      }
    },
    [reload, resolveLocationCode, t, basePath],
  );

  const handleDelete = useCallback(
    async (id) => {
      setDeletingId(id);
      try {
        await api.delete(`${basePath}/${id}`);
        reload();
      } catch (err) {
        showToast.error(
          detailToMessage(err?.response?.data?.detail, resolveLocationCode) || t("errors.delete_failed"),
        );
      } finally {
        setDeletingId(null);
      }
    },
    [reload, resolveLocationCode, t, basePath],
  );

  if (loadError) {
    return (
      <div className="text-sm text-fg-muted">
        {t("load_failed")}{" "}
        <Pressable type="button" onClick={reload} className="text-primary underline">
          {t("load_retry_cta")}
        </Pressable>
      </div>
    );
  }

  if (locations === null) {
    return <SkeletonBlock as="div" watch className="h-16 rounded-lg" />;
  }

  return (
    <div className="space-y-3" data-testid="locations-editor">
      {question}
      {/* MEH-1563: card-level intro — what a location point is + where it renders.
          Under the MEH-1539 standard a card-level "where" line covers every field
          below it, so it stays visible in all three list states (0 / 1 / many). */}
      <p className="text-xs text-fg-muted" data-testid="locations-intro">
        {t("intro")}
      </p>

      {locations.length === 0 && !adding ? (
        // Enlarged text needs room for its words: the empty state drops its own
        // side padding in a narrow card (compact), and nothing is pulled past
        // the card (a -mx-6 ran 4px off a 375 screen at 200% text, spec 94, 27/12).
        <div className="[container-type:inline-size]">
          <EmptyState
            compact
            icon={MapPin}
            title={t("empty_title")}
            ctaLabel={t("empty_cta")}
            ctaOnClick={() => {
              clearSaveError();
              setAdding(true);
            }}
          />
        </div>
      ) : null}

      <ul className="space-y-2">
        {locations.map((loc) =>
          editingId === loc.id ? (
            <li key={loc.id}>
              <LocationForm
                heading={t("edit_heading")}
                // MEH-2144: siblings EXCLUDING this row — the same-city check
                // must not flag a location against itself, which is the
                // `exclude_id` the server applies (producer_me.py
                // `_reject_same_city_without_label`). Mirroring it here keeps
                // the client hint and the server rule agreeing.
                siblings={locations.filter((l) => l.id !== loc.id)}
                initial={toEditForm(loc)}
                showHours={!hoursElsewhere}
                daysFromOrders={daysFromOrdersFor(loc.id)}
                saving={saving}
                error={saveError}
                errorCode={saveErrorCode}
                onDirty={clearSaveError}
                reportDirty={reportDirty}
                onSubmit={(form) => handleUpdate(loc.id, form)}
                onCancel={() => {
                  clearSaveError();
                  setEditingId(null);
                }}
              />
            </li>
          ) : (
            <li key={loc.id}>
              <LocationRow
                loc={loc}
                kindLabel={tKind(loc.kind)}
                deleting={deletingId === loc.id}
                onEdit={() => {
                  clearSaveError();
                  setAdding(false);
                  seen.open(loc);
                  setEditingId(loc.id);
                }}
                onDelete={() => ask({
                  title: tAsk("location.title", { name: locationLabel(loc, tKind(loc.kind), cityLabel) }),
                  body: tAsk("location.body"),
                  confirm: tAsk("location.confirm"),
                  run: () => handleDelete(loc.id),
                })}
                onSetPrimary={() => handleSetPrimary(loc.id)}
              />
            </li>
          ),
        )}
      </ul>

      {adding ? (
        <LocationForm
          heading={t("add_heading")}
          siblings={locations}
          initial={EMPTY_FORM}
          showHours={!hoursElsewhere}
          daysFromOrders={daysFromOrdersFor(null)}
          saving={saving}
          error={saveError}
          errorCode={saveErrorCode}
          onDirty={clearSaveError}
          reportDirty={reportDirty}
          onSubmit={handleCreate}
          onCancel={() => {
            clearSaveError();
            setAdding(false);
          }}
        />
      ) : locations.length > 0 ? (
        <Pressable
          type="button"
          onClick={() => {
            clearSaveError();
            setEditingId(null);
            setAdding(true);
          }}
          className="inline-flex items-center gap-1.5 min-h-touch md:min-h-8 rounded-full border border-primary/40 px-3 py-1.5 text-sm font-medium text-primary hover:bg-primary/5"
          data-testid="locations-add"
        >
          <Plus size={16} weight="bold" />
          {t("add_cta")}
        </Pressable>
      ) : null}
    </div>
  );
}

function LocationRow({ loc, kindLabel, deleting, onEdit, onDelete, onSetPrimary }) {
  const t = useTranslations("settings.locations");
  const cityLabel = useCityLabel();
  // MEH-2429: at 375 the name, "קבעו כראשי" and two 16px icons shared one
  // line, so names truncated to "איסוף — מרכז ז…" (staging, 27/10). The row
  // now wraps: the text block keeps at least 60% of the row, and the actions
  // drop to their own line when they do not fit. Icon buttons are 44px
  // targets.
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-surface p-3"
      data-testid="location-row"
    >
      <div className="flex min-w-[60%] flex-1 items-center gap-3">
        <MapPin size={18} weight="fill" className="shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="break-words font-medium text-text">
              {loc.label || kindLabel}
            </span>
            {loc.is_primary ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-compact text-primary-dark">
                <Star size={12} weight="fill" />
                {t("primary_badge")}
              </span>
            ) : null}
          </div>
          <div className="break-words text-xs text-fg-muted">
            {kindLabel}
            {loc.city ? ` · ${cityLabel(loc.city)}` : ""}
          </div>
        </div>
      </div>
      <div className="ms-auto flex shrink-0 items-center" data-testid="location-row-actions">
        {!loc.is_primary ? (
          <Pressable
            type="button"
            onClick={onSetPrimary}
            className="min-h-touch px-2 text-xs font-medium text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
          >
            {t("set_primary_cta")}
          </Pressable>
        ) : null}
        <IconButton
          onClick={onEdit}
          label={t("edit_aria")}
          className="inline-flex min-h-touch min-w-touch items-center justify-center text-fg-muted hover:text-primary"
        >
          <Pencil size={18} />
        </IconButton>
        <IconButton
          onClick={onDelete}
          busy={deleting}
          label={t("delete_aria")}
          className="inline-flex min-h-touch min-w-touch items-center justify-center text-fg-muted hover:text-error disabled:opacity-50"
        >
          <Trash size={18} />
        </IconButton>
      </div>
    </div>
  );
}

function LocationForm({
  heading,
  initial,
  saving,
  error,
  errorCode,
  onDirty,
  onSubmit,
  onCancel,
  siblings = [],
  showHours = true,
  daysFromOrders = false,
  reportDirty = noopReport,
}) {
  const t = useTranslations("settings.locations");
  const tForm = useTranslations("settings.locations.form");
  const tKind = useTranslations("settings.locations.kind");
  const [form, setForm] = useState(initial);
  // MEH-3915: unsaved = differs from what the form opened with. A save closes
  // the form, so the unmount clears it, as does «ביטול».
  const unsaved = JSON.stringify(form) !== JSON.stringify(initial);
  useEffect(() => {
    reportDirty("locations", unsaved);
    return () => reportDirty("locations", false);
  }, [unsaved, reportDirty]);
  // MEH-1563: collapsed for a NEW location (the point of the disclosure — the
  // form must not open on two unexplained numbers), but expanded when the row
  // already carries coordinates, so editing never hides a value the owner
  // previously set. Seeded once via useState so a re-render can't reopen a
  // disclosure the owner just closed. Null-checked rather than String()-cast:
  // String(null) is "null", which is !== "" and would open the disclosure on a
  // NEW location if a caller ever passed null for an unset coordinate. Both of
  // today's callers (EMPTY_FORM, toEditForm) hand over "", so this is a guard
  // on the invariant, not a live bug.
  const [coordsOpen] = useState(
    () =>
      initial.lat != null &&
      initial.lat !== "" &&
      initial.lng != null &&
      initial.lng !== "",
  );
  const set = (field) => (e) =>
    setForm((f) => ({ ...f, [field]: e.target.value }));
  // MEH-2805: false while any day row has a close-before-open or overlapping
  // range — the row shows its own error and the form will not save.
  const [hoursValid, setHoursValid] = useState(true);

  // MEH-1940: the message must not vanish on a timer — it stays until she acts
  // on it. `form` covers every input here (all of them write through
  // `setForm`), so this fires the moment she starts correcting and not before.
  // Firing on mount too is intentional: a freshly opened form never inherits a
  // previous attempt's error.
  const errorRef = useRef(null);
  useEffect(() => {
    onDirty?.();
  }, [form, onDirty]);

  // The form is taller than a 375px viewport, so an error rendered mid-form can
  // land off-screen when she submits from the bottom — the same out-of-sight
  // failure the toast had, reintroduced in a new place. Bring it into view.
  // `block: "center"` and no smooth scrolling, so it is not an animation
  // anyone needs to opt out of.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "center" });
  }, [error]);

  // MEH-1936: ids for the two composed comboboxes. `useId` rather than a
  // literal, because a label's htmlFor must resolve to exactly one input and this
  // form is remounted per row — a hardcoded id would collide the moment a
  // second LocationForm is ever rendered at the same time.
  const fieldId = useId();
  const cityId = `${fieldId}-city`;
  const addressId = `${fieldId}-address`;

  // MEH-1936 — precision is auto-derived from HOW the location was entered, but
  // only until the owner touches the select herself. Without this flag the
  // derivation would silently overwrite a deliberate manual choice on the next
  // keystroke, which is the same class of bug as a form that "helpfully" resets
  // a field the user just set. Seeded false on both create and edit: the
  // derivation fires on owner ACTIONS (pick an address, type a city), never on
  // mount, so an existing row's saved precision is never rewritten by opening
  // the editor.
  const [precisionTouched, setPrecisionTouched] = useState(false);
  const derivePrecision = (f, next) => (precisionTouched ? f.location_precision : next);
  // A new point, picked from the list or dragged. A row saved as «משוער» may be
  // a home: its new point must not publish the exact place. She changes «דיוק»
  // herself.
  const pointPrecision = (f) =>
    initial.location_precision === "approximate" ? f.location_precision : derivePrecision(f, "exact");

  // MEH-2144 — progressive disclosure (Google Business Profile pattern: ask
  // WHERE first, details after). Eight fields at once is the heaviest moment in
  // the dashboard and it lands on a brand-new owner adding her first location.
  //
  // Seeded OPEN when the row already carries any of the four values, for the
  // same reason MEH-1563 seeds the coordinates disclosure open: editing must
  // never hide something the owner previously set. Seeded via useState so a
  // re-render cannot reopen a section she just closed.
  const [detailsOpen, setDetailsOpen] = useState(
    () =>
      Boolean(
        (initial.label || "").trim() ||
          (initial.phone || "").trim() ||
          (initial.pickup_note || "").trim() ||
          // MEH-3790: hours are not in this form on the owner page.
          (showHours && (initial.opening_hours || "").trim()),
      ) || (initial.location_precision || "exact") !== "exact"
        // MEH-4544: a pickup point is known by its name; keep it in view.
        || initial.kind === "pickup",
  );
  const labelRef = useRef(null);
  // Reveal-and-focus is a one-shot per clash, not a latch: without this the
  // effect would re-focus תווית on every keystroke while the error is still on
  // screen, stealing the caret from whatever she is actually typing.
  const revealedForError = useRef(false);

  // The client-side half of the same-city rule. The server owns the invariant
  // (`_reject_same_city_without_label`); this only decides whether to REVEAL a
  // field, so a mismatch costs an open section, never a wrong save. Compared
  // the same way the server compares — trimmed and case-insensitive — so the
  // hint and the 422 agree about what "the same town" means.
  const typedCity = (form.city || "").trim().toLowerCase();
  const clashesWithSibling =
    typedCity.length > 0 &&
    siblings.some((l) => (l?.city || "").trim().toLowerCase() === typedCity);
  // Only a clash WITHOUT a label needs the field: once she has typed one, the
  // rule is satisfied and re-opening the section would be noise.
  const needsLabel =
    (errorCode === SAME_CITY_CODE || clashesWithSibling) &&
    !(form.label || "").trim();

  //
  // REVEAL on both triggers; MOVE FOCUS on the server one only.
  //
  // The ticket asks for reveal-and-focus on both. Focus is narrowed to the 422
  // deliberately, and the reason is a measurement rather than a preference. The
  // client trigger fires WHILE SHE IS TYPING the town — and CitySearch, a
  // combobox, keeps focus in its own input. Driving the two viewports showed
  // exactly that split: at 375 the focus call landed on תווית, at 1440 the
  // active element was still the city input a full 2s later. Same code, two
  // answers, because the race is with a component that is legitimately holding
  // the caret.
  //
  // Yanking the caret out of a field mid-word is hostile even when it wins the
  // race, so the fix is not to win it harder. After the 422 there is no such
  // conflict — she has submitted, nothing has focus — and focusing is both
  // correct and deterministic.
  //
  // Net: the field is always REVEALED when it is needed, which is the part that
  // makes the rule discoverable; focus follows only where it cannot steal.
  useEffect(() => {
    if (!needsLabel) {
      // Re-arm once the clash is resolved, so a SECOND clash later in the same
      // form still reveals.
      revealedForError.current = false;
      return;
    }
    if (revealedForError.current) return;
    revealedForError.current = true;
    setDetailsOpen(true);
    if (errorCode !== SAME_CITY_CODE) return;
    // The section has to be open before the input exists to receive focus. rAF
    // rather than a timeout: one frame is exactly the wait, and it is not a
    // duration anyone has to tune.
    requestAnimationFrame(() => labelRef.current?.focus());
  }, [needsLabel, errorCode]);

  // A pin was dropped because the town changed, and no place was given since.
  const townMoves = usePinTown(form);
  const [townMoved, setTownMoved] = useState(false);

  // MEH-1936 / MEH-1808: coordinates are only trustworthy while they belong to
  // the text currently in the address field. Typing over a picked address
  // therefore RETIRES them — carrying them along would put a confident pin on
  // the wrong place, which is strictly worse than having no pin at all.
  const handleAddressChange = (v) => {
    setTownMoved(false);
    setForm((f) => ({
      ...f,
      address: v,
      lat: "",
      lng: "",
      address_city: "",
    }));
  };

  const handleAddressSelect = (picked) => {
    setForm((f) => ({
      ...f,
      address: picked.street || picked.displayName || f.address,
      lat: picked.lat != null ? String(picked.lat) : f.lat,
      lng: picked.lng != null ? String(picked.lng) : f.lng,
      // Never clobber a city the owner already chose from CitySearch — that
      // value is canonical (MEH-213 bans free-text towns) and the server's
      // same-city-label invariant compares it case-insensitively across the
      // producer's rows. The geocoder's own string only fills a gap.
      // REUSES: components/admin/ProducerForm.jsx:289-296 (handleAddressSelect).
      city: f.city || picked.city || "",
      // The picked point's own town, for the confirmation LABEL only — it is
      // what the pin actually sits in, which is not always what `city` says.
      address_city: picked.city || "",
      location_precision: pointPrecision(f),
    }));
  };

  // MEH-2944: the last drag: where the pin was dropped, and the key of the map
  // it was dropped on (see `mapKey` below).
  const [drag, setDrag] = useState(
    /** @type {{ lat: string, lng: string, mapKey: string } | null} */ (null),
  );
  /** @param {{ lat: number, lng: number }} pos */
  const handlePinDrag = (pos) => {
    // 6 decimals is about 10 cm.
    const lat = pos.lat.toFixed(6);
    const lng = pos.lng.toFixed(6);
    setDrag({ lat, lng, mapKey });
    setForm((f) => ({
      ...f,
      lat,
      lng,
      location_precision: pointPrecision(f),
    }));
  };

  /** @param {string} v @param {{ known?: boolean }} [meta] */
  const handleCityChange = (v, meta) => {
    // Another town is another place, so the pin goes: the map moves to the new
    // town's centre (which is what the server stores, as «משוער») and asks for
    // the place. Not when she corrects the town to the one the pin sits in.
    const point = sameTown(v, form.address_city) ? null : townMoves(v, meta);
    if (point) setTownMoved(point.lat === null);
    setForm((f) => ({
      ...f,
      city: v,
      ...(point ? { lat: point.lat ?? "", lng: point.lng ?? "", address_city: "" } : {}),
      // A town with no street address is an area, not a point. Only downgrade
      // while the address field is genuinely empty, so this can never undo the
      // "exact" a successful pick just set.
      location_precision:
        f.address.trim() === "" ? derivePrecision(f, "approximate") : f.location_precision,
    }));
  };

  // Coordinates attached to the text in the field right now — the single
  // condition that separates the three states below.
  const geocoded = String(form.lat).trim() !== "" && String(form.lng).trim() !== "";
  const confirmLabel = addressLine(form.address, form.address_city || form.city); // MEH-3959
  // Typed an address but we hold no point for it. Covers both "the provider
  // returned nothing" and "she never picked from the list" — from the owner's
  // side those are one problem (no pin), and the remedy is the same.
  //
  // Gated on the query floor rather than on "any text at all": below 3
  // characters AddressSearch has not asked the provider anything
  // (AddressSearch.jsx:79), so a line reading "we couldn't find that address"
  // would be asserting a failed lookup that never ran. Found in review — the
  // first version fired on the very first keystroke.
  const addressUnresolved =
    form.address.trim().length >= ADDRESS_QUERY_FLOOR && !geocoded;

  // MEH-2944: an address that was not found gets a map to mark it on, opened on
  // the town. Only once she has left the city and address fields: opening it
  // while she types would push the form down and pull it back at every letter.
  const [typingPlace, setTypingPlace] = useState(false);
  // Leaving the field by pressing a button blurs it on the way down. A map that
  // opened right then would push the button from under the press and lose it,
  // so the map waits for the press to end.
  const leaveTimer = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined));
  useEffect(() => () => clearTimeout(leaveTimer.current), []);
  const typingPlaceProps = {
    onFocus: () => {
      clearTimeout(leaveTimer.current);
      setTypingPlace(true);
    },
    onBlur: () => {
      clearTimeout(leaveTimer.current);
      leaveTimer.current = setTimeout(() => setTypingPlace(false), PRESS_MS);
    },
  };
  const askPlace = addressUnresolved || (townMoved && !geocoded);
  const townCenter = useTownCenter(
    (askPlace && !typingPlace && form.city.trim()) || null,
  );
  const pin = geocoded ? { lat: Number(form.lat), lng: Number(form.lng) } : townCenter;
  const pinDragged =
    geocoded && drag !== null && drag.lat === form.lat && drag.lng === form.lng;
  // A new address or typed coordinates mount a fresh map centred on them. A
  // drag keeps the map it happened on, or it would jump under her finger.
  const mapKey = pinDragged ? drag.mapKey : `${pin?.lat},${pin?.lng}`;

  // MEH-1579: the city/address hint follows the precision selected RIGHT NOW —
  // an `approximate` location renders a pin in the area with no address, so a
  // flat "shown in navigation" line promised a surface the customer never sees
  // (MEH-1539 standard, principle 2). Reads `form.location_precision`, so it
  // re-renders live as the owner switches the select — no save round-trip.
  // REUSES: the per-option `precision_helper` mechanism two fields above.
  const placeHint = tForm(
    form.location_precision === "approximate"
      ? "place_hint_approximate"
      : "place_hint_exact",
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!hoursValid) return;
        onSubmit(form);
      }}
      className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3"
      data-testid="location-form"
    >
      <div className="flex items-center justify-between">
        <Heading level={4} size={5}>{heading}</Heading>
        <IconButton
          onClick={onCancel}
          label={t("cancel_cta")}
          className="text-fg-muted hover:text-text"
        >
          <X size={16} weight="bold" />
        </IconButton>
      </div>

      {/* MEH-1563: every field carries a hint and/or an example placeholder
          (MEH-1539 standard items 2–3). REUSES: edit/cards.jsx `*_where` /
          `scope_helper` lines — same `text-xs text-fg-muted` treatment.
          MEH-1595: single column below `sm`. Two columns gave each input 134px
          at 375px (108px usable) while the example placeholders measure
          125–186px, so four of five were cut mid-example — `למשל: 050-1234567`
          rendered as `של: 050-1234567`, losing the word that marks it as an
          example. The same squeeze wrapped `kind_helper` to 5 lines and
          `precision_helper` to 4. Full width fixes both at once; `sm:` and up
          is unchanged. */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Field label={tForm("kind_label")} hint={tForm("kind_helper")}>
          <Select inline size="sm"
            value={form.kind}
            onChange={(e) => {
              set("kind")(e);
              // MEH-4544: a pickup point is known to buyers by its name (the
              // order sheet, the approved order), and the name field sits in
              // the details below. Picking «נקודת איסוף» opens them.
              if (e.target.value === "pickup") setDetailsOpen(true);
            }}
            className="w-full"
            data-testid="location-kind"
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {tKind(k)}
              </option>
            ))}
          </Select>
        </Field>
        {/* MEH-1940: sits directly under the תווית field — the field the
            same-city 422 asks her to fill — instead of in the bottom strip
            shared by the cookie banner, the chat widget and the BottomNav.
            role="alert" so it is announced without moving focus off the input.
            RTL: border-s-* (logical), never border-l.
            sm:col-span-2 — this grid is 2-column above `sm` (:569), so without
            it the message lands in the cell BESIDE תווית rather than beneath
            it. Measured at 1440 before the span was added. */}
        {error ? (
          <div
            ref={errorRef}
            role="alert"
            data-testid="location-form-error"
            className="flex items-start gap-2 rounded-md border border-error bg-error/5 px-3 py-2 text-xs leading-relaxed text-error sm:col-span-2"
          >
            <WarningCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0">{error}</span>
          </div>
        ) : null}
        {/* MEH-1936: the two location fields are the canonical components the
            register flow uses, not free text. They are NOT wrapped in `Field`:
            each renders its own <label htmlFor>, and Field's implicit <label>
            would contribute its whole text to the control's accessible name on
            top of that — the same double-association Field's own comment below
            warns about. Hint lines therefore sit as plain siblings.
            REUSES: RegisterProducerClient.jsx:986-999 (CitySearch, labelVisible)
            and :1021-1031 (AddressSearch under a visible <label htmlFor>, the
            MEH-1405 pattern that avoids a duplicate sr-only association). */}
        <div className="text-xs" data-testid="location-city-field" {...typingPlaceProps}>
          <CitySearch
            id={cityId}
            labelVisible
            label={tForm("city_label")}
            placeholder={tForm("city_placeholder")}
            value={form.city}
            onChange={handleCityChange}
          />
          {/* MEH-2931: the hint is said once, under the address it describes. */}
        </div>
        <div className="text-xs" data-testid="location-address-field" {...typingPlaceProps}>
          <label
            htmlFor={addressId}
            className="mb-1 block font-medium text-fg-muted"
          >
            {tForm("address_label")}
          </label>
          <AddressSearch
            id={addressId}
            inputTestId="location-address"
            value={form.address}
            onChange={handleAddressChange}
            onSelect={handleAddressSelect}
            placeholder={tForm("address_placeholder")}
            // The line above the map (AddressState) already says it.
            hideNoResultsHint
          />
          <span className="mt-1 block text-xs text-fg-muted">{placeHint}</span>
        </div>
      </div>

      {/* MEH-1936 — three mutually exclusive states, keyed on whether the text
          in the address field has coordinates attached to it. Same state
          machine as the register step (RegisterProducerClient.jsx:1083-1130),
          because it is the same question being asked:
            no address           → nothing (the field's own hint is enough)
            address, no coords   → the fallback line, and a map on the town to
                                   mark the place on (MEH-2944; no map when the
                                   town is empty or unknown)
            coords               → confirmation line + a street-level map
          The unresolved line is deliberately NOT error-styled and does NOT gate
          save: `lat`/`lng` stay nullable in LocationInputSchema, and a moshav
          with no street number is a legitimate row, not a mistake. */}
      <AddressState
        geocoded={geocoded}
        unresolved={addressUnresolved && !townMoved}
        townMoved={townMoved && !typingPlace}
        confirmLabel={confirmLabel}
        pin={pin}
        pinDragged={pinDragged}
        mapKey={mapKey}
        onPinDrag={handlePinDrag}
        name={form.label || form.address || form.city}
      />

      {/* MEH-3512: a pickup point / market stand states its days up front —
          they are what a customer plans around, so not behind the disclosure. */}
      {form.kind !== "branch" && (
        <PickupScheduleField
          days={form.pickup_days || []}
          cutoffDay={form.order_cutoff_day || ""}
          cutoffTime={form.order_cutoff_time || ""}
          fromOrders={daysFromOrders && (form.kind === "pickup" || form.kind === "market_stand")}
          onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
        />
      )}

      {/* MEH-2144 — "פרטים נוספים": תווית · טלפון · שעות · דיוק.
          Google Business Profile asks WHERE first and details after; eight
          fields at once is the heaviest moment in the dashboard and it lands on
          a brand-new owner adding her first location.

          A <details> like the coordinates disclosure below, but CONTROLLED —
          `open` plus `onToggle` — because this one has to be openable from code
          when a same-city clash needs תווית. The coordinates one is seeded once
          and never reopened, so it stays uncontrolled.

          The four inputs stay MOUNTED whether the section is open or shut
          (that is what <details> does), so anything typed here survives a
          collapse: the state lives in `form`, not in the DOM, and buildPayload
          reads it either way. Asserted by a test rather than assumed.

          Kept SEPARATE from the coordinates disclosure below rather than merged
          into one: raw lat/lng is a different tier — an escape hatch for when
          geocoding fails — and the AC names exactly these four fields. */}
      <details
        open={detailsOpen}
        onToggle={(e) => setDetailsOpen(e.currentTarget.open)}
        className="rounded-md border border-border bg-surface px-3 py-2"
        data-testid="location-details"
      >
        {/* 44px tap target and no `display` override — same two constraints
            MEH-1595 established on the coordinates summary below. The caret is
            rendered explicitly and the native marker hidden, so the icon can be
            the Phosphor one the rest of the dashboard uses; `marker:hidden`
            covers Firefox, `[&::-webkit-details-marker]:hidden` Safari/Chrome. */}
        <summary
          className="flex min-h-touch cursor-pointer list-none items-center gap-2 py-3 text-xs font-medium text-fg-muted marker:hidden [&::-webkit-details-marker]:hidden"
          data-testid="location-details-toggle"
        >
          <CaretDown
            size={14}
            weight="bold"
            aria-hidden="true"
            className={`shrink-0 transition-transform motion-reduce:transition-none ${
              detailsOpen ? "rotate-180" : ""
            }`}
          />
          {tForm("more_summary")}
        </summary>

        <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Field label={tForm("label_label")} hint={tForm(form.kind === "branch" ? "label_hint" : "label_hint_days")}>
            <TextInput
              ref={labelRef}
              value={form.label}
              onChange={set("label")}
              placeholder={tForm("label_placeholder")}
              testid="location-label"
            />
          </Field>
          <Field label={tForm("phone_label")}>
            <TextInput
              value={form.phone}
              onChange={set("phone")}
              type="tel"
              placeholder={tForm("phone_placeholder")}
            />
          </Field>
          {/* MEH-3593: how to collect here, read by every pickup surface. */}
          <Field label={tForm("pickup_note_label")} hint={tForm("pickup_note_hint")}>
            <TextInput
              value={form.pickup_note}
              onChange={set("pickup_note")}
              placeholder={tForm("pickup_note_placeholder")}
              testid="location-pickup-note"
              maxLength={PICKUP_NOTE_MAX}
            />
          </Field>
          {/* MEH-2805: day-row picker instead of free text — the stored string
              is canonical from the first save, and an unreadable legacy value
              is shown verbatim and left untouched until the owner edits it. */}
          {showHours && (
            <LocationHoursField
              value={form.opening_hours}
              onChange={(next) => setForm((f) => ({ ...f, opening_hours: next }))}
              onValidityChange={setHoursValid}
              isPrimary={!!form.is_primary}
              kind={form.kind}
            />
          )}
          <Field label={tForm("precision_label")} hint={tForm("precision_helper")}>
            <Select inline size="sm"
              value={form.location_precision}
              // MEH-1936: the manual select stays authoritative. One deliberate
              // change here and the auto-derivation stops writing to this field
              // for the rest of the form's life. Unchanged by MEH-2144 — the
              // field moved, its behaviour did not.
              onChange={(e) => {
                setPrecisionTouched(true);
                set("location_precision")(e);
              }}
              className="w-full"
              data-testid="location-precision"
            >
              <option value="exact">{tForm("precision_exact")}</option>
              <option value="approximate">{tForm("precision_approximate")}</option>
            </Select>
          </Field>
          {/* MEH-2144: hidden when the business has NO locations yet. The
              server forces the first row primary regardless
              (producer_me.py `create_my_location`: `if existing_count == 0`),
              so the checkbox is a control whose only two states produce the
              same result — the "conditional UI" the 5-state rule exists to
              catch. Shown from the second location onward, where it decides
              something. */}
          {siblings.length > 0 ? (
            <Checkbox
              className="flex items-center gap-2 self-end text-sm text-text"
              checked={!!form.is_primary}
              onChange={(e) =>
                  setForm((f) => ({ ...f, is_primary: e.target.checked }))
                }
              data-testid="location-primary"
            >
              {tForm("primary_label")}
            </Checkbox>
          ) : null}
        </div>
      </details>

      {/* MEH-4478: what a visitor finds here, outside the «more details»
          disclosure so a restaurant sees it. Not for a home point (approximate):
          it is not a place people sit in. */}
      {form.location_precision === "exact" && (
        <PlaceFeaturesField
          value={form.place_features || []}
          onChange={(next) => setForm((f) => ({ ...f, place_features: next }))}
        />
      )}

      {/* MEH-1563: raw coordinates are an escape hatch, not a required field —
          collapsed by default so the form no longer opens on two unexplained
          numeric inputs. Presentation only: `form.lat` / `form.lng` state and
          buildPayload are untouched. REUSES: components/admin/ProducerForm.jsx:647
          (MEH-1242 PR2 manual-coords disclosure). */}
      <details
        open={coordsOpen}
        className="group/coords rounded-md border border-border bg-surface px-3 py-2"
      >
        {/* MEH-1595: 44px minimum tap target — the row was 16px tall, on the
            one control an owner has to go looking for. The caret is the
            site's, as on «פרטים נוספים» above: it shows that the row opens. */}
        <summary
          className="flex min-h-touch cursor-pointer list-none items-center gap-2 py-3 text-xs font-medium text-fg-muted marker:hidden [&::-webkit-details-marker]:hidden"
          data-testid="location-coords-toggle"
        >
          <CaretDown
            size={14}
            weight="bold"
            aria-hidden="true"
            className="shrink-0 transition-transform motion-reduce:transition-none group-open/coords:rotate-180"
          />
          {tForm("coords_summary")}
        </summary>
        <p className="mt-1 text-xs text-fg-muted">{tForm("coords_hint")}</p>
        <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(7rem,100%),1fr))] gap-2">
          <Field label={tForm("lat_label")}>
            <TextInput
              value={form.lat}
              onChange={set("lat")}
              inputMode="decimal"
              testid="location-lat"
            />
          </Field>
          <Field label={tForm("lng_label")}>
            {/* MEH-1936: `lat` has carried a testid since MEH-1421 and `lng`
                never did — an asymmetry with no reason behind it, and the
                reason no test had ever driven the manual-coordinates path
                end to end. Added so it can. */}
            <TextInput
              value={form.lng}
              onChange={set("lng")}
              inputMode="decimal"
              testid="location-lng"
            />
          </Field>
        </div>
      </details>

      <ActionRow>
        <Button
          type="submit"
          disabled={saving || !hoursValid}
          variant="primary" size="sm"
          data-testid="location-save"
        >
          {saving ? t("saving") : t("save_cta")}
        </Button>
        <Button
          type="button"
          onClick={onCancel}
          variant="outlined" size="sm"
        >
          {t("cancel_cta")}
        </Button>
      </ActionRow>
    </form>
  );
}

// MEH-1936 — the address field's three mutually exclusive states, keyed on
// whether the text in the field has coordinates attached to it:
//
//   no address           → nothing (the field's own hint already covers it)
//   address, no coords   → the fallback line, and a map on the town's centre
//   coords               → confirmation line + a street-level map
//
// MEH-2944: the pin can be dragged on both maps, and they are one element, so
// the first drag (which turns the second state into the third) does not
// replace the map under her finger. Before a drag, the pin on the town's centre
// writes nothing: saving then stores that same centre, as «משוער» (the
// server's _fill_centroid_when_unpinned). The coordinate fields below stay, for
// whoever cannot drag.
//
// Same state machine as the register step (RegisterProducerClient.jsx:1083-1130)
// because it is the same question being asked of the same person. Extracted as
// its own component rather than a nested ternary inline: it is the one branch
// in this form with three arms, and the flat `if` chain reads as the states it
// models.
//
// The unresolved line is deliberately NOT error-styled and does NOT gate save.
// `lat`/`lng` stay nullable in LocationInputSchema, and a moshav with no street
// number is a legitimate row, not a mistake — Baymard's documented
// address-validator anti-pattern, quoted in AddressSearch.jsx:29-31.
/**
 * @param {{ geocoded: boolean, unresolved: boolean, townMoved: boolean, confirmLabel: string,
 *   pin: { lat: number, lng: number } | null, pinDragged: boolean, mapKey: string,
 *   onPinDrag: (pos: { lat: number, lng: number }) => void, name: string }} props
 */
function AddressState({ geocoded, unresolved, townMoved, confirmLabel, pin, pinDragged, mapKey, onPinDrag, name }) {
  const tForm = useTranslations("settings.locations.form");

  // The lines above the map change length when the pin is dropped (the warning
  // becomes one short line), which would slide the map from under her finger:
  // 49px on a phone. The page scrolls by the same amount, so the map stays put.
  const mapBox = useRef(/** @type {HTMLDivElement | null} */ (null));
  const topAtDrop = useRef(/** @type {number | null} */ (null));
  useLayoutEffect(() => {
    if (topAtDrop.current === null || !mapBox.current) return;
    const moved = mapBox.current.getBoundingClientRect().top - topAtDrop.current;
    topAtDrop.current = null;
    if (moved !== 0) window.scrollBy({ top: moved, behavior: "instant" });
  }, [pin]);

  if (!geocoded && !unresolved && !townMoved) return null;

  // The caption is CONDITIONAL on there being something to name. A row whose
  // coordinates were typed by hand, with no address and no town yet, has
  // nothing to caption: the unguarded version rendered "המיקום זוהה: " with a
  // dangling colon. The map is the useful half and still renders.
  let problem = "address_unresolved";
  if (townMoved) problem = "address_town_moved";
  else if (pin) problem = "address_unresolved_map";
  let caption = "";
  if (pinDragged) caption = tForm("address_pin_adjusted");
  else if (confirmLabel !== "") caption = tForm("address_confirmed", { location: confirmLabel });

  return (
    <div data-testid={geocoded ? "location-address-confirm" : undefined}>
      {geocoded && caption !== "" && (
        <p className="inline-flex items-center gap-1.5 text-sm text-primary text-start" role="status">
          <CheckCircle size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          <span data-testid="location-address-confirm-label">{caption}</span>
        </p>
      )}
      {!geocoded && (
        <p
          data-testid="location-address-unresolved"
          role="status"
          // MEH-2931: a fact the owner must act on, not a footnote.
          className="text-xs text-warning-800 bg-warning-50 border border-warning-200 rounded-md px-3 py-2 text-start"
        >
          {/* No map (the town has no known centre) → the line points at the fields. */}
          {tForm(problem)}
        </p>
      )}
      {pin && (
        <>
          {!pinDragged && (
            <p className="mt-2 text-xs text-fg-muted text-start" data-testid="location-pin-hint">
              {tForm("address_pin_drag_hint")}
            </p>
          )}
          <div ref={mapBox} className="mt-2 overflow-hidden rounded-md">
            {/* No Waze/Google pills: "navigate to your own shop" means nothing
                in an edit form. Opt-in props from MEH-1808 / MEH-2182. */}
            <MiniMap
              key={mapKey}
              lat={pin.lat}
              lng={pin.lng}
              name={name}
              zoom={geocoded ? ADDRESS_CONFIRM_ZOOM : TOWN_ZOOM}
              showNavigation={false}
              draggableMarker
              compact
              onMarkerDragEnd={(pos) => {
                topAtDrop.current = mapBox.current?.getBoundingClientRect().top ?? null;
                onPinDrag(pos);
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}

// MEH-1563: `hint` renders the field's "where it appears" / explanation line
// under the input. Omitted → nothing renders (fields whose guidance is carried
// by the card intro alone). The hint sits OUTSIDE the <label> on purpose: an
// implicit label contributes its whole text to the control's accessible name,
// so an in-label hint would make a screen reader announce the select as
// "דיוק מדויק — הלקוחות יראו סיכה…". REUSES: edit/cards.jsx:801-802 — same
// label/`*_where`-sibling split.
/** @param {{ label: any, hint?: any, children: any }} props */
function Field({ label, hint, children }) {
  return (
    <div className="text-xs">
      <label className="block">
        <span className="mb-1 block font-medium text-fg-muted">{label}</span>
        {children}
      </label>
      {hint ? (
        <span className="mt-1 block text-xs text-fg-muted">{hint}</span>
      ) : null}
    </div>
  );
}

// MEH-2144: forwardRef so the same-city clash can focus תווית after revealing
// the disclosure. Written on React 18.3.1, where `ref` was not a plain prop, so
// forwardRef was required; on 19 (MEH-1522) it still works and is kept. Every
// existing call site passes no ref and is unaffected.
/**
 * @typedef {{ value?: any, onChange?: (e: any) => void, type?: string,
 *   inputMode?: any, testid?: string, placeholder?: string, maxLength?: number }} TextInputProps
 */
const TextInput = forwardRef(/** @type {(props: TextInputProps, ref: any) => any} */ (function TextInput(
  { value, onChange, type = "text", inputMode, testid, placeholder, maxLength },
  ref,
) {
  return (
    // eslint-disable-next-line design-system/no-placeholder-as-label -- every caller wraps TextInput in the local <Field>, which is a <label>
    <Input inline size="sm"
      ref={ref}
      type={type}
      inputMode={inputMode}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      maxLength={maxLength}
      data-testid={testid}
      className="w-full"
    />
  );
}));
