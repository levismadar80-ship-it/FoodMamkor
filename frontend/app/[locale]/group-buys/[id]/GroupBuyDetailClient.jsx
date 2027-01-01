// @ts-check
"use client";

import { distinctFrom } from "@/lib/distinct-text";
import CollectionNotice from "@/components/CollectionNotice";
import SeedBurst from "@/components/brand/SeedBurst";
import { useEffect, useRef, useState } from "react";
import * as Sentry from "@/lib/sentry-capture";
import Breadcrumb from "@/components/Breadcrumb";
import BackLink from "@/components/ui/BackLink";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import { CalendarBlank, MagnifyingGlass, MapPin, Clock, Storefront, Truck, ShareNetwork, Check, UsersThree } from "@phosphor-icons/react";
import EntityCover from "@/components/EntityCover";
import EntityHead from "@/components/business/EntityHead";
import EntityTicket, { TicketFact, TicketFacts, TicketNotices, TicketStub } from "@/components/business/EntityTicket";
import DotFacts from "@/components/ui/DotFacts";
import { isDefaultLocale } from "@/i18n/languages";
import { scrollBehavior } from "@/lib/reduced-motion";
import { useTranslations, useLocale } from "next-intl";
import { groupBuyPrepay, payLineKey } from "@/lib/payment-info";
import { formatGroupBuyDeadline } from "@/lib/group-buy-deadline";
import { useAuth } from "@/lib/auth-context";
import { detailToMessage, settleFailedLoad } from "@/lib/errors";
import { FailedOrGone } from "@/components/LoadFailedPage";
import { showToast } from "@/lib/toast";
// MEH-1140: canonical shekel format ("35₪") — one owner in lib/utils.
import { isolate } from "@/lib/bidi";
import { formatPrice } from "@/lib/utils";
import { groupBuyDiscountPct, groupBuyGoalReached, groupBuyJoined, groupBuySpotsLeft } from "@/lib/group-buy-progress"; // MEH-2544 · MEH-3588
import { GroupBuyProgressMark, SEEDS_BESIDE_TEXT } from "@/app/[locale]/producer/[id]/components/ProducerActivities"; // MEH-2827 PR 7: one mark, card + page
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import InlineMessage from "@/components/ui/InlineMessage";
import SHARED from "@/lib/server-form-constants.json";
import api from "@/lib/api";
import { GroupBuyProducerDeliverySchema } from "@/lib/api-responses-business";
import { SkeletonDetail } from "@/components/Skeleton";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import { shareOrCopyText } from "@/lib/share-link";
import SectionHeading from "@/components/ui/SectionHeading";
import HubFaqLink from "@/components/HubFaqLink"; // MEH-3949
import { isGroupBuyFull, isGroupBuyLive } from "@/lib/group-buy-join";
import DirectoryDisclaimer from "@/components/DirectoryDisclaimer";
import SellerDetails from "@/components/public/SellerDetails"; // MEH-4467
import { loadGroupBuySeller } from "@/lib/seller-details";
import LoginPromptModal from "@/components/LoginPromptModal";
import StruckPrice from "@/components/ui/StruckPrice";
// MEH-3597: the offer-page blocks shared with the rescue bag page.
import WhereSection from "@/components/offer-detail/WhereSection";
import HowSteps from "@/components/offer-detail/HowSteps";
import AllergenSection from "@/components/offer-detail/AllergenSection"; // MEH-3610
import MoreFromBusiness from "@/components/offer-detail/MoreFromBusiness";
import GroupBuyListRow from "@/components/group-buy/GroupBuyListRow";
import useMoreFromBusiness from "@/lib/use-more-from-business";
import ReportButton from "@/components/ReportButton"; // MEH-4182
import { cancelUntilText, pickupWindowText } from "@/lib/group-buy-pickup"; // MEH-3597 · MEH-3610
// MEH-3592: the join card's member / waitlist / line-total parts.
import GroupBuyMemberPanel from "@/components/group-buy/GroupBuyMemberPanel";
import GroupBuyWaitlistPanel from "@/components/group-buy/GroupBuyWaitlistPanel";
import GroupBuyJoinError, { joinErrorKind } from "@/components/group-buy/GroupBuyJoinError";
import GroupBuyJoinAction from "@/components/group-buy/GroupBuyJoinAction"; // MEH-4821
import GroupBuyLineTotal, { groupBuyLine } from "@/components/group-buy/GroupBuyLineTotal";
import GroupBuyPriceTiers from "@/components/group-buy/GroupBuyPriceTiers";
import GroupBuyBulkOffer from "@/components/group-buy/GroupBuyBulkOffer"; // MEH-4446
import { useNow } from "@/lib/use-israel-today";
import { clearMyOrdersNavGate } from "@/lib/my-orders-nav-cache"; // MEH-3698
import { coordsNavLinks } from "@/lib/nav-links";
import { pickupPointLine } from "@/lib/pickup-point-name";
import { ownsBusiness } from "@/lib/own-business"; // MEH-3691

/** The business's groups that can still be joined. @param {string} businessId */
const readOpenGroups = (businessId) => api.get("/group-buys", { params: { producer_id: businessId } }).then((r) => r.data);

// MEH-975: schema bounds for GroupBuyCommitRequest.quantity
// (backend/app/schemas/schemas.py:1602 — int, ge=1, le=100). Clamp the
// number input to these before POST so a cleared field (Number("")===0)
// or an over-cap value never produces a 422 (which renders an array detail
// and crashed the tree — React #31).
const QTY_MIN = 1;
import OffNotice from "@/components/ui/OffNotice";
import { useCityLabel } from "@/lib/place-names-context";
import { hebrewLang } from "@/lib/hebrew-lang";
import { SIDE_CARD_STICKY } from "@/components/ui/side-card";
const QTY_MAX = 100;

function clampQuantity(value) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return QTY_MIN;
  return Math.min(QTY_MAX, Math.max(QTY_MIN, n));
}

