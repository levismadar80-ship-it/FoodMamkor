// @ts-check
"use client";
/**
 * Module:   OrderSheet
 * Purpose:  The order request itself, opened from the order bar: how she
 *           gets it, when, her name and phone (proved by a WhatsApp code, unless it is her verified account phone or this device proved it, MEH-3684), a
 *           note, the price with the delivery fee, the disclosure lines, and
 *           «שליחת הבקשה». On success the page moves to the order's status
 *           page, its token in the hash.
 * Does NOT: price anything (POST /product-orders/quote does) or decide what
 *           can be ordered (lib/order-cart.js). The phone and code fields
 *           live in OrderSheetPhone.jsx.
 * Related:  lib/order-sheet.js (bodies + calls), components/public/OrderBar.jsx
 *           (opens it), app/[locale]/order/[id]/ (where it lands)
 * History:  MEH-3216 stage 5c (creation); MEH-3216 the seller line («מספר עוסק»);
 *           MEH-4231: the city field starts with her saved city (readUserCity).
 *           MEH-3658 ways and slots as buttons, the note behind a link, the
 *           total on the send button, four disclosure lines down to two
 *           MEH-3618 (slots only on days every picked product is made)
 *           MEH-3640 what she typed survives closing the sheet, and a line
 *           says why «שליחת הבקשה» waits for a city
 *           MEH-3746 inside the owner's preview: no quote, the send button
 *           says it cannot send
 *           MEH-3763 the seller line when no business number is set yet
 *           (owner's preview only)
 *           MEH-4002 a photo, unit price and − n + per line (OrderSheetLines);
 *           «×» at the top; the send row sticks to the bottom
 *           MEH-4008 the seller's details behind «פרטי המוכר» (SellerDetails)
 *           MEH-4004 the business name in the heading; products / delivery /
 *           total; the order-by line; what happens after sending; why the
 *           send button is grey (OrderSheetSummary)
 *           MEH-4200 the owner adds an order she took by phone or WhatsApp
 *           (useManualOrder): her own quote and send routes, no code, no
 *           repeat, her own name and phone never filled in
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import SellerDetails from "@/components/public/SellerDetails";
import { loadOrderSeller } from "@/lib/seller-details";

import Button from "@/components/ui/Button";
import WindowHead from "@/components/ui/WindowHead";
import Dialog from "@/components/ui/Dialog";
import InlineMessage from "@/components/ui/InlineMessage";
import NoOpenTimes from "@/components/public/NoOpenTimes";
import PrimaryContactButton from "@/components/PrimaryContactButton";
import ButtonSpinner from "@/components/ui/ButtonSpinner";
import SlowLoadingWatch from "@/components/ui/SlowLoadingWatch";
import OrderSheetDayConflict from "@/components/public/OrderSheetDayConflict";
import OrderSheetPhone from "@/components/public/OrderSheetPhone";
import DialogFooter from "@/components/ui/DialogFooter";
import OrderSheetRepeat from "@/components/public/OrderSheetRepeat";  // MEH-3933
import OrderSheetCartReminder from "@/components/public/OrderSheetCartReminder"; // Refs MEH-4069
import { NameField, NoDeliveryHelp, NoteField, PlaceChoice, WayChoice, NOTE_MAX } from "@/components/public/OrderSheetChoices";
import { SlotChoice } from "@/components/public/OrderSheetSlots";
import OrderSheetLines from "@/components/public/OrderSheetLines"; // MEH-4002
import OrderAddressFields from "@/components/public/OrderAddressFields"; // MEH-4467
import OrderSheetAllergy from "@/components/public/OrderSheetAllergy"; // MEH-4467
import OrderSheetFold from "@/components/public/OrderSheetFold"; // MEH-4467
import OrderSheetGift, { GiftPayer } from "@/components/public/OrderSheetGift"; // MEH-4876
import OrderPairs from "@/components/public/OrderPairs";
import OrderSheetVacation from "@/components/public/OrderSheetVacation"; // MEH-4467
import { BelowMinimum, belowMinimum, OrderByLine, OrderMinimum, OrderRecap, OrderTotals, SendHint } from "@/components/public/OrderSheetSummary"; // MEH-4004
import CollectionNotice from "@/components/CollectionNotice"; // MEH-4467
import { PREPAY_TIMINGS } from "@/lib/payment-info"; // MEH-4864
import AutoConfirmNote from "@/components/public/AutoConfirmNote"; // MEH-4467
import { Link, useRouter } from "@/i18n/navigation";
import { useOptionalAuth } from "@/lib/auth-context";
import { addressLine, fullAddress } from "@/lib/address-line";
import { forgetSavedDeliveryAddress, normalizeDeliveryAddress, parseSavedDeliveryAddress, readSavedDeliveryAddressText, saveDeliveryAddress } from "@/lib/saved-delivery-address";
import { useStoredValue } from "@/lib/use-client-store";
import { readUserCity } from "@/lib/use-user-city"; // MEH-4231
import { useManualOrder, useOwnerOrderMenu, usePracticeOrder, usePreviewMode } from "@/lib/preview-mode";
import { sendPractice } from "@/lib/practice-order"; // MEH-4882
import { answerLost, sendOnce } from "@/lib/send-once"; // MEH-4467
import { detailToMessage } from "@/lib/errors";
import { giftOpeningWay, giftRefused, NO_GIFT, placeAutoComplete, openAsGift, sentGift, switchGift } from "@/lib/order-gift"; // MEH-4876
import OrderSheetRunsOut from "@/components/public/OrderSheetRunsOut"; // MEH-4875
import SHARED from "@/lib/server-constants.json";
import { deliverySlotsForCity, deliveryVariesByCity, slotCutoffs } from "@/lib/order-delivery-days"; // MEH-4207
import { dayLabel, hhmm, shekelsText } from "@/lib/product-orders";
import {
  addOwnerOrder,
  cancelDeadline,
  cancelPassed,
  fulfilmentsOffered,
  onlyPickupPlace,
  orderBody,
  pickupPlaces,
  servedCities,
  quoteBody,
  quoteOrder,
  sameIlPhone,
  sendOrder,
  slotsFor,
  withShippable,
  productCount,
} from "@/lib/order-sheet";
import ShippingDay from "@/components/public/OrderSheetShipping"; // MEH-4293
import { splitKey } from "@/lib/product-variants";
import { cartSlots, cartWays, removeFromCart } from "@/lib/product-weekdays";
import { removeShort, shortName, stockSlots, stockShortText } from "@/lib/daily-stock";
import { quantityMiss } from "@/lib/order-quantity";
import { pairsFor, timesLeft } from "@/lib/product-pairs";
import Checkbox from "@/components/ui/Checkbox";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import { forgetGift, forgetRepeat, keepGiftMark, opensAsGift, opensRepeating } from "@/lib/repeat-mark"; // MEH-4467
import { forgetChosenWay, noteChosenWay, openingWay } from "@/lib/chosen-way";
import { QuoteError, SendError } from "@/components/public/OrderErrors";
import { loadOrderMenu, loadOwnerMenuPreview } from "@/lib/order-cart";
import { clearSavedCart } from "@/lib/order-cart-saved";
import { onSignOut } from "@/lib/sign-out-cleanup";
import { asksForAWeek } from "@/lib/order-repeat";
import { markOrderSent } from "@/lib/order-sent-mark";
import { trackOrderSent } from "@/lib/contact-tracking"; // Refs MEH-4069
import FreeLines from "@/components/dashboard/orders/FreeLines"; // MEH-4518
import { clearFreeLines, useFreeLines } from "@/lib/manual-free-lines"; // MEH-4518
import { useResetAfterSend } from "@/lib/use-reset-after-send"; // MEH-4518
import { useNow } from "@/lib/use-israel-today";
import { useKnownPhone } from "@/lib/use-known-phone"; // MEH-3684
import { useLatestPhoneProof } from "@/lib/use-latest-phone-proof";
import { useCityLabel } from "@/lib/place-names-context";
import CitySearch from "@/components/CitySearch";
import { NEW_WINDOW_ID } from "@/components/ui/NewWindowHint";

const QUOTE_DELAY_MS = 400;
// The server's own words for a slot taken since the menu was read
// (product_order_create.SLOT_GONE_DETAIL), read from the generated constants.
const SLOT_GONE_DETAIL = SHARED.order_slot_gone_detail;
const CITY_REFUSALS = new Set(["city_not_served", "city_unknown"]);

// MEH-3640 (Nielsen #3, user control): closing the sheet used to throw away
// her name, phone and address. Kept here, per business, for this page visit
// only: memory, never storage, because it is personal data. The code, the
// slot and the age box are not kept: each belongs to one attempt.
// MEH-4073: the dish notes are kept with the order note.
// MEH-3080: `wayPicked` tells her own pick from the way the sheet opened on.
const KEPT_FIELDS = /** @type {const} */ (["fulfilment", "wayPicked", "place", "city", "address", "details", "name", "phone", "note", "lineNotes", "gift", "ownPlace", "runsOut"]);
/** @type {Map<string, Record<string, any>>} */
const drafts = new Map();

