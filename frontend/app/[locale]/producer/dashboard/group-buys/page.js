// @ts-check
"use client";

import { useKeptDraft } from "@/lib/use-kept-draft";
import PageTitle from "@/components/ui/PageTitle";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import { serverTextLimit } from "@/lib/server-text-limit";
import { OrganicHint, PriceVatHint } from "@/components/dashboard/ListingHints";
import { distinctFrom } from "@/lib/distinct-text";
import { MARKET } from "@/lib/site-region";  // MEH-4468: the market's currency sign
import { Link } from "@/i18n/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import * as Sentry from "@/lib/sentry-capture";
import { useTranslations, useLocale } from "next-intl";
import { Plus, UsersThree } from "@phosphor-icons/react";
import { formatGroupBuyDeadline } from "@/lib/group-buy-deadline";
import api from "@/lib/api";
import { detailToMessage, isUnverifiedEmailError } from "@/lib/errors";
import { showToast } from "@/lib/toast";
// MEH-1140: canonical shekel format ("35₪") — one owner in lib/utils.
import { formatPrice } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import EmptyState from "@/components/ui/EmptyState";
import ListFirstLoad from "@/components/ui/ListFirstLoad";
import Input from "@/components/ui/Input";
import DateTimeField from "@/components/ui/DateTimeField";
import CitySearch from "@/components/CitySearch";
import InfoTooltip from "@/components/InfoTooltip";
import WhatsThis from "@/components/WhatsThis";
import UnverifiedEmailNotice from "@/components/UnverifiedEmailNotice";
// MEH-999: shared back link — one owner for target + arrow direction.
import ToolGuideLink from "@/components/join/ToolGuideLink";
import BackLink from "@/components/ui/BackLink";
import { GROUP_BUYS_GUIDE_PATH } from "@/lib/tool-guides";
// MEH-1640: shared status colours across the four tools spokes.
// MEH-2491: focus trap + return for the confirm dialog (shared with ProductsSection).
import Dialog from "@/components/ui/Dialog";
import { GroupBuyStatusResultSchema, OwnerGroupBuySchema } from "@/lib/api-responses";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import { buttonLook } from "@/components/ui/button-look";
import GroupBuyProductPicker from "@/components/GroupBuyProductPicker";
import GroupBuyOutsideCounts from "@/components/group-buy/GroupBuyOutsideCounts";
import { groupBuyJoined } from "@/lib/group-buy-progress";
import GroupBuyOwnerSettings from "@/components/group-buy/GroupBuyOwnerSettings"; // MEH-3592
import GroupBuyPickupList from "@/components/group-buy/GroupBuyPickupList"; // MEH-3735
import useLinkedCard from "@/lib/use-linked-card"; // MEH-4462
import { ENDED_ROW, OwnerSplitList } from "@/components/dashboard/EndedSection";
import { groupBuyDeadlinePassed, splitOwnerGroupBuys } from "@/lib/owner-lists";
import useRevealRow, { openFoldsAround } from "@/lib/reveal-row";
import { loginHrefBackHere } from "@/lib/safe-redirect"; // MEH-4466
import GroupBuySafetyFields from "@/components/group-buy/GroupBuySafetyFields"; // MEH-3610
import GroupBuyPickupWindowFields, { pickupWindowPayload } from "@/components/group-buy/GroupBuyPickupWindowFields"; // MEH-3597
import GroupBuyPriceTiersFields, { priceTiersPayload } from "@/components/group-buy/GroupBuyPriceTiersFields"; // slk item 2 stage C
import GroupBuyBulkPriceFields, { bulkPricePayload } from "@/components/group-buy/GroupBuyBulkPriceFields"; // MEH-4446
import InlineMessage from "@/components/ui/InlineMessage";
import { useMissingFields } from "@/lib/use-missing-fields";
import { israelWallClockToIso, parseNaiveUtc } from "@/lib/dates";
import StruckPrice from "@/components/ui/StruckPrice";
import AdminRowMenu from "@/components/admin/AdminRowMenu"; // MEH-4467: the ⋮ for cancel next to «סימון שנמסר»
import FormFillBox from "@/components/FormFillBox";
import { applyGroupBuyDraft } from "@/lib/group-buy-draft";
import Pressable from "@/components/ui/Pressable";
import StatePill from "@/components/ui/StatePill";
import SHARED from "@/lib/server-constants.json";
import OptionalMark from "@/components/ui/OptionalMark";
import RequiredNote from "@/components/ui/RequiredNote";

const STATUS_TONE = {
  open: "info",
  funded: "success",
  cancelled: "neutral",
  fulfilled: "success",
};

// MEH-2453: the server's floor for the fulfillment note (GroupBuyCreate,
// MEH-555 pattern): at least 3 letters once stripped, counted over the same
// scripts as _LETTER_REGEX (Hebrew, Latin, Arabic). "." or "כן" is not an
// answer to "how do I get this". GroupBuyNoteLetterContract.test.js pins the
// class below to _LETTER_REGEX, so the two cannot drift apart.
const NOTE_MIN_LETTERS = 3;
const NOTE_LETTER = /[\u05d0-\u05eaa-zA-Z\u0621-\u063f\u0641-\u064a\u066e-\u066f\u0671-\u06d3]/g;
const countLetters = (text) => (text.match(NOTE_LETTER) || []).length;