// MEH-3130: a guest's chosen quantity survives the trip to /login and back
// (the «כניסה להצטרפות» button), as the review row keeps a tapped star.
const QTY_DRAFT_KEY = (gbId) => `group_buy_draft_qty_${gbId}`;

function saveDraftQuantity(gbId, value) {
  try {
    sessionStorage.setItem(QTY_DRAFT_KEY(gbId), String(clampQuantity(value)));
  } catch { /* full quota: the typed quantity is not kept if she leaves the page */ }
}

/** Read the kept quantity; null when none (or storage is blocked). Pure. */
function peekDraftQuantity(gbId) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- restores a draft the visitor typed on this page earlier; the field it fills is already on screen
    const raw = sessionStorage.getItem(QTY_DRAFT_KEY(gbId));
    return raw === null ? null : clampQuantity(raw);
  } catch { /* cannot read: no earlier quantity to restore */ }
  return null;
}

// MEH-4467: the note to the business takes the same trip as the quantity.
const NOTE_MAX = SHARED.field_max.GroupBuyCommitRequest.note;
const NOTE_DRAFT_KEY = (gbId) => `group_buy_draft_note_${gbId}`;

function saveDraftNote(gbId, value) {
  try {
    sessionStorage.setItem(NOTE_DRAFT_KEY(gbId), value.slice(0, NOTE_MAX));
  } catch { /* full quota: the typed note is not kept if she leaves the page */ }
}

/** @returns {string} */
function peekDraftNote(gbId) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- restores a draft the visitor typed on this page earlier; the field it fills is already on screen
    return sessionStorage.getItem(NOTE_DRAFT_KEY(gbId)) ?? "";
  } catch { /* cannot read: no earlier note to restore */ }
  return "";
}

function clearDrafts(gbId) {
  try {
    sessionStorage.removeItem(QTY_DRAFT_KEY(gbId));
    sessionStorage.removeItem(NOTE_DRAFT_KEY(gbId));
  } catch { /* cannot remove: a stale draft may refill the field once */ }
}

/** @param {any} gb No pickup at all, so no pickup code either. */
const broughtOnly = (gb) => Boolean(gb.delivery_note) && !gb.pickup_note && !gb.fulfillment_note;

/**
 * MEH-4847: where and when to collect, out of the component so it stays
 * readable (sonarjs/cognitive-complexity). Pure: the same group, business and
 * translations give the same rows, map and pickup time as when this sat inline.
 * @param {any} gb
 * @param {any} producer
 * @param {{ t: (key: string) => string, locale: string, cityLabel: (city: any) => string }} ctx
 */
function groupBuyWhere(gb, producer, { t, locale, cityLabel }) {
  // MEH-2621 split (UI): pickup / delivery as two answers; old groups carry only the
  // pre-split fulfillment_note.
  const hasSplitNotes = Boolean(gb.pickup_note || gb.delivery_note);
  // MEH-3597: rows + map for WhereSection. The map pins the business's own
  // locations (as on its page) unless the group is delivery-only.
  const whereRows = hasSplitNotes
    ? [
        ["pickup", MapPin, gb.pickup_note],
        ["delivery", Truck, gb.delivery_note],
      ]
        .filter(([, , note]) => note)
        .map(([kind, Icon, note]) => ({ key: kind, Icon, label: t(`${kind}_label`), text: note, testId: `group-buy-${kind}-note` }))
    : gb.fulfillment_note
      ? [{ key: "note", Icon: MapPin, text: gb.fulfillment_note, testId: "group-buy-fulfillment-note" }]
      : [];
  // MEH-3597: the structured pickup window leads the rows, as the bag's hours do.
  // A delivery-only group shows no pickup time, even if one was saved (review, MEH-3597).
  const deliveryOnly = broughtOnly(gb);
  const pickupWhen = deliveryOnly ? null : pickupWindowText(gb.pickup_starts_at, gb.pickup_ends_at, locale);
  // MEH-3610: the time moved under the title (as the bag's); the branch, when
  // the business chose one, leads the rows and is the one pin on the map.
  const place = deliveryOnly ? null : gb.pickup_location;
  // MEH-4467: the city is left out when the branch's own name says it.
  const placeText = place && pickupPointLine(place, cityLabel);
  if (placeText) whereRows.unshift({ key: "place", Icon: Storefront, label: t("pickup_place_label"), text: placeText, testId: "group-buy-pickup-place" });
  const placePin = place && typeof place.lat === "number" && typeof place.lng === "number";
  const whereMap = placePin
    ? { lat: place.lat, lng: place.lng, name: place.label || gb.producer_name || "" }
    : producer && typeof producer.lat === "number" && typeof producer.lng === "number" && !deliveryOnly
      ? { lat: producer.lat, lng: producer.lng, name: producer.name, locations: producer.locations, producer }
      : null;
  // What her own card repeats after she joined (GroupBuyMemberPanel).
  const pickup = deliveryOnly ? null : {
    when: pickupWhen,
    address: placeText || gb.pickup_note || null,
    links: placePin ? coordsNavLinks(place.lat, place.lng) : null,
  };
  return { whereRows, whereMap, pickupWhen, pickup };
}

/**
 * MEH-4100: `initialGroupBuy` is the page's own server fetch (page.js), so the
 * heading and the prices are in the server HTML, as on the event page. It was
 * asked for without a user; the read below fills in the visitor's own part.
 * @param {{ id: string, initialGroupBuy?: any, initialProducer?: any }} props
 */