/** On sign-out, and in tests: the next sheet starts empty. */
export function forgetOrderDrafts() {
  drafts.clear();
  forgetChosenWay();
}
onSignOut(forgetOrderDrafts);

/** What is sent, and how: a customer's order, or one the owner writes down (MEH-4200). */
const SEND = /** @type {const} */ ({ customer: ["order", sendOrder], owner: ["manual", addOwnerOrder], practice: ["practice", sendPractice] });
/**
 * The server's own words, or whether the answer never came (MEH-4467).
 * @param {any} res @param {(key: string) => string} t
 */
function sendFailedText(res, t) {
  return detailToMessage(res?.data?.detail) || t(answerLost(res) ? "no_answer" : "failed");
}
/** @param {Record<string, any>} form */
function keptPart(form) {
  return Object.fromEntries(KEPT_FIELDS.map((k) => [k, form[k]]));
}
const CONFLICT = 409;
const UNPROCESSABLE = 422;
/** @type {import("@/lib/manual-free-lines").FreeLine[]} */
const NO_FREE = [];
const keepOpen = () => {};

/**
 * MEH-4467 (Baymard): no account is needed. Said once it is known that she is not
 * signed in, never before. The owner's preview and practice order show what a
 * visitor gets, so it is there too; her own order for a customer has no such line.
 * @param {{ manual: boolean, preview: boolean, auth: { user?: unknown, loading?: boolean } | null }} props
 */
function GuestLine({ manual, preview, auth }) {
  const t = useTranslations("producer.detail.order_sheet");
  const guest = auth?.loading === false && !auth.user;
  if (manual || !(preview || guest)) return null;
  return <p className="text-sm text-fg-muted" data-testid="order-sheet-guest">{t("guest_ok")}</p>;
}

/**
 * @param {{
 *   producer: any,
 *   menu: import("@/lib/order-cart").OrderMenu,
 *   picks: Record<string, number>,
 *   onStale?: () => void,
 *   onChange?: (key: string, qty: number) => void,
 *   onClose: () => void,
 * }} props
 */