// MEH-2918: emailUnverified → the verify notice opens the form, before any field.
function NewGroupBuyForm({ producerCity, onCreated, emailUnverified = false }) {
  const t = useTranslations("group_buys.dashboard.form");
  // MEH-848: shared generic error copy (collapsed from group_buys.dashboard.form.errors.generic).
  const tError = useTranslations("error");
  // Closing the form unsaved keeps all she filled in; it goes once created.
  const [form, setForm, forgetForm] = useKeptDraft("group-buy", (kept) => kept ?? {
    title: "",
    description: "",
    product_name: "",
    unit: "",
    price_per_unit_regular: "",
    price_per_unit_group: "",
    min_participants: "",
    max_participants: "",
    max_units: "", // MEH-3592
    deadline: "",
    city: producerCity || "",
    pickup_note: "",
    pickup_start: "", // MEH-3597
    pickup_end: "",
    delivery_note: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  // MEH-1164 B: verified-email 403 → resend CTA notice instead of a dead-end.
  const [unverifiedHits, setUnverifiedHits] = useState(0); // MEH-2918: 403 count, re-mounts the notice
  // MEH-2453 / MEH-2621 split (UI): pickup or delivery is required — at least one of the
  // two boxes, each with real words if filled. `noteError` names the boxes the
  // error belongs to: both when both are blank, else the one that is too short.
  // The error sits under the pair, not at the end of the form.
  const [noteError, setNoteError] = useState(null);
  const pickupRef = useRef(null);
  const [windowError, setWindowError] = useState(/** @type {string | null} */ (null));
  const deliveryRef = useRef(null);
  // MEH-3610: the pickup branch and the allergens, as a rescue bag carries.
  // slk item 2 stage C: optional lower prices by the group's total units.
  // MEH-4446: `bulk`, «הנחת כמות».
  const [{ allergens, locationId, tierRows, tiersOpen, bulk }, setExtras, forgetExtras] = useKeptDraft("group-buy:extras", {
    allergens: /** @type {string[]} */ ([]),
    locationId: "",
    tierRows: /** @type {{ id: number, units: string, price: string }[]} */ ([]),
    tiersOpen: false,
    bulk: /** @type {{ units: string, price: string } | null} */ (null),
  });
  /** @param {string} field @returns {(change: any) => void} a setter of one of them, as useState's */
  const setExtra = (field) => (change) =>
    setExtras((old) => ({ ...old, [field]: typeof change === "function" ? change(old[field]) : change }));

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const tEventForm = useTranslations("events.form"); // the approved fill intro, one key
  const tWorkshopForm = useTranslations("experiences.new"); // «min above max», one key
  // MEH-3751 follow-up (04/12): a pasted post fills the fields as a draft;
  // nothing is saved until she presses create. A drafted note answers «איך
  // מקבלים», so its required-message goes, as a typed one would.
  const onDraft = (draft) => {
    setForm((f) => applyGroupBuyDraft(f, draft));
    if (draft.pickup_note || draft.delivery_note) setNoteError(null);
  };

  // MEH-992: mirror the backend rule (group_buys.py:192, group < regular)
  // client-side so a group≥regular price shows an inline helper instead of a
  // raw 400. Only flags once BOTH prices are entered.
  const priceInvalid =
    form.price_per_unit_regular !== "" &&
    form.price_per_unit_group !== "" &&
    Number(form.price_per_unit_group) >= Number(form.price_per_unit_regular);
  // The server's rule (GroupBuyCreate._goal_within_the_caps): a cap below the
  // goal is a group that can only fail. Each participant takes a unit at least.
  const belowGoal = (cap) => cap !== "" && form.min_participants !== "" && Number(cap) < Number(form.min_participants);
  const capProblem = (cap) => belowGoal(cap) && tWorkshopForm("error_min_above_max");
  const missing = useMissingFields([
    { id: "group-buy-price-group", problem: priceInvalid && t("price_helper") },
    { id: "group-buy-max-participants", problem: capProblem(form.max_participants) },
    { id: "group-buy-max-units", problem: capProblem(form.max_units) },
  ]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setUnverifiedHits(0);
    if (missing.stop()) return;
    const pickupNote = form.pickup_note.trim();
    const deliveryNote = form.delivery_note.trim();
    const tooShort = (text) => text !== "" && countLetters(text) < NOTE_MIN_LETTERS;
    let invalid = null;
    if (!pickupNote && !deliveryNote) invalid = ["pickup", "delivery"];
    else if (tooShort(pickupNote)) invalid = ["pickup"];
    else if (tooShort(deliveryNote)) invalid = ["delivery"];
    if (invalid) {
      setNoteError(invalid);
      (invalid[0] === "pickup" ? pickupRef : deliveryRef).current?.focus();
      return;
    }
    // MEH-3597: the optional pickup window, both halves or neither.
    const { pickup_start: pickupStart, pickup_end: pickupEnd, ...rest } = form;
    const pickupWindow = pickupWindowPayload(pickupStart, pickupEnd);
    if ("error" in pickupWindow) {
      setWindowError(pickupWindow.error);
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/group-buys", {
        ...rest,
        ...pickupWindow,
        // Blank means "not offered" — sent as null, never as "".
        pickup_note: pickupNote || null,
        delivery_note: deliveryNote || null,
        price_per_unit_regular: Number(form.price_per_unit_regular),
        price_per_unit_group: Number(form.price_per_unit_group),
        min_participants: Number(form.min_participants),
        max_participants: form.max_participants ? Number(form.max_participants) : undefined,
        max_units: form.max_units ? Number(form.max_units) : undefined, // MEH-3592
        // MEH-3610: nothing ticked = not declared (null), never «contains none».
        allergens: allergens.length ? allergens : null,
        pickup_location_id: locationId || null,
        price_tiers: priceTiersPayload(tierRows),
        ...bulkPricePayload(bulk), // MEH-4446 «הנחת כמות»
        // MEH-3219 B13: the field says «לפי שעון ישראל» — read it in Israel,
        // not in the device's zone.
        deadline: israelWallClockToIso(form.deadline),
      });
      forgetForm();
      forgetExtras();
      showToast.success(t("toast_created")); // MEH-1446
      onCreated();
    } catch (err) {
      if (isUnverifiedEmailError(err)) {
        setUnverifiedHits((h) => h + 1);
      } else {
        setError(detailToMessage(err.response?.data?.detail) || tError("generic"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card as="form" padding="xl" onSubmit={handleSubmit} className="space-y-4">
      <Heading level={2} size={3}>{t("heading")}</Heading>
      {/* MEH-992: one-line concept intro — what a group-buy is */}
      <p className="text-sm text-fg-muted">{t("concept_intro")}</p>
      {emailUnverified && <UnverifiedEmailNotice key={unverifiedHits} live={unverifiedHits > 0} focusOnMount={unverifiedHits > 0} />}
      <FormFillBox form="group_buy" title={t("fill.title")} intro={tEventForm("fill.intro")} onDraft={onDraft} photo />

      <RequiredNote />
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          {/* MEH-1128 Wave B: single-line fields via ui/Input — labels gain the
              canon htmlFor/id wiring these bare <label>s never had (MEH-1096 class). */}
          <Input
            label={t("title_label")}
            value={form.title}
            onChange={set("title")}
            placeholder={t("title_placeholder")}
            required
            dir="rtl"
          />
        </div>

        <div className="sm:col-span-2">
          {/* MEH-3191: the label was a bare sibling, so the textarea had no name. */}
          <label htmlFor="group-buy-description" className="block text-sm font-medium mb-1">{t("description_label")}</label>
          <textarea
            id="group-buy-description"
            value={form.description}
            onChange={set("description")}
            placeholder={t("description_placeholder")}
            rows={2}
            className="w-full border border-control rounded-sm px-3 py-2 text-start resize-none focus-ring"
            dir="rtl"
          />
          <OrganicHint texts={[form.title, form.product_name, form.description]} className="mt-1" />
        </div>

        {/* MEH-3438: fill name + regular price from a product she already has. */}
        <GroupBuyProductPicker
          onPick={({ name, regularPrice }) =>
            setForm((prev) => ({ ...prev, product_name: name, price_per_unit_regular: regularPrice }))
          }
        />
        <Input
          label={t("product_name_label")}
          value={form.product_name}
          onChange={set("product_name")}
          placeholder={t("product_name_placeholder")}
          required
          dir="rtl"
        />
        <Input
          label={<>{t("unit_label")} <OptionalMark /></>}
          value={form.unit}
          onChange={set("unit")}
          placeholder={t("unit_placeholder")}
          dir="rtl"
        />

        {/* MEH-1128 D2: MEH-992 ₪ absolute-span → Input startAdornment (D1).
            Behavior identical — ₪ sits at the start (right in RTL) and the
            dir=ltr digits keep their text-end alignment. */}
        <Input
          type="number"
          min={1}
          step={0.01}
          label={t("price_regular_label")}
          value={form.price_per_unit_regular}
          onChange={set("price_per_unit_regular")}
          required
          startAdornment={MARKET.currencySymbol}
          className="text-end"
          dir="ltr"
        />
        <div>
          <Input
            type="number"
            min={1}
            step={0.01}
            label={t("price_group_label")}
            value={form.price_per_unit_group}
            onChange={set("price_per_unit_group")}
            required
            startAdornment={MARKET.currencySymbol}
            className="text-end"
            dir="ltr"
            // The rule (MEH-992) stops the send, so it is the field's own error.
            id="group-buy-price-group"
            helperText={priceInvalid ? undefined : t("price_helper")}
            error={priceInvalid ? t("price_helper") : undefined}
          />
        </div>
        <PriceVatHint className="col-span-full" />

        <Input
          label={<>{t("min_label")} <InfoTooltip content={t("min_tooltip")} /></>}
          type="number"
          min={2}
          value={form.min_participants}
          onChange={set("min_participants")}
          placeholder={t("min_placeholder")}
          required
          dir="ltr"
        />
        <Input
          label={<>{t("max_label")} <OptionalMark /> <InfoTooltip content={t("max_tooltip")} /></>}
          type="number"
          min={2}
          value={form.max_participants}
          onChange={set("max_participants")}
          placeholder={t("max_placeholder")}
          dir="ltr"
          id="group-buy-max-participants"
          error={missing.of("group-buy-max-participants")}
        />
        {/* MEH-3592: a units cap — one buyer could otherwise take all 100. */}
        <Input
          label={<>{t("max_units_label")} <InfoTooltip content={t("max_units_tooltip")} /></>}
          type="number"
          min={1}
          value={form.max_units}
          onChange={set("max_units")}
          placeholder={t("max_units_placeholder")}
          dir="ltr"
          id="group-buy-max-units"
          error={missing.of("group-buy-max-units")}
        />
        <GroupBuyPriceTiersFields rows={tierRows} onChange={setExtra("tierRows")} open={tiersOpen} onOpen={() => setExtra("tiersOpen")(true)} />
        <GroupBuyBulkPriceFields value={bulk} onChange={setExtra("bulk")} />

        {/* MEH-992 deadline helper (what the date means + Israel time) rides the
            Input helperText slot. */}
        {/* MEH-3955: a date and 24-hour selects, not datetime-local. */}
        <DateTimeField
          label={t("deadline_label")}
          ariaLabel={t("deadline_label")}
          value={form.deadline}
          onChange={(v) => set("deadline")({ target: { value: v } })}
          required
          helperText={t("deadline_helper")}
          testId="gb-deadline"
        />
        {/* MEH-1455: canonical CitySearch (was a free-text Input) — a group
            created with a canonical city name is findable under the /group-buys
            city filter. Prefill from
            producerCity kept; free typing still allowed (CitySearch default). */}
        <CitySearch
          id="gb-city"
          label={t("city_label")}
          labelVisible
          value={form.city}
          onChange={(val) => setForm({ ...form, city: val })}
        />

        {/* MEH-1457: "מתי ואיך מקבלים" — free text (OFN "Ready for").
            MEH-2453: required, with a helper saying who reads it.
            MEH-2621 split (UI): two boxes, pickup and delivery (Shopify / Local Line ask
            the seller about each separately); at least one is required. Copy
            approved by Sapir 30/10. Textareas, so they cannot ride ui/Input;
            the helper and error copy Input's markup and aria wiring. */}
        <fieldset className="sm:col-span-2 flex flex-col gap-3" data-testid="gb-fulfillment-fields">
          <legend className="text-sm font-medium text-text mb-1">
            {t("fulfillment_legend")}
            <span className="text-error" aria-hidden="true">
              {" *"}
            </span>
          </legend>
          {/** @type {Array<[string, import("react").RefObject<HTMLTextAreaElement>]>} */ ([
            ["pickup", pickupRef],
            ["delivery", deliveryRef],
          ]).map(([kind, ref]) => {
            const invalid = noteError?.includes(kind);
            return (
              <div key={kind} className="flex flex-col gap-1.5">
                <label htmlFor={`gb-${kind}`} className="text-sm text-text">
                  {t(`${kind}_label`)}
                </label>
                <textarea
                  id={`gb-${kind}`}
                  ref={ref}
                  value={form[`${kind}_note`]}
                  onChange={(e) => {
                    setNoteError(null);
                    set(`${kind}_note`)(e);
                  }}
                  placeholder={t(`${kind}_placeholder`)}
                  {...serverTextLimit(SHARED.field_max.GroupBuyCreate[`${kind}_note`])}
                  aria-invalid={invalid || undefined}
                  aria-describedby={
                    invalid ? "gb-fulfillment-helper gb-fulfillment-error" : "gb-fulfillment-helper"
                  }
                  rows={2}
                  className={`w-full border rounded-sm px-3 py-2 text-start resize-none focus-ring ${
                    invalid ? "border-error" : "border-control"
                  }`}
                  dir="rtl"
                />
              </div>
            );
          })}
          <p id="gb-fulfillment-helper" className="text-xs text-fg-muted">
            {t("fulfillment_helper")}
          </p>
          {noteError && (
            <p id="gb-fulfillment-error" role="alert" className="text-xs text-error">
              {t("fulfillment_required")}
            </p>
          )}
        </fieldset>
        <GroupBuyPickupWindowFields
          start={form.pickup_start}
          endTime={form.pickup_end}
          onStart={(e) => { setWindowError(null); set("pickup_start")(e); }}
          onEnd={(e) => { setWindowError(null); set("pickup_end")(e); }}
          error={windowError}
        />
        <GroupBuySafetyFields
          idPrefix="gb-new"
          allergens={allergens}
          onAllergens={setExtra("allergens")}
          locationId={locationId}
          onLocation={setExtra("locationId")}
        />
      </div>

      {/* MEH-1165: role="alert" so the submit error is announced to AT. */}
      {unverifiedHits > 0 && !emailUnverified && <UnverifiedEmailNotice />}
      {error && <InlineMessage>{error}</InlineMessage>}
      <Button
        type="submit"
        disabled={submitting}
        variant="primary" size="lg"
      >
        {submitting ? t("submitting") : t("submit")}
      </Button>
    </Card>
  );
}

// MEH-2435 (chunk 3): what the owner may do to a group buy, by state. Mirrors
// OWNER_TRANSITIONS in backend/app/routers/group_buys.py — the server stays the
// authority (anything else is a 409); this only decides which buttons show.
// "close" and "cancel" both write cancelled; they differ in what the owner is
// told, because past the deadline she is not cancelling a live group.
const ACTION_TARGET = { cancel: "cancelled", close: "cancelled", deliver: "fulfilled" };

function ownerActions(gb, deadlinePassed) {
  if (gb.status === "open") return deadlinePassed ? ["close"] : ["cancel"];
  if (gb.status === "funded") return ["deliver", "cancel"];
  return [];
}

// Same dialog contract as the product delete confirm (ProductsSection.jsx,
// MEH-1447): a state flag rather than window.confirm, aria-modal, Escape and
// «חזרה» close it, both buttons locked while the request is in flight.
// MEH-2491: Tab stays inside it, and focus goes back to the card's button
// when it closes (useDialogFocus).
function GroupBuyActionDialog({ pending, busy, stale, error, onConfirm, onClose }) {
  const t = useTranslations("group_buys.dashboard.actions");
  // A confirmed cancel/deliver ends in a state with no action row, so the
  // button that opened this is gone by close time; focus goes to its card.
  const cardFallback = () => {
    const card = /** @type {HTMLElement | null} */ (
      document.querySelector(`[data-group-buy-card="${CSS.escape(String(pending.gb.id))}"]`)
    );
    if (card) openFoldsAround(card); // it may have moved into the closed section
    return card;
  };

  const { gb, action } = pending;
  const destructive = action !== "deliver";
  return (
    <Dialog
      labelledBy="group-buy-action-title"
      size="sm"
      dismissible={!busy}
      onClose={onClose}
      fallbackFocus={cardFallback}
      testId="group-buy-action-dialog"
      className="space-y-3"
    >
        <p id="group-buy-action-title" className="font-medium text-base text-text">
          {t(`${action}_title`)}
        </p>
        <p className="text-sm text-fg-muted">{t(`${action}_body`)}</p>
        {action === "cancel" && gb.status === "funded" && (
          <p data-testid="group-buy-cancel-funded-note" className="text-sm font-medium text-text">
            {t("cancel_funded_note", { count: gb.commits_count })}
          </p>
        )}
        {error && <InlineMessage>{error}</InlineMessage>}
        <ActionRow>
          <Button
            variant={destructive ? "danger" : "primary"}
            size="sm"
            data-testid="group-buy-action-confirm"
            // stale: the server refused (409) because the group changed while
            // the dialog was open. Confirming again would only repeat the 409;
            // «חזרה» returns her to the card, which now shows the real state.
            busy={busy} disabled={stale}
            onClick={onConfirm}
          >
            {/* The close and deliver confirms reuse their button's own label —
                the approved copy names a confirm label only for cancel. */}
            {action === "cancel" ? t("cancel_confirm") : t(action)}
          </Button>
          {/* Focus lands on the safe choice, so a keyboard user starts inside
              the dialog and Enter never confirms by accident. data-autofocus,
              not autoFocus: see useDialogFocus on why the two don't mix. */}
          <Button
            type="button"
            data-autofocus
            disabled={busy}
            onClick={onClose}
            variant="outlined" size="sm"
          >
            {t("back")}
          </Button>
        </ActionRow>
    </Dialog>
  );
}

export default function ProducerGroupBuysPage() {
  const t = useTranslations("group_buys.dashboard");
  // MEH-1115: point-of-decision explainer (top-level whats_this namespace).
  const tWhat = useTranslations("whats_this");
  const tJoin = useTranslations("join");
  const locale = useLocale();
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [producerCity, setProducerCity] = useState("");
  // MEH-1165 (audit item 1): the backend 403-gates creation on approval
  // (group_buys.py:187), but the form surfaced that only AFTER filling
  // everything. Track status so a pending producer sees a pre-form disabled
  // state + hint instead (availability-card idiom, dashboard/page.js:457).
  // null = unknown (fetch failed) → fail-open to enabled; backend still gates.
  const [producerStatus, setProducerStatus] = useState(null);
  // MEH-2435 (chunk 3): the open confirm dialog — { gb, action } | null.
  const [pending, setPending] = useState(null);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionStale, setActionStale] = useState(false);
  const tActions = useTranslations("group_buys.dashboard.actions");
  const tQ = useTranslations("dashboard.producer.questions"); // «אפשרויות עבור: …»
  const tError = useTranslations("error");
  const reveal = useRevealRow();
  // MEH-4462: «מה להכין» opens one group buy (?gb=<id>) — its codes are here.
  const linked = useLinkedCard("gb", items ? items.length : null);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") {
      // MEH-4466: an owner arriving from an email link (?gb=<id>) signed out
      // comes back to the same card after signing in.
      globalThis.location.assign(loginHrefBackHere());
      return;
    }
    load();
  }, [user, authLoading]);

  const load = async () => {
    try {
      // MEH-2437: one call for this business's group buys in every status,
      // newest first — it used to fetch the whole site four times (one per
      // status) and filter by producer_id here.
      const [gbRes, dashRes] = await Promise.all([
        api.get("/producers/me/group-buys"),
        api.get("/producers/me/dashboard"),
      ]);
      setProducerCity(dashRes.data?.producer?.city || "");
      setProducerStatus(dashRes.data?.producer?.status || null);
      // Rule 19, per row (the /favorites precedent): one malformed group buy
      // costs its own card, not the owner's whole list.
      const rows = Array.isArray(gbRes.data) ? gbRes.data : [];
      const dropped = [];
      const kept = rows.flatMap((row) => {
        const parsed = OwnerGroupBuySchema.safeParse(row);
        if (parsed.success) return [{ ...row, ...parsed.data }];
        dropped.push({ id: row?.id, issues: parsed.error.issues });
        return [];
      });
      // MEH-2491: a dropped row used to vanish without a trace — the owner
      // sees one group fewer and nobody learns the API and the schema
      // disagree. One warning per load (the useProducerData.js precedent).
      if (dropped.length) {
        Sentry.captureMessage("Owner group-buy rows failed schema validation", {
          level: "warning",
          extra: { dropped },
        });
      }
      setItems(kept);
    } catch {
      // MEH-2491: a failed RE-load (after an unreadable PATCH answer, or a
      // 409) keeps the list already on screen. A failed first load, with
      // nothing to keep, says so with «נסו שוב»; it never shows «אין עדיין
      // קבוצות» to an owner who has some (MEH-4467).
      setLoadFailed(true);
    }
  };

  const retry = () => {
    setLoadFailed(false);
    load();
  };

  const openAction = (gb, action) => {
    setActionError("");
    setActionStale(false);
    setPending({ gb, action });
  };

  const closeAction = useCallback(() => {
    setPending(null);
    setActionError("");
    setActionStale(false);
  }, []);

  const confirmAction = async () => {
    if (!pending || acting) return;
    const { gb, action } = pending;
    setActing(true);
    setActionError("");
    try {
      // MEH-2489: send the status this card showed. If the group moved on
      // meanwhile (a last participant joined: open → funded), the server
      // answers 409 rather than cancel a funded group whose double confirm she
      // never saw; the 409 branch below reloads and shows the real state.
      const res = await api.patch(`/group-buys/${gb.id}/status`, {
        status: ACTION_TARGET[action],
        expected_status: gb.status,
      });
      const parsed = GroupBuyStatusResultSchema.safeParse(res.data);
      if (parsed.success) {
        setItems((prev) =>
          prev.map((it) => (it.id === gb.id ? { ...it, status: parsed.data.status } : it)),
        );
        reveal(gb.id); // the card moves into the closed section
      } else {
        // The change went through but the answer is not readable — fetch the
        // list again rather than guess the new status.
        load();
      }
      setPending(null);
      showToast.success(
        tActions(ACTION_TARGET[action] === "fulfilled" ? "toast_fulfilled" : "toast_cancelled"),
      );
    } catch (err) {
      // 409 = the group changed under her (e.g. a participant left and a
      // funded group fell back to open); the server's Hebrew detail says so.
      // Lock the confirm and refresh the list so the card shows the state the
      // server actually holds.
      setActionError(detailToMessage(err.response?.data?.detail) || tError("generic"));
      if (err.response?.status === 409) {
        setActionStale(true);
        load();
      }
    } finally {
      setActing(false);
    }
  };

  if (authLoading || !user) return null;

  const notApproved = producerStatus !== null && producerStatus !== "approved";

  const statusLabel = (status) => {
    const key = STATUS_TONE[status] ? `status.${status}` : null;
    return key ? t(key) : status;
  };

  const now = new Date();
  const split = splitOwnerGroupBuys(items ?? [], now);

  /** @param {any} gb @param {boolean} ended a short row inside the closed section: no price, no bar */
  const renderCard = (gb, ended) => {
    // MEH-2430: an open group buy past its deadline stayed «פתוחה» —
    // nothing moves the status server-side on its own. Display only;
    // since MEH-2435 the owner closes it with «סגירת הקבוצה» below.
    // deadline is a full UTC instant (the form sends the Israel wall
    // clock as UTC, israelWallClockToIso), so an instant compare is
    // right here, unlike the date-only event lists.
    // It reads the device clock: a skewed clock only swaps «ביטול» and
    // «סגירה», since the server takes both as open → cancelled.
    // MEH-3219 B13: the server serialises it naive (no Z), so parse as UTC.
    const deadlinePassed = groupBuyDeadlinePassed(gb, now);
    const actions = ownerActions(gb, deadlinePassed);
    const joined = groupBuyJoined(gb); // MEH-4802: off-site people too
    const pct = Math.min(100, Math.round((joined / gb.min_participants) * 100));
    const viewLink = (
      <Link
        href={`/group-buys/${gb.id}?preview=1`}
        className={buttonLook("outlined", "sm")}
      >
        {t("view_public")}
      </Link>
    );
    const showSettings = (gb.status === "open" || gb.status === "funded") && parseNaiveUtc(gb.deadline) >= new Date();
    const showPickups =
      (gb.status === "funded" || gb.status === "fulfilled") &&
      !(Boolean(gb.delivery_note) && !gb.pickup_note && !gb.fulfillment_note);
    return (
      <div
        key={gb.id}
        data-testid="manage-group-buy-card"
        // MEH-2491: focus target after the dialog closes on a card
        // whose action buttons are gone (useDialogFocus fallback).
        data-group-buy-card={gb.id}
        data-owner-row={gb.id}
        tabIndex={-1}
        className={ended && linked !== gb.id ? ENDED_ROW : `bg-surface rounded-lg border p-5 focus:outline-none scroll-mt-40 ${linked === gb.id ? "border-primary ring-2 ring-primary/30" : "border-border"}`}
      >
        <div className={`flex flex-wrap items-start justify-between gap-x-3 gap-y-1 ${ended ? "mb-1" : "mb-3"}`}>
          <div className="flex-1 min-w-24">
            <Heading level={2} size={4}>{gb.title}</Heading>
            {/* MEH-4451: hidden when it only repeats the title. */}
            {distinctFrom(gb.product_name, gb.title) && (
              <p className="text-xs text-fg-muted mt-0.5">{gb.product_name}</p>
            )}
          </div>
          <div className="flex shrink-0 max-w-[60%] items-start gap-1">
            <StatePill tone={deadlinePassed ? "neutral" : STATUS_TONE[gb.status]}>
              {deadlinePassed ? t("status_deadline_passed") : statusLabel(gb.status)}
            </StatePill>
            {actions.includes("deliver") && actions.length > 1 && (
              <span className="-mt-3 -me-3">
              <AdminRowMenu
                touch
                ariaLabel={tQ("menu_aria", { item: gb.title })}
                items={actions
                  .filter((a) => a !== "deliver")
                  .map((a) => ({
                    key: a,
                    label: tActions(a),
                    // The item unmounts with the menu, so the dialog
                    // would record <body> as its opener; put focus
                    // back on this card's ⋮ first so «חזרה» returns there.
                    onSelect: () => {
                      /** @type {HTMLElement | null} */ (
                        document.querySelector(`[data-group-buy-card="${gb.id}"] [aria-haspopup="menu"]`)
                      )?.focus();
                      openAction(gb, a);
                    },
                    tone: /** @type {"danger"} */ ("danger"),
                  }))}
              />
              </span>
            )}
          </div>
        </div>

        {!ended && (
          <>
            <div className="flex items-center gap-4 text-sm mb-3">
              <span className="font-bold text-text">{formatPrice(gb.price_per_unit_group)}</span>
              <StruckPrice decorative={false}>{formatPrice(gb.price_per_unit_regular)}</StruckPrice>
            </div>
            <div className="mb-2">
              <p className="text-xs text-fg-muted mb-1">
                {t("progress_label", { commits: joined, min: gb.min_participants })}
              </p>
              <div className="w-full bg-border rounded-full h-2 overflow-hidden">
                <div
                  className={`h-2 rounded-full ${gb.status === "funded" || gb.status === "fulfilled" ? "bg-primary" : "bg-primary/40"}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          </>
        )}
        {ended && (
          <p className="text-xs text-fg-muted mb-1">
            {t("progress_label", { commits: joined, min: gb.min_participants })}
          </p>
        )}
        {/* MEH-3254 (grill retro D7): how many units to prepare — a sum,
            never who asked (MEH-1651). «מבוקשת עד כה» while open; hidden
            at 0 and for a cancelled group. */}
        <UnitsLine gb={gb} t={t} />

        <div className="flex items-center justify-between text-xs text-fg-muted">
          <span>
            {t("deadline_prefix", { date: formatGroupBuyDeadline(gb.deadline, locale) })}
          </span>
          {actions.length === 0 && viewLink}
        </div>

        {/* MEH-2435 (chunk 3): only the moves this state allows;
            cancelled and fulfilled cards get no action row at all. */}
        {/* MEH-3592: caps + stop/reopen joins while the group runs. */}
        {showSettings && (
          <>
            {/* MEH-4802: who joined by phone or WhatsApp, on the card as on an event. */}
            <GroupBuyOutsideCounts gb={gb} onSaved={load} />
            <GroupBuyOwnerSettings gb={gb} onSaved={load} />
          </>
        )}
        {/* MEH-3735: codes and «נמסר» / «לא הגיע» once the goal was reached. */}
        {showPickups && <GroupBuyPickupList gb={gb} />}
        {actions.length > 0 && (
          // MEH-4467: the moves share their row with the public-page link, so a
          // lone «סגירת הקבוצה» no longer sits by itself under a divider.
          <div
            data-testid="group-buy-actions"
            className={`mt-2 ${showSettings || showPickups ? "pt-4 border-t border-border" : ""}`}
          >
            {/* MEH-4467: with «סימון שנמסר» on the card, the other moves
                («ביטול הקבוצה») sit in a ⋮ at the end of the title
                row, so both buttons fill the card; a lone cancel/close stays a visible button, after
                the public page and as wide as it. */}
            <ActionRow>
              {actions.includes("deliver") && (
                <Button size="sm" data-testid="group-buy-action-deliver" onClick={() => openAction(gb, "deliver")}>
                  {tActions("deliver")}
                </Button>
              )}
              {viewLink}
              {!actions.includes("deliver") && actions.map((action) => (
                <Pressable
                  key={action}
                  data-testid={`group-buy-action-${action}`}
                  onClick={() => openAction(gb, action)}
                  className="px-4 py-2 min-h-touch rounded-full text-sm border border-border text-danger-700 hover:bg-danger-50 transition"
                >
                  {tActions(action)}
                </Pressable>
              ))}
            </ActionRow>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-10">
      {/* MEH-4467: the heading gets its own full-width row (at 390 it
          wrapped beside the button); the create button and the guide link
          share the row under it. */}
      <div className="mb-2">
        {/* MEH-999: entered from the Tools tab (tools/page.js:92). */}
        <BackLink href="/producer/dashboard/tools" label={t("back")} />
        <PageTitle kind="tool" className="mt-1">{t("heading")}</PageTitle>
        {/* MEH-1115: what a group buy is, under the page heading. */}
        <WhatsThis content={tWhat("group_buy")} testId="whats-this-group-buy" />
      </div>
      {/* MEH-1655: min-h pins the row at CTA height so it doesn't shrink
          when the button unmounts. */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6 min-h-touch">
        {/* MEH-1420: hide the header toggle in the approved empty state so the
            EmptyState CTA is the single create entry point (mirrors MEH-1097 F14
            in recipes/page.js:85). The button returns once a group exists, or
            while the form is open (rendering as "close"). MEH-1655: also hidden
            while loading (items === null) — it used to render then jump to the
            EmptyState CTA on an empty result.
            MEH-1709: notApproved is no longer the exception that kept a
            *disabled* button + a separate aria-describedby hint (MEH-1350 /
            MEH-1165). A muted control that does nothing is the only thing that
            looks pressable on that screen (NN/g). The button is now absent
            while unapproved, and the why-locked string moved into the
            EmptyState description below — so the explanation still has a
            home and nothing on screen invites a dead press. */}
        {items !== null && !notApproved && !(items.length === 0 && !showForm) && (
          <Button
            onClick={() => setShowForm((v) => !v)}
            variant="primary" size="sm" className="w-full sm:w-auto"
            leadingIcon={showForm ? undefined : <Plus size={18} weight="bold" aria-hidden="true" />}
          >
            {showForm ? t("btn_close_form") : t("form.heading")}
          </Button>
        )}
        {/* MEH-4316: how group buys work, in plain words (/join/group-buys).
            MEH-4467: a plain link after the main button, not a second button. */}
        <ToolGuideLink href={GROUP_BUYS_GUIDE_PATH} label={tJoin("guide_links.group_buys")} testId="group-buys-guide-link" />
      </div>

      {/* MEH-1165: why-locked hint (availability-card idiom,
          dashboard/page.js:457-461).
          MEH-1709: only when the list is NON-empty. In the empty state the same
          string is now the EmptyState description, and rendering both would say
          it twice. The `id` is gone with the button that pointed at it — the
          aria-describedby target had exactly one consumer (grep: this file
          only). This branch is the suspended-with-existing-groups case: no
          create affordance, but the reason still has to be on screen. */}
      {notApproved && items !== null && items.length > 0 && (
        <p
          data-testid="group-buy-approval-hint"
          className="text-xs text-fg-muted -mt-3 mb-6"
        >
          {t("approval_required_hint")}
        </p>
      )}

      {showForm && (
        <div className="mb-8">
          <NewGroupBuyForm
            producerCity={producerCity}
            emailUnverified={user?.email_verified === false}
            onCreated={() => {
              setShowForm(false);
              load();
            }}
          />
        </div>
      )}

      {items === null ? (
        <ListFirstLoad failed={loadFailed} onRetry={retry} testId="manage-group-buys-error" label={t("loading")} />
      ) : items.length === 0 ? (
        // MEH-996: empty state and the open create form are mutually
        // exclusive — never mounted together (settings/page.jsx precedent).
        !showForm && (
          <EmptyState headingLevel={2}
            icon={UsersThree}
            title={t("empty_title")}
            // MEH-1709: while unapproved the description IS the why-locked
            // string — one region, one explanation, one (absent) affordance.
            // Structural only: both strings already exist, neither is reworded
            // here. The title still reads as a value proposition rather than a
            // state; that is the copy convention MEH-1710 locks and MEH-1630
            // applies, deliberately out of scope for this fix.
            description={notApproved ? t("approval_required_hint") : t("empty_description")}
            // MEH-1165 / MEH-1709: no CTA while unapproved — both props drop,
            // so EmptyState renders no button at all (ctaLabel && (ctaHref ||
            // ctaOnClick)).
            ctaLabel={notApproved ? undefined : t("empty_cta")}
            ctaOnClick={notApproved ? undefined : () => setShowForm(true)}
          />
        )
      ) : (
        <OwnerSplitList split={split} renderRow={renderCard} noneActive={t("none_active")} as="div" gap="space-y-4" />
      )}

      {pending && (
        <GroupBuyActionDialog
          pending={pending}
          busy={acting}
          stale={actionStale}
          error={actionError}
          onConfirm={confirmAction}
          onClose={closeAction}
        />
      )}
    </div>
  );
}

/** MEH-3254 (D7): the units line under the progress bar on the owner's card.
 * @param {{ gb: { status: string, units_total?: number | null, outside_units?: number | null, unit?: string | null }, t: (key: string, values?: object) => string }} props */
function UnitsLine({ gb, t }) {
  // MEH-4802: what to prepare includes the units ordered off the site.
  const count = (gb.units_total ?? 0) + (gb.outside_units ?? 0);
  if (count <= 0 || gb.status === "cancelled") return null;
  const base = gb.status === "open" ? "units_requested" : "units_ordered";
  const unit = gb.unit?.trim();
  return (
    <p data-testid="group-buy-units" className="text-xs text-fg-muted mb-2">
      {unit ? t(`${base}_with_unit`, { count, unit }) : t(base, { count })}
    </p>
  );
}