export default function GroupBuyDetailClient({ id, initialGroupBuy = null, initialProducer = null }) {
  const now = useNow(); // MEH-3987: never the clock in a component body
  const t = useTranslations("group_buys.detail");
  const cityLabel = useCityLabel();
  // MEH-848: shared generic error copy (collapsed from group_buys.detail.errors.generic).
  const tError = useTranslations("error");
  const tCommon = useTranslations("common");
  const tTicket = useTranslations("ticket");
  const tPrivacyLink = useTranslations("auth.register.consumer.terms");
  // MEH-2827 PR 7: the price-tile labels the owner's form already uses, and
  // the site-wide «שתפו» + copied toast — no new copy.
  const tForm = useTranslations("group_buys.dashboard.form");
  const tShare = useTranslations("share");
  const tSharePage = useTranslations("share_page");
  // MEH-2857: the breadcrumb's middle crumb is the group-buys list's own
  // heading, so no new copy («בית» comes from Breadcrumb, MEH-3080).
  const tList = useTranslations("group_buys.list");
  const tMeta = useTranslations("home.whats_on.type");
  const locale = useLocale();
  const { user, loading: authLoading } = useAuth();
  const [gb, setGb] = useState(initialGroupBuy);
  const [loading, setLoading] = useState(!initialGroupBuy);
  const [failed, setFailed] = useState(false);
  // True once the browser's own read, with the visitor's sign-in, has ended.
  const [readAsVisitor, setReadAsVisitor] = useState(false);
  // A string while typing, clamped back to a number on blur.
  const [quantity, setQuantity] = useState(/** @type {number | string} */ (1));
  const [note, setNote] = useState("");
  // MEH-3130: once signed in, the quantity typed as a guest comes back. Read
  // during render, once per (user, group) — the user only exists on the
  // client, so the server HTML never reads storage (MEH-4467: no setState in
  // an effect). The stored copy is cleared after commit, below.
  const draftKey = user ? `${user.id}|${id}` : null;
  const [draftReadFor, setDraftReadFor] = useState(/** @type {string | null} */ (null));
  if (draftKey === null && draftReadFor !== null) setDraftReadFor(null); // signed out: read again at the next sign-in
  if (draftKey !== null && draftReadFor !== draftKey) {
    setDraftReadFor(draftKey);
    const kept = peekDraftQuantity(id);
    if (kept) setQuantity(kept);
    const keptNote = peekDraftNote(id);
    if (keptNote) setNote(keptNote);
  }
  useEffect(() => {
    if (draftReadFor !== null) clearDrafts(id);
  }, [draftReadFor, id]);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  // MEH-1250: destructive cancel-commitment confirm dialog (replaces native confirm()).
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  // MEH-3679: a guest's «כניסה להצטרפות» opens the shared sign-in window
  // (Google inside, MEH-3661) instead of leaving for /login. A Google sign-in
  // there joins by itself; «היכנסו» still goes to /login and back.
  const [showLoginModal, setShowLoginModal] = useState(false);
  // State, not a ref: the sign-in can set the user before or after
  // onSignedIn runs (auth-context replays a pending action in between), and
  // the effect below must see both, in either order. The ref guards one send.
  const [joinPending, setJoinPending] = useState(false);
  const [justJoined, setJustJoined] = useState(false);
  const joinSent = useRef(false);
  const formRef = useRef(/** @type {HTMLFormElement | null} */ (null));
  const ticketRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const commitRef = useRef(/** @type {null | (() => Promise<void>)} */ (null));
  const [error, setError] = useState("");
  const [errorKind, setErrorKind] = useState(/** @type {import("@/components/group-buy/GroupBuyJoinError").JoinErrorKind} */ (null));
  // MEH-2453: the business's public row, for the map's pin. Null until fetched
  // and valid; on any failure the map simply stays away. (The
  // «מאת {name}» link to its page is MEH-2472's and needs no fetch.)
  // MEH-3023: stored with the id it was fetched for, and read only while that
  // id is still the group's — so the render that shows another group can never
  // carry the previous business's map, whenever the effect below runs.
  // Seeded from the server's read (page.js), so the pickup map is drawn in
  // the first frame and nothing below it moves (CLS on #8046, 27/12).
  const [producerEntry, setProducerEntry] = useState(() => {
    const seedId = initialGroupBuy?.producer_id;
    const parsed = seedId && initialProducer ? GroupBuyProducerDeliverySchema.safeParse(initialProducer) : null;
    return parsed?.success ? { id: seedId, data: parsed.data } : null;
  });
  const seededProducerId = useRef(producerEntry?.id ?? null);

  // MEH-4467: a promise chain, so every setState runs in a callback after the
  // answer, never synchronously in the effect that starts the read.
  // Once the server said «gone», a later 30-second read that merely fails does
  // not turn it back into «did not load».
  const goneRef = useRef(false);
  const load = () =>
    api
      .get(`/group-buys/${id}`)
      .then(
        (r) => {
          goneRef.current = false;
          setGb(r.data);
          setFailed(false);
          setReadAsVisitor(true);
        },
        // A failed refresh never blanks a page the server already drew, unless
        // the answer is that the group is no longer public. A read that failed
        // also says nothing about whether she joined, so the buttons keep
        // waiting for the next refresh.
        (error_) => {
          settleFailedLoad(error_, {
            onGone: () => {
              goneRef.current = true;
              setGb(null);
              setFailed(false);
            },
            onFailed: () => setFailed(!goneRef.current),
          });
        },
      )
      .finally(() => setLoading(false));
  const retry = () => {
    setFailed(false);
    setLoading(true);
    load();
  };

  useEffect(() => {
    load();
    const interval = setInterval(load, 30000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one read and one 30 s poll per group buy; load is a new function each render
  }, [id]);

  // MEH-2453: once per business, not on the 30-second refresh above — a
  // business does not move while someone reads the page.
  const producerId = gb?.producer_id;
  const producer = producerEntry && producerEntry.id === producerId ? producerEntry.data : null;
  const moreGroups = useMoreFromBusiness(producerId, id, readOpenGroups);
  useEffect(() => {
    // The entry carries its business id and `producer` above reads it only
    // for this group's business: if this instance is reused for another
    // group, the previous link and map never sit beside the new group.
    if (!producerId) return undefined;
    // The server already read this business: no second read.
    if (seededProducerId.current === producerId) return undefined;
    let alive = true;
    api
      .get(`/producers/${producerId}`)
      .then((r) => {
        const parsed = GroupBuyProducerDeliverySchema.safeParse(r.data);
        // MEH-2491: the map hiding is the right fallback, but a payload
        // the schema refuses is a contract drift someone should hear about.
        if (alive && !parsed.success) {
          Sentry.captureMessage("Group-buy business delivery payload failed schema validation", {
            level: "warning",
            extra: { producerId, issues: parsed.error.issues },
          });
        }
        if (alive) setProducerEntry(parsed.success ? { id: producerId, data: parsed.data } : null);
      })
      .catch(() => {
        if (alive) setProducerEntry(null);
      });
    return () => {
      alive = false;
    };
  }, [producerId]);

  // MEH-3679: the join the guest asked for, sent once the Google sign-in in
  // the window has set the user. In a microtask, not in the effect body.
  useEffect(() => {
    if (!user || !joinPending) return;
    Promise.resolve().then(() => {
      if (joinSent.current) return;
      joinSent.current = true;
      setJoinPending(false);
      commitRef.current?.();
    });
  }, [user, joinPending]);

  const handleCommit = async (e) => {
    e.preventDefault();
    if (!user) {
      // MEH-2982: the quantity survives the trip to /login and back.
      saveDraftQuantity(id, quantity);
      saveDraftNote(id, note);
      setShowLoginModal(true);
      return;
    }
    await commit();
  };

  const commit = async () => {
    setError("");
    setSubmitting(true);
    try {
      // MEH-975: send a schema-valid quantity (1–100) regardless of input state.
      // MEH-1651: no phone in the payload — the field is no longer collected.
      await api.post(`/group-buys/${id}/commit`, {
        quantity: clampQuantity(quantity),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setNote("");
      clearMyOrdersNavGate(); // MEH-3698: «ההזמנות שלי» now has something
      setJustJoined(true);
      await load();
    } catch (err) {
      // MEH-975: route through detailToMessage so a 422 `detail` ARRAY never
      // renders as a React child (React #31). Falls back to generic Hebrew copy.
      setError(detailToMessage(err.response?.data?.detail) || tError("generic"));
      setErrorKind(joinErrorKind(err));
      // MEH-3679: a join sent right after sign-in ran on the guest's copy of
      // the group (e.g. she had already joined); show the real state.
      load();
    } finally {
      setSubmitting(false);
    }
  };

  // Refreshed in an effect, not during render (react-hooks/refs).
  useEffect(() => {
    commitRef.current = commit;
  });

  // MEH-2199 → MEH-3096: the keyboard layer (Tab trap, Escape closes and
  // never confirms, focus back to the trigger) lives in ui/Dialog.

  // MEH-1250: open the confirm modal instead of the native window.confirm().
  const handleCancel = () => {
    setConfirmCancelOpen(true);
  };

  const doCancel = async () => {
    setConfirmCancelOpen(false);
    setError("");
    setCancelling(true);
    try {
      await api.delete(`/group-buys/${id}/commit`);
      clearMyOrdersNavGate(); // MEH-3698: that may have been her only item
      await load();
      showToast.success(t("toast_cancelled")); // MEH-1446
    } catch (err) {
      // MEH-975: same array-detail crash guard as handleCommit.
      setError(detailToMessage(err.response?.data?.detail) || t("errors.cancel_failed"));
    } finally {
      setCancelling(false);
    }
  };

  // Until it is known who is looking and whether she already joined, the join
  // button waits: a member's tap must not be sent as a second join.
  const settling = authLoading || Boolean(user && !readAsVisitor);

  if (loading || (authLoading && !gb)) {
    return (
      <SkeletonDetail hero={false} width="max-w-7xl" label={t("loading")} />
    );
  }

  // Only while there is nothing to show: a 30-second refresh that failed keeps
  // the group on screen, and the next one that answers clears this by itself.
  if (!gb) {
    return (
      <FailedOrGone failed={failed} onRetry={retry} testid="group-buy-load-failed">
        <div className="max-w-2xl mx-auto px-4 py-20 text-center">
          <MagnifyingGlass size={40} className="text-fg-muted mx-auto mb-4" aria-hidden="true" />
          <p className="text-lg font-medium text-text">{t("not_found_title")}</p>
          <BackLink href="/group-buys" label={t("back_to_list")} className="mt-4" />
        </div>
      </FailedOrGone>
    );
  }

  const funded = gb.status === "funded";
  const { whereRows, whereMap, pickupWhen, pickup } = groupBuyWhere(gb, producer, { t, locale, cityLabel });
  const cancelUntil = cancelUntilText(gb.deadline, locale);
  const showWhere = whereRows.length > 0 || Boolean(whereMap);
  const fulfilled = gb.status === "fulfilled";
  const cancelled = gb.status === "cancelled";
  const open = gb.status === "open";
  // MEH-3289: a funded group still takes joiners until it is full or the
  // deadline passes (group_buys.py commit route); leaving stays open the same way.
  const joinable = isGroupBuyLive(gb, now);
  const expired = (open || funded) && !joinable;
  // MEH-4802: with the people the business added from off the site.
  const joined = groupBuyJoined(gb);
  const full = isGroupBuyFull(gb);
  const joinsClosed = Boolean(gb.joins_closed);
  // MEH-3691: the business's own account cannot join its group (the commit
  // route answers 403), so the owner sees no join form or waitlist.
  const isOwner = ownsBusiness(user, gb.producer_id);
  // Room for one more. Every line that invites people in reads it.
  const takesJoins = joinable && !full && !joinsClosed;
  const canJoin = takesJoins && !gb.user_committed && !isOwner;
  // MEH-4821: something to press in the card, so the chat button steps aside.
  const hasControls = joinable && !isOwner && (gb.user_committed || !joinsClosed);
  const line = groupBuyLine(gb, quantity);
  const qtyMax = typeof gb.units_left === "number" ? Math.min(QTY_MAX, gb.units_left) : QTY_MAX;
  const discount = groupBuyDiscountPct(gb.price_per_unit_regular, gb.price_per_unit_group);
  const showHero = Boolean(gb.producer_image_url);
  // MEH-2827 PR 7: «שתפו» opens the phone's own share sheet (WhatsApp,
  // Instagram, Facebook… are inside it) — no WhatsApp-only link. The text is
  // the existing share_text minus its URL line; the URL goes ONLY as `url`, so
  // iOS shares a link card instead of a text blob.
  const shareText = t("share_text", { title: gb.title, city: cityLabel(gb.city) || t("share_default_region"), id })
    .split("\n")
    .filter((line) => !/^https?:\/\//.test(line.trim()))
    .join("\n");
  const handleShare = async () => {
    const url = `${window.location.origin}${window.location.pathname}`;
    // MEH-2996: the site's one share sequence (lib/share-link.js).
    const outcome = await shareOrCopyText({ data: { title: gb.title, text: shareText, url }, copyText: url });
    if (outcome === "copied") showToast.success(tShare("copied_toast"), { icon: <Check size={18} /> });
    // No sheet and no clipboard: say so (existing copy) instead of a button
    // that silently does nothing.
    else if (outcome === "failed") showToast.error(tSharePage("copy_failed_toast"));
  };
  // MEH-3289: past the minimum the group keeps filling, so «7 מתוך 5» would read
  // as an error — the count alone is shown instead.
  // MEH-3588: «2 מתוך 2» read as «full»; from the goal on, the count alone.
  const goalReached = groupBuyGoalReached(joined, gb.min_participants);
  const spotsLeft = groupBuySpotsLeft(joined, gb.max_participants);
  const progressLabel = goalReached
    ? t("progress_joined", { commits: joined })
    : t("progress_label", { commits: joined, min: gb.min_participants });
  const remaining = Math.max(0, gb.min_participants - joined);
  // Stacked (count above, mark full width) for the bar and for 6–10 seeds;
  // side by side only while the seeds fit beside the count at 375.
  const stacked = gb.min_participants > SEEDS_BESIDE_TEXT;
  const showRemaining = !expired && open && remaining > 0;
  const showGoalReached = joinable && goalReached;
  const showSpots = takesJoins && spotsLeft !== null && spotsLeft > 0;
  const hasMax = spotsLeft !== null;
  // MEH-3588: «how it works» stays while the group can be joined, and says the
  // group keeps filling past the goal (Groupon / Kickstarter: the deal stays on).
  const howLines = funded
    ? [t("how_join"), t("how_funded_price"), hasMax ? t("how_after_goal_max", { max: gb.max_participants }) : t("how_after_goal")]
    : [t("how_join"), t("how_unlock", { min: gb.min_participants }), hasMax ? t("how_after_goal_max", { max: gb.max_participants }) : t("how_after_goal"), t("how_no_commit")];
  const statusLines = (
    <>
      {showRemaining && <p className="text-sm font-bold text-text">{t("remaining_to_open", { n: remaining })}</p>}
      {showGoalReached && <p className="text-sm font-bold text-primary-dark" data-testid="group-buy-goal-reached">{t("goal_reached")}</p>}
      <p className="text-xs text-fg-muted">{progressLabel}</p>
      {gb.outside_participants > 0 && (
        <p className="text-xs text-fg-muted" data-testid="group-buy-outside-note">{t("outside_note", { n: gb.outside_participants })}</p>
      )}
      {showSpots && <p className="text-xs font-semibold text-text" data-testid="group-buy-spots-left">{t("spots_left", { n: spotsLeft })}</p>}
    </>
  );

  const joinCard = (
    <Card padding="lg" className="md:p-6" data-testid="group-buy-join-card">
      {/* MEH-2827 PR 7 (FinalGroupBuyFlow): two price tiles — the group price
          framed in primary, the regular price beside it, struck through. */}
      {/* On a phone the card at the top of the page says both prices already. */}
      <div className="hidden lg:grid grid-cols-2 gap-2">
        <div className="rounded-lg border-2 border-primary bg-background px-3 py-2.5" data-testid="group-buy-price-group">
          <p className="text-xs font-semibold text-primary">{tForm("price_group_label")}</p>
          <p className="mt-0.5 flex flex-wrap items-baseline gap-1">
            <span className="font-headline-md text-4xl font-bold text-text leading-none">
              {formatPrice(gb.price_per_unit_group)}
            </span>
            {gb.unit && <span className="min-w-0 text-xs text-fg-muted [overflow-wrap:anywhere]">{t("unit_suffix", { unit: gb.unit })}</span>}
          </p>
        </div>
        {/* 1px more top padding: the paid tile's border is 2px. */}
        <div className="rounded-lg border border-border px-3 pb-2.5 pt-[11px]" data-testid="group-buy-price-regular">
          <p className="text-xs font-medium text-fg-muted">{tForm("price_regular_label")}</p>
          {/* The paid price's font and size set this line too, so the two
              numbers stand on one baseline (skills sweep finding 17). */}
          <p className="mt-0.5 font-headline-md text-4xl leading-none">
            {/* Not decorative: the box's own label («מחיר רגיל») names it. */}
            <StruckPrice decorative={false} className="text-2xl leading-none">
              {formatPrice(gb.price_per_unit_regular)}
            </StruckPrice>
          </p>
        </div>
      </div>
      {discount > 0 && <p className="mt-2 text-sm font-semibold text-gold-deep">{t("discount_hint", { discount })}</p>}
      {/* slk item 2 stage C: lower prices by the group's total units. */}
      <GroupBuyPriceTiers gb={gb} showNext={joinable} />
      {/* MEH-4446: a lower price for one large order («הנחת כמות»). */}
      <GroupBuyBulkOffer gb={gb} joinable={takesJoins} />

      <div className="mt-4 rounded-lg bg-background-alt px-3 py-3" data-testid="group-buy-progress">
        {stacked ? (
          <>
            <div className="text-end mb-2">
              {statusLines}
            </div>
            <GroupBuyProgressMark size="lg" commits={joined} min={gb.min_participants} funded={funded || fulfilled} label={progressLabel} />
          </>
        ) : (
          <div className="flex flex-wrap items-end justify-between gap-3">
            <span className="min-w-0 flex-1 basis-24">
              <GroupBuyProgressMark size="lg" commits={joined} min={gb.min_participants} funded={funded || fulfilled} label={progressLabel} />
            </span>
            <div className="max-w-full text-end">
              {statusLines}
            </div>
          </div>
        )}
        <p className="mt-2.5 border-t border-accent/35 pt-2 hidden lg:flex w-full items-center gap-1 text-xs text-fg-muted">
          <Clock size={14} aria-hidden="true" />
          {t("deadline_prefix", { date: formatGroupBuyDeadline(gb.deadline, locale, "long") })}
        </p>
      </div>

      <div className="mt-5" data-chat-hide={hasControls ? "" : undefined}>
        {/* Commit form */}
        {canJoin && (
          <form ref={formRef} tabIndex={-1} onSubmit={handleCommit} className="scroll-mt-24 space-y-4 outline-none">
            {/* MEH-1145 Wave E2: number field → ui/Input; the clamp-on-blur and
                the ltr end-anchored digits (a text-align via className, not a
                physical inset) pass through ...rest + className unchanged.
                MEH-1651: the phone field that sat below was removed — it asked
                for a number nothing read and implied a callback nobody made. */}
            <Input
              type="number"
              label={gb.unit ? t("quantity_label_unit", { unit: gb.unit }) : t("quantity_label")}
              min={QTY_MIN}
              max={qtyMax}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              onBlur={(e) => setQuantity(clampQuantity(e.target.value))}
              // rtl-ok — dir="ltr" numeric quantity: physical right IS the
              // inline start of an LTR field inside the RTL form. Same
              // documented exception as the licence number in
              // RegisterProducerClient.jsx:815. MEH-1721 P7 filed this under
              // F-1 (locale-breaking); it belongs in F-5 (correct use, marker
              // missing) — swapping to text-start would misalign it. Only in
              // the Hebrew form: on /en the fields start on the left.
            />
            <GroupBuyLineTotal gb={gb} quantity={quantity} />
            {/* MEH-4467: the business reads the note beside the pickup code. A
                delivery-only group has no code, so a note there had no reader. */}
            {!broughtOnly(gb) && (
              <>
                <Textarea label={tCommon("signup_note")} helperText={t("note_help")} maxLength={NOTE_MAX} rows={2} value={note} onChange={(e) => setNote(e.target.value)} data-testid="group-buy-note" />
                <CollectionNotice message={t("note_privacy")} linkLabel={tPrivacyLink("privacy_link")} testId="group-buy-note-notice" />
              </>
            )}
            <GroupBuyJoinError text={error} kind={errorKind} />
            <GroupBuyJoinAction
              label={submitting ? t("submitting") : user ? t("submit_join") : t("submit_login")}
              barLabel={t("submit_join")}
              disabled={submitting || settling}
              topRef={ticketRef}
              note={`${line.qty} ${isolate(gb.unit || t("unit_fallback"))} · ${formatPrice(line.total)}`}
            />
            {/* MEH-2999: the «יש להתחבר כדי להצטרף…» line under the button is
                gone — the button already says «כניסה להצטרפות». */}
            {/* MEH-3597: when she pays, before she joins (Sapir 21/11). */}
            {/* MEH-4320: a business with a prepay link asks for payment once the
                group is funded; say so before she joins, not after. */}
            <p className="text-xs text-fg-muted text-center" data-testid="group-buy-pay-line">
              {t(payLineKey(gb, producer?.payment_info))}
            </p>
            {/* MEH-4467: the page's last line already says who is not a party. */}
            <SellerDetails intro={null} load={() => loadGroupBuySeller(gb.id)} className="text-xs text-fg-muted text-center" testId="group-buy-seller" />
          </form>
        )}

        {/* Already committed — MEH-3592: quantity edit + the last-day leave rule. */}
        {gb.user_committed && (
          <GroupBuyMemberPanel
            gb={gb} joinable={joinable} full={full} cancelling={cancelling} onCancel={handleCancel} cancelError={error} onChanged={load} justJoined={justJoined} pickup={pickup}
            // MEH-3895: the business's own prepay link, once the group is
            // funded — never while it can still fail.
            prepay={groupBuyPrepay(gb, producer?.payment_info)}
          />
        )}

        {expired && open && (
          <div className="rounded-md bg-border px-4 py-3 text-fg-muted text-sm text-center">
            {t("deadline_passed")}
          </div>
        )}
        {/* MEH-3592: the business stopped joins — said plainly, no waitlist. */}
        {joinable && joinsClosed && !gb.user_committed && (
          <div className="rounded-md bg-border px-4 py-3 text-fg-muted text-sm text-center" data-testid="group-buy-joins-closed">
            {t("joins_closed")}
          </div>
        )}
        {joinable && full && !joinsClosed && !gb.user_committed && !isOwner && (
          <GroupBuyWaitlistPanel gb={gb} user={user} waiting={settling} onChanged={load} />
        )}
      </div>
      <div className="mt-5 pt-5 border-t border-border">
        {/* The event page's «שיתוף» look; filled for a member, whose next step it is. */}
        <Button
          type="button"
          onClick={handleShare}
          data-testid="group-buy-share"
          variant={gb.user_committed && open ? "secondary" : "outlined"}
          size="sm"
          className="w-full"
        >
          <ShareNetwork size={18} aria-hidden="true" />
          {tShare("trigger")}
        </Button>
      </div>
      {/* MEH-3398: the buyer commits to an order HERE, through the site's own
          tools, so this is where «not a party to the transaction» has to be
          read. Same locked legal line as the business page; no new copy. */}
      <DirectoryDisclaimer className="mt-4" />
    </Card>
  );

  // The phone's one card: what, who, how far, until when, the price and a way to
  // the form. From lg the join card beside the page says all of it.
  const unitIsWord = /^[א-ת]/.test(gb.unit ?? "") || !isDefaultLocale(locale);
  const unitText = gb.unit && (unitIsWord ? tTicket("per_unit", { unit: gb.unit }) : t("unit_suffix", { unit: gb.unit }));
  const showForm = () => {
    formRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    formRef.current?.focus({ preventScroll: true });
  };
  const offNotice = (/** @type {string} */ testId) => (
    <OffNotice
      data-testid={testId}
      href={gb.producer_id ? `/producer/${gb.producer_id}` : null}
      linkLabel={gb.producer_name ? t("owner_page", { name: gb.producer_name }) : ""}
    >
      {t("cancelled")}
    </OffNotice>
  );
  // Why there is no button. A cancelled group says so at the top of the card, a
  // completed one in the line above it.
  const phoneStatus = fulfilled ? null
    : expired ? t("deadline_passed")
    : joinable && joinsClosed && !gb.user_committed ? t("joins_closed")
    : joinable && full && !gb.user_committed ? t("full") : null;
  const phoneTicket = (
    <EntityTicket testId="group-buy-ticket" className="lg:hidden">
      {cancelled && <TicketNotices>{offNotice("group-buy-ticket-off")}</TicketNotices>}
      <TicketFacts>
        {!cancelled && (
          <TicketFact icon={UsersThree} testId="group-buy-ticket-progress">
            <b className="font-semibold">{showGoalReached ? t("goal_reached") : showRemaining ? t("remaining_to_open", { n: remaining }) : progressLabel}</b>
          </TicketFact>
        )}
        <TicketFact icon={CalendarBlank}>
          <DotFacts as="div" facts={[
            joinable
              ? tTicket("until", { date: formatGroupBuyDeadline(gb.deadline, locale, "long") })
              : t("deadline_prefix", { date: formatGroupBuyDeadline(gb.deadline, locale, "long") }),
            showSpots && t("spots_left", { n: spotsLeft }),
          ]} />
        </TicketFact>
      </TicketFacts>
      <TicketStub
        price={formatPrice(gb.price_per_unit_group)}
        note={<>{unitText}{unitText && discount > 0 && ", "}{discount > 0 && tTicket("instead_of", { price: formatPrice(gb.price_per_unit_regular) })}</>}
        status={phoneStatus}
        action={canJoin && (
          <div ref={ticketRef}>
            <Button onClick={showForm} variant="primary" size="lg" className="w-full" data-testid="group-buy-ticket-join">{tTicket("join")}</Button>
          </div>
        )}
      />
    </EntityTicket>
  );
  // Nothing to fill in, but something to do (her own order, the waiting list):
  // on a phone it stands right under the card, before the description.
  const cardFirst = hasControls && !canJoin;

  return (
    <>
      {/* MEH-2544 — Groupon / Kickstarter shape: photo up top, story +
          pickup + business on the start side, the join card (price, progress,
          deadline, action, share) on the end side from lg, sticky. It renders
          ONCE: on a phone, source order puts it right after the title; from lg
          the grid moves it to column 2 across both rows. */}
      {showHero && <EntityCover imageUrl={gb.producer_image_url} alt={gb.title} testIdPrefix="group-buy" />}
      <div className="max-w-7xl mx-auto px-4 pt-5 pb-6 md:pb-8">
        <Breadcrumb
          items={[
            { href: "/group-buys", label: tList("hero_title") },
            { label: gb.title },
          ]}
          className="mb-4"
        />

        {funded && (
          <div className="mb-5 rounded-md bg-primary text-white px-5 py-4 text-center" data-testid="group-buy-funded">
            {/* MEH-2833 (seed layer, board 5 v2): the funded moment is the logo
                opening into seeds (on-dark set), above the headline — replacing
                the full-screen canvas confetti, whose colours were not ours. */}
            <SeedBurst variant="dark" />
            <p className="text-xl font-bold">{t("funded_title")}</p>
            {/* MEH-3588: «contact the business» is for those who joined; a
                visitor who can still join is told she can. */}
            <p className="text-sm mt-1 opacity-90">
              {/* MEH-3592: a visitor who can no longer join is not sent to the business. */}
              {gb.user_committed
                ? t("funded_subtitle", { name: gb.producer_name })
                : takesJoins
                  ? t(hasMax ? "funded_subtitle_join_max" : "funded_subtitle_join")
                  : t("funded_subtitle_closed")}
            </p>
          </div>
        )}
        {fulfilled && (
          <InlineMessage tone="success" variant="box" className="mb-5 rounded-md px-4 py-3 text-center font-medium">{t("fulfilled")}</InlineMessage>
        )}

        <div className="grid lg:gap-x-10 lg:grid-cols-[1fr_380px] lg:grid-rows-[auto_auto_1fr] lg:items-start">
          <div className="min-w-0 lg:col-start-1">
            {/* No photo → no block: the page opens on the title, as the bag page
                does (RescueOfferPage). */}
            <EntityHead
              joined
              testId="group-buy"
              photo={funded || fulfilled ? null : gb.producer_image_url}
              title={gb.title}
              lead={distinctFrom(gb.product_name, gb.title) ? gb.product_name : null}
              kind={gb.title.includes(tMeta("group_buy")) ? null : { Icon: UsersThree, label: tMeta("group_buy"), href: "/group-buys" }}
              facts={[pickupWhen && <span key="pickup" data-testid="group-buy-pickup-window">{t("pickup_label")} {pickupWhen}</span>]}
              business={gb.producer_name ? { ...producer, name: gb.producer_name, city: gb.city, href: gb.producer_id ? `/producer/${gb.producer_id}` : null } : null}
            />
          </div>

          {phoneTicket}

          <div className={`min-w-0 lg:col-start-1 ${cardFirst ? "max-lg:order-1" : ""}`}>
            {cancelled && <div className="mt-5 hidden lg:block">{offNotice("group-buy-off")}</div>}
            {gb.description && (
              <p className="mt-6 max-w-read text-lg text-text/90 leading-relaxed whitespace-pre-line" lang={hebrewLang(gb.description)}>{gb.description}</p>
            )}
          </div>

          <aside className={`mt-6 lg:mt-0 lg:col-start-2 lg:row-start-1 lg:row-span-3 ${SIDE_CARD_STICKY} lg:self-start`}>
            {joinCard}
          </aside>

          <div className={`min-w-0 lg:col-start-1 ${cardFirst ? "max-lg:order-2" : ""}`}>
            {/* MEH-3597 (Sapir 21/11): the same blocks, in the same order and
                look, as the rescue bag page — where and when (with the map and
                Waze / Google), how it works, cancelling. One look for two offers,
                as Airbnb draws stays and experiences from one set of sections. */}
            {/* MEH-3610: one white card, sections split by hairlines — the bag
                page's look (RescueOfferDetails); loose headings on the beige page
                read as one long list. */}
            <div
              className="mt-8 bg-surface border border-border rounded-lg divide-y divide-border [&>section]:p-5 [&>section:empty]:hidden"
              data-testid="group-buy-details"
            >
              {/* MEH-2615 / MEH-2621: pickup and delivery under one heading; a
                  group made before the split carries only fulfillment_note.
                  The heading rides on a note or the map, never on nothing.
                  No «בדיקת משלוח לפי עיר» here (Sapir 22/12): it answers from
                  the business's regular areas, not from this group. */}
              {showWhere && (
                <WhereSection
                  title={t("fulfillment_title")}
                  headingId="group-buy-where"
                  rows={whereRows}
                  map={whereMap}
                  testId="group-buy-fulfillment"
                />
              )}

              {/* MEH-3610: what the business declares, as the bag does. */}
              <AllergenSection allergens={gb.allergens} headingId="group-buy-allergens" testId="group-buy-allergens" />

              {/* MEH-2544: how a group buy works, while it can still be joined. */}
              {takesJoins && (
                <HowSteps title={t("how_title")} steps={howLines} headingId="group-buy-how-title" testId="group-buy-how" />
              )}

              {/* MEH-3597: the leave rule as its own section, like the bag's. */}
              {joinable && (
                <section aria-labelledby="group-buy-cancel" data-testid="group-buy-cancel">
                  <SectionHeading size="content" id="group-buy-cancel" className="mb-3">{t("cancel_title")}</SectionHeading>
                  <p className="text-base text-text">{t(funded ? "cancel_body_funded" : "cancel_body_open", { date: cancelUntil || "" })}</p>
                </section>
              )}

              {/* MEH-3949: the rest of the questions live on the hub page. */}
              <HubFaqLink hub="groupBuys" variant="detail" className="px-5 py-1.5 md:py-3" />
            </div>

            <MoreFromBusiness
              title={t("more_from", { name: gb.producer_name })}
              items={moreGroups}
              renderRow={(other) => <GroupBuyListRow gb={other} headingLevel={3} />}
              headingId="group-buy-more-heading"
              testId="group-buy-more"
              className="mt-8"
            />

            {/* MEH-4182: last, small and grey. */}
            <ReportButton kind="group_buy" itemId={gb.id} className="mt-6 block" />
          </div>
        </div>
      </div>

      {/* MEH-1250: destructive cancel-commitment confirm — dedicated modal
          replacing native confirm() (error-idiom unification, MEH-999
          JUDGMENT). MEH-3096: on the shared ui/Dialog (ordinary modal tier,
          above the sticky header z-1050 and BottomNav z-1000). Initial
          focus stays on the first button (MEH-2199 test); no dismiss while
          the DELETE is in flight. */}
      <LoginPromptModal
        open={showLoginModal}
        reason="group_buy"
        title={t("login_prompt_title")}
        message={t("login_prompt_message")}
        nextPath={typeof window !== "undefined" ? window.location.pathname + window.location.search : "/"}
        onSignedIn={() => {
          joinSent.current = false;
          setJoinPending(true);
          setShowLoginModal(false);
        }}
        onClose={() => {
          setShowLoginModal(false);
          // MEH-4467: closed without signing in, so nothing waits for whoever signs in next in this tab.
          clearDrafts(id);
        }}
      />

      {confirmCancelOpen && (
        <Dialog labelledBy="gb-cancel-title" size="sm" dismissible={!cancelling} onClose={() => setConfirmCancelOpen(false)}>
            <Heading level={2} size={3}
              id="gb-cancel-title"
              className="mb-4"
            >
              {t("cancel_confirm")}
            </Heading>
            <ActionRow>
              <Button
                onClick={doCancel}
                disabled={cancelling}
                variant="danger" size="sm"
              >
                {cancelling ? t("cancelling") : t("cancel_cta")}
              </Button>
              {/* MEH-3461: ui/Button, like the confirm beside it (was a
                  hand-written pill). Outlined = the house «keep» action in a
                  confirm dialog. */}
              <Button
                data-autofocus
                disabled={cancelling}
                onClick={() => setConfirmCancelOpen(false)}
                variant="outlined" size="sm"
              >
                {t("cancel_dismiss")}
              </Button>
            </ActionRow>
        </Dialog>
      )}
    </>
  );
}