export default function OrderSheet({ producer, menu: initialMenu, picks, onStale = () => {}, onChange = () => {}, onClose }) {
  const t = useTranslations("producer.detail.order_sheet");
  // The sign-up screens already own these words.
  const tPrivacy = useTranslations("auth.register.consumer.terms");
  const tErr = useTranslations("error");
  const cityLabel = useCityLabel();
  const locale = useLocale();
  const [updatedMenu, setUpdatedMenu] = useState(/** @type {{base: typeof initialMenu, menu: typeof initialMenu} | null} */ (null));
  const menu = updatedMenu?.base === initialMenu ? updatedMenu.menu : initialMenu;
  const submitting = useRef(false);
  const [rejectedSlots, setRejectedSlots] = useState(/** @type {Set<string>} */ (new Set()));
  const router = useRouter();
  const byId = useMemo(() => new Map(menu.products.map((p) => [p.id, p])), [menu]);
  const hasAlcohol = Object.keys(picks).some((key) => byId.get(splitKey(key).productId)?.contains_alcohol);
  const offered = withShippable(fulfilmentsOffered(menu, hasAlcohol), { picks, byId, split: splitKey }); // MEH-4293
  const now = useNow();
  const ways = cartWays(offered, { slotsOf: (w) => slotsFor(menu, w, hasAlcohol), picks, byId, now }); // MEH-3618
  // MEH-3680: a signed-in buyer starts with her name, and her phone when it is
  // verified; to that phone she orders without a code (the route agrees).
  // MEH-4200: an order the owner adds is someone else's — never her details.
  const manual = useManualOrder();
  const auth = /** @type {any} */ (useOptionalAuth());
  const signedIn = auth?.user ?? null;
  const me = manual ? null : signedIn;
  // MEH-4882: the owner sends a practice order: a buyer's form, but nothing
  // that is kept for a buyer (her address, a reminder, an alert, a code).
  const practice = usePracticeOrder();
  const inert = usePreviewMode() && !manual && !practice;
  useLatestPhoneProof(auth, [manual, practice, inert].every((mode) => !mode));
  // A sheet left open past the end of the rest wakes on the next render.
  const resting = !manual && !inert && Boolean(menu?.resting_until) && new Date(menu.resting_until) > now;
  const addressAccount = !inert && !practice && me?.id ? String(me.id) : "";
  // The raw text is the snapshot (a string is stable between reads); saving or
  // forgetting it notifies the store, so the buttons follow without a setState.
  const readAddressText = useCallback(() => readSavedDeliveryAddressText(addressAccount), [addressAccount]);
  const savedAddressText = useStoredValue(readAddressText, null);
  const savedAddress = useMemo(() => parseSavedDeliveryAddress(savedAddressText), [savedAddressText]);
  const [saveChoice, setSaveChoice] = useState("");
  const [removeAddressError, setRemoveAddressError] = useState(false);
  // MEH-4518: the owner's lines that are not on the menu (never a buyer's).
  const allFree = useFreeLines();
  const free = manual ? allFree : NO_FREE;
  // Removing the last menu line closes the sheet only when no free line is left.
  const closeWhenEmpty = free.length > 0 ? keepOpen : onClose;
  const [form, setForm] = useState(() => {
    // MEH-4876: a gift order she cancelled to change opens as a gift, on a way that delivers.
    const giftWay = giftOpeningWay(ways, { manual, asGift: opensAsGift(producer.id) });
    const blank = {
      // MEH-3080: the way she already chose in this visit, when it is offered here.
      fulfilment: (manual ? ways[0] : openingWay(ways)) ?? "pickup",
      wayPicked: false,
      place: "", // MEH-4191: the pickup point, when there are two or more
      slot: "",
      handover: "", // the hour of a day order the owner adds
      // MEH-4231: the city she saved on the site (or in her profile) starts
      // the field; read when the sheet opens on her tap, so nothing moves
      // under her eyes (MEH-3857). Never on the owner's own order (MEH-4200).
      // eslint-disable-next-line structural/saved-city-render -- the sheet mounts on her tap, after the load
      city: manual ? "" : (readUserCity() ?? ""),
      address: "",
      details: "",
      name: me?.name ?? "",
      phone: me?.phone ?? "", // MEH-4467: an unproved one too; the code step stays
      code: "",
      note: "",
      lineNotes: /** @type {Record<string, string>} */ ({}), // MEH-4073
      gift: NO_GIFT, // MEH-4876
      ownPlace: /** @type {import("@/lib/order-gift").Place | null} */ (null), // her own, set aside while the box is ticked
      runsOut: /** @type {import("@/components/public/OrderSheetRunsOut").RunsOut} */ ("remove"), // MEH-4875
      age: false,
      repeat: !manual && opensRepeating(producer.id), // MEH-4467
    };
    const kept = drafts.get(producer.id);
    // A kept way that she did not pick, or that the menu no longer offers, gives way to the opening one.
    const keepsWay = kept?.wayPicked && (/** @type {string[]} */ (ways)).includes(kept.fulfilment);
    return openAsGift({ ...blank, ...kept, fulfilment: keepsWay ? kept.fulfilment : blank.fulfilment }, giftWay);
  });
  useEffect(() => {
    drafts.set(producer.id, keptPart(form));
  }, [producer.id, form]);
  const [noteAsk, setNoteAsk] = useState(0); // MEH-4010: «צריכים שעה אחרת?» opens the note
  // MEH-3680 review: the server refused the codeless send (her phone changed
  // elsewhere, or the hourly bound) — from here on she proves it with a code.
  const [codeAsked, setCodeAsked] = useState(false);
  // MEH-4200: the owner's own order asks no code, so the field shows none.
  // MEH-3684: a guest who proved this phone on this device skips it too.
  const known = useKnownPhone(form.phone, !signedIn && !manual && !inert && !practice);
  const verified = manual || practice || (!codeAsked && (known || (Boolean(me?.phone_verified) && sameIlPhone(form.phone, me?.phone))));
  // Auth can resolve after the sheet opened: fill what is still empty.
  useEffect(() => {
    if (!me) return;
    setForm((old) => ({
      ...old,
      name: old.name || (me.name ?? ""),
      phone: old.phone || (me.phone ?? ""),
    }));
  }, [me]);
  // The quote together with the request it answers: a total is shown, and
  // «שליחת הבקשה» enabled, only when it answers what is on the form now — a
  // pickup total must never stand in for a delivery (fresh review of #4837).
  const [answer, setAnswer] = useState(/** @type {{ request: QuoteRequest, quote: any } | null} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  // Kept apart from `error`: a quote that arrives after a failed send must
  // not wipe the send's message. MEH-4231: `code` tells a city the business
  // does not serve from the other refusals; `body` is the request it answers,
  // so a refusal of the city she just changed is not shown for the new one.
  const [quoteErrorAt, setQuoteError] = useState(/** @type {{ text: string | null, code: string | null, body: string } | null} */ (null));
  const [attempt, setAttempt] = useState(0); // bumped by «נסו שוב» on a failed price
  const [busy, setBusy] = useState(false);
  // MEH-4518: the page is kept alive after the send; leave it empty and closed.
  const sentRef = useResetAfterSend(() => {
    setBusy(false);
    for (const key of Object.keys(picks)) onChange(key, 0);
    onClose();
  });
  /** @param {Partial<typeof form>} change */
  const set = (change) => setForm((old) => ({ ...old, ...change }));

  // MEH-3618: only days on which every picked product is made.
  const fulfilment = (rejectedSlots.size > 0 || ways.includes(form.fulfilment)) ? form.fulfilment : (ways[0] ?? form.fulfilment); // MEH-3618: a way the cart lost
  const { slots: madeSlots, limiting } = cartSlots(slotsFor(menu, fulfilment, hasAlcohol), picks, byId, now);
  // Daily stock: only days with room for every line; else the line to name.
  const { slots: openSlots, short } = stockSlots(madeSlots, menu, picks);
  // Under a product's minimum or off its step: said on its line, not sent.
  const wrongAmount = quantityMiss(picks, byId, manual) !== null;
  // MEH-4191: two pickup points or more: she picks the point first, then sees
  // only its days and times. A kept point no longer offered is dropped.
  const places = fulfilment === "pickup" ? pickupPlaces(openSlots, menu.pickup_points, cityLabel) : [];
  const place = places.some((point) => point.id === form.place) ? form.place : "";
  // MEH-4231: one place or none to choose: the sheet still says where.
  const onlyPlace = fulfilment === "pickup" && places.length === 0 ? onlyPickupPlace(openSlots, { points: menu.pickup_points, locations: producer.locations, cityLabel }) : null;
  // MEH-4207: a delivery is offered only at hours that reach her city, so a
  // business with zones or delivery days asks the city before the time.
  // The business adding an order she agreed by phone may pick any hour.
  const delivery = fulfilment === "delivery";
  const shipping = fulfilment === "shipping"; // MEH-4293: a parcel, the first dispatch day
  const byCity = delivery && !manual;
  const cityFirst = byCity && deliveryVariesByCity(producer.delivery_areas, openSlots) && !form.city.trim();
  const reachSlots = byCity ? deliverySlotsForCity(openSlots, producer.delivery_areas, form.city, now) : openSlots;
  const remaining = reachSlots.filter((open) =>
    !rejectedSlots.has(JSON.stringify([fulfilment, open.start, places.length ? open.location_id : ""])));
  const slots = places.length ? remaining.filter((open) => open.location_id === place) : remaining;
  // MEH-3216 follow-up: the times her cap per slot has filled, through the
  // same cuts (way, alcohol, the cart's days, city, place), shown as «מלא».
  // Daily stock cuts them too, so a sold-out day never reads «מלא».
  const fullMade = manual ? [] : stockSlots(cartSlots(slotsFor({ ...menu, slots: menu.full_slots ?? [] }, fulfilment, hasAlcohol), picks, byId, now).slots, menu, picks).slots;
  const fullReach = byCity ? deliverySlotsForCity(fullMade, producer.delivery_areas, form.city, now) : fullMade;
  // One open point (no chooser): only that point's full times, never another's.
  const onePoint = fulfilment === "pickup" && !places.length && openSlots.length ? openSlots[0].location_id ?? null : undefined;
  const fullSlots = places.length ? fullReach.filter((s) => s.location_id === place)
    : onePoint !== undefined ? fullReach.filter((s) => (s.location_id ?? null) === onePoint) : fullReach;
  const pickupAvailable = delivery && ways.includes("pickup") && stockSlots(
    cartSlots(slotsFor(menu, "pickup", hasAlcohol), picks, byId, now).slots, menu, picks,
  ).slots.length > 0;
  // MEH-4467: with no time to pick the order cannot be sent, so the sheet does
  // not ask for a name and a phone it has no use for (a buyer's sheet only).
  const timesOver = openSlots.length === 0 && !(delivery && rejectedSlots.size > 0 && pickupAvailable);
  const noTimes = !manual && !inert && !limiting && !short && timesOver;
  // MEH-3618: a picked slot the cart no longer allows is dropped. MEH-3658: a
  // single slot is picked for her; with more she taps one.
  // A lone open time beside full ones is hers to tap: picking it for her
  // would pin the day row to it (MEH-3216 follow-up). A parcel (MEH-4293)
  // has no hour to choose: the first dispatch day is taken for her.
  const lone = slots.length === 1 && rejectedSlots.size === 0 && (fullSlots.length === 0 || menu.time_mode === "day");
  const slot = cityFirst ? "" : slots.some((s) => s.start === form.slot) ? form.slot : lone || (shipping && slots.length) ? slots[0].start : "";
  const body = JSON.stringify(quoteBody({ producerId: producer.id, picks, fulfilment, city: form.city, free }));
  const needsCity = delivery && !form.city.trim();
  const currentAddress = normalizeDeliveryAddress({ city: form.city, address: fullAddress(form.address, form.details) });
  // MEH-4876: a gift is a delivery to someone else; on a pickup, or on an order
  // the owner adds, the ticked box counts for nothing.
  const gift = sentGift(form.gift, { away: delivery || shipping, manual });
  const canRepeat = Boolean(me) && !shipping && !gift && !practice && !asksForAWeek(menu); // MEH-3933
  const fills = placeAutoComplete(gift);
  const addressChoice = addressAccount && currentAddress && !gift
    ? JSON.stringify([addressAccount, currentAddress.city, currentAddress.address]) : "";
  const canRememberAddress = Boolean(addressChoice &&
    (currentAddress?.city !== savedAddress?.city || currentAddress?.address !== savedAddress?.address)); // guard-ok: did she change the text of her address
  // MEH-3746: the owner's preview asks no quote — the quote route refuses a
  // business whose ordering is off — and cannot send.
  // MEH-4200: inside it, the owner adding an order quotes and sends.
  const quoteBodyForRequest = needsCity || inert ? null : body;
  const request = useMemo(() => quoteBodyForRequest === null ? null : { body: quoteBodyForRequest, manual, practice, attempt }, [quoteBodyForRequest, manual, practice, attempt]);
  useQuote(request, setAnswer, setQuoteError, onStale);
  const retryQuote = () => { setQuoteError(null); setAttempt((n) => n + 1); };
  // A → B → A asks for a fresh quote, even when both A bodies are identical.
  const quote = answer?.request === request ? answer.quote : null;
  const confirmationKey = inert ? null : afterSendKey(menu, quote, manual);
  // Only a city refusal is dropped when the form moved on: another refusal
  // (a product sold out since the page loaded) still explains the change.
  const quoteError = quoteErrorAt && (!CITY_REFUSALS.has(quoteErrorAt.code) || quoteErrorAt.body === body) ? quoteErrorAt : null;
  // MEH-4231: the server said the business does not deliver to her city, or
  // that no list knows it.
  // Not for the business adding an order: she knows where she delivers.
  const cityRefused = delivery && !manual && !needsCity && CITY_REFUSALS.has(quoteError?.code);

  // Born confirmed, so a day order the owner adds needs its hour (a parcel has none).
  const asksHour = manual && menu.time_mode === "day" && !shipping;

  const submit = async (/** @type {any} */ e) => {
    e.preventDefault();
    if (inert || !slot || !quote || submitting.current || giftRefused(gift, (key) => setError(tErr(`api.${key}`)))) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const [kind, send] = manual ? SEND.owner : practice ? SEND.practice : SEND.customer; // MEH-4200
      const href = await sendOnce(
        { kind, body: orderBody({ producerId: producer.id, picks, ...form, gift, fulfilment, code: verified ? "" : form.code, slotStart: slot, handoverFrom: asksHour ? form.handover : "", pickupLocationId: place || undefined, ageDeclared: form.age, repeatWeekly: form.repeat && canRepeat, free, quote }) }, // `channel` (MEH-4575) returns with the release after 1.5.46: the 1.5.45 backend forbids unknown fields, and Vercel can go live before Railway
        (body) => send(body, locale),
      );
      if ((delivery || shipping) && addressChoice && saveChoice === addressChoice) {
        saveDeliveryAddress(addressAccount, currentAddress);
      }
      drafts.delete(producer.id);
      forgetRepeat();
      forgetGift();
      clearSavedCart(producer.id); // the cart was sent; the next visit starts empty
      if (manual) clearFreeLines(); // MEH-4518
      sentRef.current = true;
      // The code proved her phone, and the server kept it on her account:
      // re-read it so the next sheet fills it in and asks no code.
      if (me && !verified) void auth?.refreshUser?.();
      if (!manual && !practice) { markOrderSent(href); trackOrderSent(); }
      router.push(href);
    } catch (err) {
      const res = /** @type {any} */ (err)?.response;
      setError(sendFailedText(res, t));
      // MEH-3216: the price changed since the sum on the button was read.
      // Nothing was ordered; ask for the sum again and wait for her press.
      const priceChanged = res?.data?.detail?.code === "order_price_changed";
      const slotGone = res?.data?.detail?.code === "order_slot_gone" || res?.data?.detail === SLOT_GONE_DETAIL;
      if (priceChanged) retryQuote();
      if (res?.status === CONFLICT && (slotGone || priceChanged)) {
        if (slotGone) {
          const rejected = JSON.stringify([fulfilment, slot, place]);
          setRejectedSlots((old) => new Set([...old, rejected]));
          setForm((old) => old.slot === slot ? { ...old, slot: "" } : old);
        }
        // A transient menu-read failure must not close this sheet or clear
        // the basket. Keep the prior menu minus the rejected slot in that case.
        const fresh = await (manual || practice ? loadOwnerMenuPreview() : loadOrderMenu(producer.id));
        if (fresh?.producer_id === producer.id) setUpdatedMenu({ base: initialMenu, menu: fresh });
      } else if (res?.status === CONFLICT) onStale();
      // MEH-4467: «not taking orders» keeps the sheet open with its sentence;
      // a re-read would get a 404 and close the sheet with nothing said.
      if (verified && res?.status === UNPROCESSABLE) setCodeAsked(true);
      submitting.current = false;
      setBusy(false);
    }
  };

  // MEH-4231: no delivery to her city: one tap back to pickup, when offered.
  const pickWay = (/** @type {string} */ way) => {
    if (!manual) noteChosenWay(way);
    set({ fulfilment: /** @type {typeof form.fulfilment} */ (way), wayPicked: true, slot: "" });
  };
  // MEH-4876: her own city and address are not where the gift goes, and the
  // recipient's are not hers: ticking sets hers aside, clearing brings them back.
  const changeGift = (/** @type {typeof form.gift} */ next) => {
    keepGiftMark(next.on);
    set(switchGift(form, next, readUserCity()));
  };
  const toPickup = () => pickWay("pickup");
  // MEH-4821: a day order's cutoff runs from the hour still to be agreed, so
  // there is no moment to promise yet (the server's cancel_until says none too):
  // the sheet states the rule, while the day still leaves room for it.
  const hourLater = menu.time_mode === "day" && !shipping;
  const cutoff = slot ? cancelDeadline(slot, menu.cancel_cutoff_hours) : null;
  const deadline = hourLater ? null : cutoff;
  // MEH-4010: none of the times suits her. The note opens with an opener; the
  // order still needs a slot (letting it go without one is MEH-4012).
  const askOtherTime = () => {
    const opener = t("other_time_note");
    // MEH-4010: the opener goes first, and the note stays within the server's cap.
    if (!form.note.startsWith(opener)) set({ note: `${opener}${form.note}`.slice(0, NOTE_MAX) });
    setNoteAsk((n) => n + 1);
  };
  const below = belowMinimum(quoteError?.code, picks, menu);
  // Where the sum goes: the sum, or why there is none (below the minimum: by the button).
  const totals = quoteError && !cityRefused
    ? !below && <QuoteError text={quoteError.text} onRetry={retryQuote} />
    : <OrderTotals quote={quote} delivery={delivery || shipping} manual={manual} />;
  return (
    <Dialog mobileSheet onClose={onClose} labelledBy="order-sheet-title" size="lg" as="form" onSubmit={submit} closeOnBackdrop={false} className="scroll-pt-20" testId="order-sheet">
      {/* MEH-4002: a close at the top, so she need not scroll the whole form to
          leave; since 1/1/2027 the only one (MEH-4821). MEH-4004: whose order
          this is, as Wolt names the restaurant on top of the cart. */}
      <WindowHead id="order-sheet-title" title={producer?.name ? t("title_at", { name: producer.name }) : t("title")} onClose={onClose} closeLabel={t("close")} closeTestId="order-sheet-x" autofocusClose stuck className="mb-4" />
      {/* MEH-4467: the same words as the business page, so the later days explain themselves. */}
      {!manual && <OrderSheetVacation producer={producer} />}
      {/* MEH-4467: an observant business on Shabbat or a festival says so before the form is filled, not only on send. */}
      {resting && <InlineMessage tone="info" variant="box" className="mb-3 px-4 py-3" data-testid="order-sheet-resting">{tErr("api.order_resting")}</InlineMessage>}
      <OrderSheetFold count={Object.keys(picks).length} names={[...new Set(Object.keys(picks).map((key) => splitKey(key).productId))].map((id) => byId.get(id)?.name ?? "")} fold={!manual} show={wrongAmount}>
        <OrderSheetLines picks={picks} byId={byId} onChange={onChange} notes={form.lineNotes} onNote={(k, v) => set({ lineNotes: { ...form.lineNotes, [k]: v } })} />
      </OrderSheetFold>
      {!below && <OrderMinimum picks={picks} menu={menu} manual={manual} />}
      <OrderPairs onAdd={onChange} products={pairsFor(picks, byId, { menu, slots: timesLeft({ cityFirst, place, open: openSlots, reach: remaining }), slot, shipping, manual, now })} />
      {!manual && <OrderSheetAllergy producer={producer} />}
      {manual && <FreeLines lines={free} products={menu.products} picks={picks} onChange={onChange} />}
      <div className="space-y-4 mt-4">
        {!manual && productCount(picks) > 1 && <OrderSheetRunsOut value={form.runsOut} onChange={(runsOut) => set({ runsOut })} />}
        <WayChoice ways={ways} value={fulfilment} onChange={pickWay} />
        {onlyPlace && <p className="text-sm text-text" data-testid="order-sheet-pickup-place">{t("pickup_place", { place: onlyPlace })}</p>}
        {(delivery || shipping) && (
          <>
            {!manual && <OrderSheetGift gift={form.gift} onChange={changeGift} />}
            {savedAddress && !gift && (
              <div className="flex flex-wrap items-center gap-x-2">
                <Button size="sm" variant="outlined" type="button" busy={busy}
                  onClick={() => { set({ ...savedAddress, details: "", slot: "" }); setSaveChoice(""); }}
                  data-testid="order-sheet-use-saved-address">{t("use_saved_address", { place: addressLine(savedAddress.address, savedAddress.city) })}</Button>
                <Button size="sm" variant="text" type="button" busy={busy}
                  data-testid="order-sheet-remove-saved-address"
                  onClick={() => {
                    const removed = forgetSavedDeliveryAddress(addressAccount);
                    setRemoveAddressError(!removed);
                  }}>{t("remove_saved_address")}</Button>
              </div>
            )}
            {removeAddressError && savedAddress && !gift && <InlineMessage>{t("remove_saved_address_failed")}</InlineMessage>}
            <CitySearch id="order-delivery-city" label={t("city")} labelVisible required nativeRequired value={form.city} onChange={(city) => { setSaveChoice(""); set({ city, slot: "" }); }} autoComplete={fills.city} data-testid="order-sheet-city" aria-describedby={cityFirst ? "order-delivery-city-first" : undefined} />
            {/* MEH-4467: said under the field it asks for. */}
            {cityFirst && !limiting && !short && openSlots.length > 0 && <p id="order-delivery-city-first" className="text-sm text-fg-muted" data-testid="order-sheet-city-first">{t("city_first")}</p>}
            <OrderAddressFields address={form.address} details={form.details} autoComplete={fills.address} testId="order-sheet-address" parcel={shipping} describedBy={shipping ? undefined : "order-delivery-city-only"}
              onAddress={(address) => { setSaveChoice(""); set({ address, slot: "" }); }} onDetails={(details) => { setSaveChoice(""); set({ details }); }}>
              {/* MEH-4293: a parcel's fee is the same everywhere, so the per-city note is a delivery's only. */}
              {!shipping && <p id="order-delivery-city-only" className="text-sm text-fg-muted">{t("delivery_city_only")}</p>}
            </OrderAddressFields>
            {canRememberAddress && (
              <Checkbox disabled={busy} checked={saveChoice === addressChoice} className="text-sm text-fg-muted"
                onChange={(event) => setSaveChoice(event.target.checked ? addressChoice : "")}
                data-testid="order-sheet-save-address">
                {t("save_address_for_later")}
              </Checkbox>
            )}
          </>
        )}
        {limiting ? (
          <OrderSheetDayConflict product={limiting} onRemove={() => removeFromCart(limiting.id, { picks, onChange, onClose: closeWhenEmpty })} />
        ) : short ? (
          <div className="space-y-2">
            <InlineMessage tone="info">
              <span data-testid="order-sheet-stock-short">{stockShortText(short, byId, t)}</span>
            </InlineMessage>
            <Button type="button" variant="outlined" size="sm" onClick={() => removeShort(short, { picks, onChange, onClose: closeWhenEmpty })} data-testid="order-sheet-stock-remove">
              {t("day_conflict_remove", { name: shortName(short, byId) })}
            </Button>
          </div>
        ) : timesOver ? (
          <>
            <NoOpenTimes producer={producer} allFull={fullMade.length > 0} />
            {noTimes && totals}
            {!manual && !inert && !practice && <PrimaryContactButton producer={producer} />}
          </>
        ) : cityRefused ? (
          // MEH-4231: said where she typed the city, in place of times that
          // cannot reach it, with the cities it does reach and pickup.
          <div data-testid="order-sheet-city-refused">
            <InlineMessage tone="error">{quoteError?.text}</InlineMessage>
            <NoDeliveryHelp cities={servedCities(producer.delivery_areas)} canPickup={ways.includes("pickup")} onPickup={toPickup} />
          </div>
        ) : cityFirst ? null : remaining.length === 0 ? (
          <>
            <InlineMessage tone="info"><span data-testid="order-sheet-no-city-slots">{t(delivery ? "no_city_slots" : "no_slots")}</span></InlineMessage>
            <NoDeliveryHelp cities={[]} canPickup={pickupAvailable} onPickup={toPickup} />
          </>
        ) : (
          <>
            <PlaceChoice places={places} value={place} onChange={(id) => set({ place: id, slot: "" })} />
            {shipping ? (
              <ShippingDay slot={slot} terms={menu.shipping} />
            ) : (places.length === 0 || place) && (
              <SlotChoice key={`${fulfilment}:${place}`} slots={slots} value={slot} onChange={(start) => set({ slot: start })} onOtherTime={askOtherTime} dayOnly={menu.time_mode === "day"} full={fullSlots} producerId={manual || inert || practice ? undefined : producer.id} />
            )}
            {asksHour && <TimeOfDaySelect label={t("handover_time")} value={form.handover} onChange={(handover) => set({ handover })} optional required testId="order-sheet-handover-time" />}
          </>
        )}
        {!noTimes && <>
        <OrderByLine slot={slot} leadHours={menu.lead_time_hours ?? 0} closesAt={slotCutoffs(slots.find((s) => s.start === slot), producer, form.city, manual)} />
        {!manual && <CancelPassed deadline={deadline} />}
        <GiftPayer gift={gift} />
        <GuestLine manual={manual} preview={inert || practice} auth={auth} />
        <NameField value={form.name} onChange={(name) => set({ name })} />
        <OrderSheetPhone producerId={producer.id} phone={form.phone} code={form.code} verified={verified} onChange={set} />
        {/* MEH-4232: whoever hands the order over may be someone else; the line says so.
            Beside the details it is about, in view: section 11 of the privacy law asks for
            a notice that accompanies the request for them (MEH-4821). */}
        {!manual && <CollectionNotice message={t("privacy_line")} linkLabel={tPrivacy("privacy_link")} testId="order-sheet-privacy" className="!mt-1" />}
        <NoteField value={form.note} onChange={(note) => set({ note })} ask={noteAsk} />
        {/* MEH-4293: a parcel is not repeated weekly nor an order from a
            business that asks for a week's notice (the server refuses both).
            A practice order is one order, so it has no «every week» either.
            Kept mounted, drawing nothing, so the offer is counted once per form. */}
        <OrderSheetRepeat slot={slot} dayOnly={menu.time_mode === "day"} checked={form.repeat} signedIn={canRepeat} onChange={(repeat) => { if (!repeat) forgetRepeat(); set({ repeat }); }} />
        {!inert && !manual && !practice && <OrderSheetCartReminder carts={[{ producerId: producer.id, picks }]} place="order_sheet" />}
        {hasAlcohol && (
          <Checkbox
            className="flex items-start gap-2 text-sm text-text"
            required
            checked={form.age}
            onChange={(e) => set({ age: e.target.checked })}
            data-testid="order-sheet-age"
          >
            {t("age")}
          </Checkbox>
        )}
        </>}
      </div>
      {/* Not for a gift: its own block says who gets it and how. */}
      {!cityRefused && !gift && <OrderRecap slot={slots.find((open) => open.start === slot)} way={fulfilment} dayOnly={menu.time_mode === "day"} place={fulfilment === "pickup" ? places.find((point) => point.id === place)?.text ?? onlyPlace ?? "" : ""} />}
      {!noTimes && totals}
      {/* Refund, hand-over and seller lines are about an order that can be sent. */}
      {!noTimes && <Disclosures producer={producer} menu={menu} deadline={deadline} ruleUntil={hourLater ? cutoff : null} locale={locale} t={t} manual={manual} />}
      <SendError text={error} pricing={!quote && !quoteError} />
      {/* MEH-4002: «שליחת הבקשה · סכום» sticks to the bottom of the sheet,
          except on a short (sideways) screen — see DialogFooter. */}
      {!noTimes && <DialogFooter testId="order-sheet-footer">
        {/* MEH-4882: «נשלח לכם הודעה» is not true of a practice order. */}
        {!practice && confirmationKey && (confirmationKey === "auto_after_send"
          ? <AutoConfirmNote title={t("auto_title")} body={afterSendText(confirmationKey, producer, t)} />
          : <AfterSend text={afterSendText(confirmationKey, producer, t)} />)}
        <BelowMinimum below={below} />
        {/* Wraps when the text is enlarged (MEH-4467). */}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={inert || resting || busy || !slot || !quote || wrongAmount} data-testid="order-sheet-send" className="flex-[999_1_10rem]">
            {busy && <><ButtonSpinner /><SlowLoadingWatch kind="action" /></>}
            {inert ? t("preview_send") : practice ? t("practice_send") : <SendLabel text={sendLabel(quote, t, manual)} />}
          </Button>
        </div>
        <SendHint dayOnly={menu.time_mode === "day"} explained={inert || resting || busy || Boolean(limiting || short || (quoteError && (quoteError.text || cityRefused))) || openSlots.length === 0 || (!cityFirst && reachSlots.length === 0)} slot={slot} quote={quote} needsCity={needsCity} needsPlace={places.length > 0 && !place} wrongAmount={wrongAmount} quoteFailed={Boolean(quoteError)} />
      </DialogFooter>}
    </Dialog>
  );
}

/** @typedef {{ body: string, manual: boolean, practice?: boolean, attempt?: number }} QuoteRequest */

/**
 * The quote for `body` (null: nothing to ask yet, e.g. a delivery with no
 * city). A 409 may mean a pick sold out since the page loaded, so the menu is
 * read again; the picks then drop it and the body changes.
 */
function useQuote(request, setAnswer, setError, onStale) {
  useEffect(() => {
    if (!request) return undefined;
    const { body, manual, practice } = request;
    let live = true;
    const timer = setTimeout(() => {
      quoteOrder(JSON.parse(body), manual, practice)
        .then((quote) => { if (live) { setAnswer({ request, quote }); setError(null); } })
        .catch((err) => {
          if (!live) return;
          const detail = err?.response?.data?.detail;
          setError({ text: detailToMessage(detail), code: typeof detail?.code === "string" ? detail.code : null, body });
          if (err?.response?.status === CONFLICT) onStale();
        });
    }, QUOTE_DELAY_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [request, setAnswer, setError, onStale]);
}

/** Who confirms the order, said before the buyer sends. A business that
 * confirms by itself (menu.auto_confirm) still confirms a weighed order by
 * hand, as the create path does (product_order_create._may_auto_confirm).
 * Until the current request is priced, neither message is known to apply. */
function afterSendKey(menu, quote, manual) {
  if (manual) return "manual_after_send";
  if (!menu.auto_confirm || quote?.has_estimate === true) return "after_send";
  return quote?.has_estimate === false ? "auto_after_send" : null;
}

/** MEH-4864: «לא משלמים עכשיו.» opens the line, so a hesitating buyer reads by
 * the button that sending is not paying. Not for a business that takes payment
 * ahead: its page says «משלמים מראש, עם ההזמנה», and an order it confirms by
 * itself asks for the money right after. Not when the owner adds the order. */
function afterSendText(key, producer, t) {
  if (key === "manual_after_send") return t(key);
  const paidAhead = PREPAY_TIMINGS.includes(producer?.payment_info?.timing);
  return [!paidAhead && t("not_paying_now"), t(key)].filter(Boolean).join(" ");
}

function AfterSend({ text }) {
  return text ? <p className="mb-2 text-xs text-fg-muted" data-testid="order-sheet-after-send">{text}</p> : null;
}

/** «שליחת הבקשה · 56 ₪» once the server priced what is on the form (MEH-3658).
 * MEH-4200: «הוספת ההזמנה · 56 ₪» when the owner adds it herself. */
function sendLabel(quote, t, manual) {
  if (!quote) return t(manual ? "manual_send" : "send");
  const key = quote.has_estimate
    ? (manual ? "manual_send_total_estimate" : "send_total_estimate")
    : (manual ? "manual_send_total" : "send_total");
  return t(key, { total: shekelsText(quote.total_agorot) });
}

/** The words and the sum: two lines when they don't fit on one, with no dot
 * left hanging at the end of the first. A screen reader still hears both.
 * @param {{ text: string }} props */
function SendLabel({ text }) {
  const [words, sum] = text.split(" · ");
  // A layer of its own: without it Safari on an iPhone kept the old drawing when
  // the sum arrived, and the button read «חת הבקשה 5!» (MEH-4467).
  return (
    <span className="flex flex-wrap items-center justify-center gap-x-3 will-change-transform" data-testid="order-sheet-send-label">
      <span>{words}</span>
      {sum && <span className="sr-only"> · </span>}
      {sum && <span className="whitespace-nowrap">{sum}</span>}
    </span>
  );
}

/** The chosen time is too close to cancel on the site: said right under it.
 * @param {{ deadline: string | null }} props */
function CancelPassed({ deadline }) {
  const t = useTranslations("producer.detail.order_sheet");
  const now = useNow();
  if (!deadline || !cancelPassed(deadline, now.getTime())) return null;
  return <p className="text-sm text-text" data-testid="order-sheet-cancel-passed">{t("cancel_passed_line")}</p>;
}

function Disclosures({ producer, menu, deadline, ruleUntil, locale, t, manual }) {
  const now = useNow();
  const methods = producer?.payment_info?.methods ?? [];
  const payment = usePaymentText(methods, t);
  const passed = deadline ? cancelPassed(deadline, now.getTime()) : false;
  const until = ruleUntil && !cancelPassed(ruleUntil, now.getTime())
    ? t("cancel_before_line", { hours: menu.cancel_cutoff_hours })
    : deadline && !passed ? t("cancel_line", { cutoff: `${dayLabel(deadline, locale)}, ${hhmm(deadline)}` }) : "";
  // MEH-3658: payment and cancel share one line; the seller and «not a party»
  // share the other. Both are what distance selling asks for (MEH-3216) —
  // shorter wording, nothing hidden behind a tap.
  const terms = [payment, until].filter(Boolean).join(" ");
  const loadSeller = useOwnerOrderMenu() ? null : () => loadOrderSeller(menu.producer_id);
  const tDeal = useTranslations("directory.not_a_party");
  const deal = (
    <>
      {producer?.name ? tDeal("named", { name: producer.name }) : tDeal("unnamed")}
      {!manual && <>{" "}<span data-testid="order-sheet-site-terms">{t.rich("site_terms", { terms: (/** @type {import("react").ReactNode} */ chunks) => <Link prefetch={false} href="/terms" target="_blank" aria-describedby={NEW_WINDOW_ID} className="text-primary text-link">{chunks}</Link> })}</span></>}
    </>
  );
  return (
    <div className="mt-4 space-y-1 text-xs text-fg-muted" data-testid="order-sheet-disclosures">
      {/* MEH-4821 (Sapir 1/1/2027: too much text, nothing understood): in view is
          what she decides by: until when she can cancel, that fresh food is not
          returned, and who sells. The rest is one tap away, under a label that
          names it. Not for an owner adding an order by hand: she is not the buyer. */}
      {(terms || !manual) && (
        <p>
          {terms && <span data-testid="order-sheet-terms">{terms}</span>}{" "}
          {!manual && <span data-testid="order-sheet-fresh">{t("fresh_line")}</span>}
        </p>
      )}
      {/* MEH-3216: the seller's identity before the order, as distance selling requires.
          The street address on the shop stays private (MEH-829): the city, and an address
          only if the owner typed one for these details (MEH-4467). «Not a party» stays in
          view (MEH-4008). MEH-4467: the number can be her ID number, so a buyer's page asks
          for it only on that tap. The owner's own screens have it in the menu, empty until
          she types one (MEH-3763). */}
      <SellerDetails
        key={menu.producer_id}
        intro={deal}
        label={manual ? undefined : t("fine_print")}
        name={producer?.name ?? ""}
        number={menu.business_id_number}
        city={producer?.city}
        address={menu.seller_address}
        load={loadSeller}
      >
        {!manual && (
          <>
            <p data-testid="order-sheet-refund">{t("refund_line")}</p>
            <p data-testid="order-sheet-wrong-item">{t("wrong_item_line")}</p>
            <p data-testid="order-sheet-receipt">{t("receipt_line")}</p>
          </>
        )}
      </SellerDetails>
    </div>
  );
}

function usePaymentText(methods, t) {
  const tm = useTranslations("whatsapp.question_chips.payment_methods");
  return methods.length > 0 ? t("payment_line", { methods: methods.map((m) => tm(m)).join(", ") }) : "";
}
