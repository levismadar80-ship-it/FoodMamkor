// @ts-check
"use client";

import { serverTextLimit } from "@/lib/server-text-limit";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { EyeSlash, Star } from "@phosphor-icons/react";
import { useTranslations, useLocale } from "next-intl";
import api from "@/lib/api";
import { useLatestRef } from "@/lib/use-latest-ref";
import { detailToMessage, errorMessage } from "@/lib/errors";
import {
  CONTACTED_EVENT,
  contactedMethodLocal,
  pingWhatsAppBeacon,
  resendContactClick,
} from "@/lib/contact-tracking";
import AiNotice from "@/components/AiNotice";
import ReviewInviteCard, { clearDraftStars, peekDraftStars } from "@/components/ReviewInviteCard";
import { readFirstReviewsPage } from "@/lib/reviews-page";
import { captureReviewInvite, peekReviewInvite } from "@/lib/review-invite";
import { useStoredValue } from "@/lib/use-client-store";
import { useAuth } from "@/lib/auth-context";
import { INERT_PRESENT } from "@/lib/inert-attr";
import ReviewReportMenu from "@/components/ReviewReportMenu";
import { focusWhenShown } from "@/lib/focus-when-shown";
import { showToast } from "@/lib/toast";
import { formatEventDate } from "@/lib/format-date";
import { parseNaiveUtc } from "@/lib/dates";
import { MARKET_TIME_ZONE } from "@/lib/site-region";
import EmptyState from "@/components/ui/EmptyState";
import Badge from "@/components/ui/Badge";
import { SkeletonReviewRows } from "@/components/Skeleton";
import { seedColorFor } from "@/lib/brand-seeds";
import SectionHeading from "@/components/ui/SectionHeading";
import ShowMore from "@/components/ui/ShowMore";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import { avatarInitial } from "@/components/ui/Avatar";
import { COLOR } from "@/lib/color-tokens";
import Textarea from "@/components/ui/Textarea";
import Button from "@/components/ui/Button";
import Pressable from "@/components/ui/Pressable";
import SHARED from "@/lib/server-constants.json";
import { hebrewLang } from "@/lib/hebrew-lang";
import { usePreviewMode } from "@/lib/preview-mode";
import { useFold } from "@/lib/fold-limit";
import AiTextSuggest from "@/components/AiTextSuggest"; // MEH-3480
import ReviewPhotoPicker from "@/components/ReviewPhotoPicker"; // MEH-3034
import ReviewPhotoRow from "@/components/ReviewPhotoRow"; // MEH-3034
import { uiNames } from "@/components/ui/UiNames";

/** The login return path: this page, at its reviews. */
const readLoginNext = () => `${window.location.pathname}${window.location.search}#reviews`;

// MEH-2833 (seed layer, board 4): a reviewer's initial sits on a soft tint of
// "their" seed — the seed colour mixed ~24% into the cream page, with an inset
// ring at ~55% — fixed per reviewer (seedColorFor). The letter stays text-ink.
// The page background (`bg-background`, #FBF8F2 in tailwind.tokens.json).
const PAGE_CREAM = [0xfb, 0xf8, 0xf2];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** `amount` of the seed colour over cream, as an rgb() string. */
function seedTint(hex, amount) {
  const c = rgb(hex).map((v, i) => Math.round(v * amount + PAGE_CREAM[i] * (1 - amount)));
  return `rgb(${c.join(", ")})`;
}
const INITIAL_TINT = 0.24;
const INITIAL_RING = 0.55;

/** The reviewer's initial on their seed tint; the seed is resolved once. */
export function ReviewInitial({ seedKey, letter }) {
  const seed = seedColorFor(seedKey);
  return (
    <span
      aria-hidden="true"
      data-testid="review-initial"
      data-seed={seed.name}
      className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center font-bold"
      style={{
        // The circle stays pale at night too, so its letter stays dark.
        color: COLOR.text,
        background: seedTint(seed.fill, INITIAL_TINT),
        boxShadow: `inset 0 0 0 1.5px ${seedTint(seed.fill, INITIAL_RING)}`,
      }}
    >
      {letter}
    </span>
  );
}

// HOT-018 (MEH-782): numeric short date (e.g. 7.6.2026) — preserves the prior
// `toLocaleDateString` default while routing through the Invalid-Date-guarded,
// locale-aware helper so /en no longer renders Hebrew review dates.
/** @type {Intl.DateTimeFormatOptions} */
export const REVIEW_DATE_OPTIONS = {
  year: "numeric",
  month: "numeric",
  day: "numeric",
  // guard-ok: fixed display zone for review instants; not a clock read.
  timeZone: MARKET_TIME_ZONE,
};

/** @param {string | null | undefined} value @param {string} locale */
function formatReviewDate(value, locale) {
  return formatEventDate(parseNaiveUtc(value) ?? "", locale, REVIEW_DATE_OPTIONS);
}

// "Sapir L." — first name + last initial (privacy)
// MEH-2705: the initial is the first LETTER of the last word that has one.
// The old `parts[last][0]` took whatever came first, so «לקוחת בדיקות (QA)»
// rendered «לקוחת (.» and «דנה כהן -» rendered «דנה -.».
export function formatName(fullName, fallback) {
  if (!fullName) return fallback;
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  for (let i = parts.length - 1; i > 0; i--) {
    const letter = parts[i].match(/\p{L}/u);
    if (letter) return `${parts[0]} ${letter[0]}.`;
  }
  return parts[0];
}

// MEH-1233 B1: fractional fill — an average of 4.7 renders four full stars and
// one 70%-filled star instead of Math.round-ing to five full (which reads as a
// faked 5.0). Each position paints an empty base star with a filled star clipped
// to `fill*100%` on top; the row is dir="ltr" so the clip grows from the star's
// left edge (logical start inside the LTR container). Integer values (a single
// review's `stars`) still render as solid full stars — same visual as before.
export function StarRow({ value, size = 16, ariaLabel }) {
  const numeric = Number(value) || 0;
  return (
    // MEH-1556: role="img" makes the aria-label legal here. Without a role,
    // aria-label on a plain div is prohibited ARIA (axe aria-prohibited-attr,
    // serious) and assistive tech drops the label silently — leaving the row
    // unlabelled, since every star span below is aria-hidden. role="img" also
    // matches the intent: the five stars are one indivisible graphic reading
    // "4.8 כוכבים". Both call sites (:383, :528) always pass the i18n
    // star_aria label, so the name can never be empty (role-img-alt is safe).
    <div className="flex gap-0.5" dir="ltr" role="img" aria-label={ariaLabel}>
      {[1, 2, 3, 4, 5].map((n) => {
        const fill = Math.max(0, Math.min(1, numeric - (n - 1)));
        return (
          <span
            key={n}
            className="relative inline-block"
            style={{ width: size, height: size }}
            aria-hidden="true"
          >
            {/* A partly filled star keeps a gold outline all round: with the pale
                one its empty side vanished and the star looked cut off. */}
            <Star size={size} weight="regular" color={fill > 0 ? COLOR.accent : COLOR.border} />
            {fill > 0 && (
              <span
                className="absolute inset-y-0 start-0 overflow-hidden"
                style={{ width: `${Math.round(fill * 100)}%` }}
              >
                <Star size={size} weight="fill" className="text-accent" />
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}

// Reviews the list opens with, the third too when it is the last (useFold);
// also the loading rows (MEH-3819).
const INITIAL_VISIBLE = 2;

// MEH-1337: Google-style distribution — one row per star, 5★ first. Shown
// only from DISTRIBUTION_MIN visible reviews (fewer has nothing to distribute).
// Counts are the server's `rating_counts` over EVERY visible review, never
// the page of 10 on screen. Quiet bars in the star gold, no rating colours
// (MEH-1334). No new copy: each row's name reuses star_aria + summary_count.
const DISTRIBUTION_MIN = 5;

export function shiftRatingCounts(counts, fromStars, toStars) {
  const next = { ...counts };
  const bump = (n, d) => {
    const k = String(n);
    next[k] = Math.max(0, (Number(next[k]) || 0) + d);
  };
  if (fromStars >= 1 && fromStars <= 5) bump(fromStars, -1);
  if (toStars >= 1 && toStars <= 5) bump(toStars, 1);
  return next;
}

function RatingDistribution({ counts, total, t }) {
  // MEH-4452: null = the counts are still on their way; the rows hold their
  // place unseen (the same five rows, so the same height).
  const pending = counts === null;
  return (
    <ul
      className={`flex-1 min-w-0 max-w-xs space-y-1${pending ? " invisible" : ""}`}
      aria-hidden={pending || undefined}
      data-testid="rating-distribution"
    >
      {[5, 4, 3, 2, 1].map((n) => {
        const c = pending ? 0 : Number(counts[String(n)]) || 0;
        const pct = total > 0 ? Math.round((c / total) * 100) : 0;
        return (
          <li
            key={n}
            data-star={n}
            className="flex items-center gap-2 text-xs text-fg-muted"
            aria-label={`${t("star_aria", { value: n })} · ${t("summary_count", { count: c })}`}
          >
            <span className="w-2 text-center tabular-nums" aria-hidden="true">{n}</span>
            <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-border" aria-hidden="true">
              <span
                className="absolute inset-y-0 start-0 rounded-full bg-current text-accent"
                data-testid={`rating-bar-fill-${n}`}
                style={{ width: `${pct}%` }}
              />
            </span>
            <span className="w-5 text-end tabular-nums" aria-hidden="true" data-testid="rating-bar-count">{c}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * MEH-1039: business-owner reply to a single customer review.
 *
 * Display + owner edit. Renders the reply block only when review.reply is
 * present (empty reply → nothing). The producer owner (isOwner) additionally
 * gets an add/edit affordance that PUTs to /reviews/{id}/reply.
 *
 * NOTE (CHUNK B pending): the PUT endpoint + the reply/reply_at fields in the
 * GET payload land in reviews.py, which is blocked on MEH-1001. Until that
 * merges, review.reply is undefined (so nothing renders for viewers) and the
 * owner's save call 404s — this UI is display-ready and degrades gracefully.
 * Length rules (2-1000 chars, ≥3 letters, MEH-555) are enforced server-side;
 * the client only gates the trivial <2-char case on the Save button.
 */
export function ReviewReply({ review, isOwner, onSaved }) {
  const t = useTranslations("reviews");
  const tError = useTranslations("error");
  const tSuggest = useTranslations("reviews.reply_suggest");
  const locale = useLocale();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(review.reply || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const reply = review.reply;
  const [justSaved, setJustSaved] = useState(false);

  const save = async () => {
    setError("");
    setSaving(true);
    try {
      const r = await api.put(`/reviews/${review.id}/reply`, { reply: draft.trim() });
      onSaved(r.data);
      setJustSaved(true);
      setEditing(false);
    } catch (err) {
      setError(detailToMessage(err.response?.data?.detail) || tError("generic"));
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div className="mt-3">
        {/* MEH-3480: an editable AI draft above the box; only «שמירה» sends it. */}
        <AiTextSuggest
          t={tSuggest}
          testId="reply"
          idPrefix={`reply-${review.id}-ai`}
          {...serverTextLimit(SHARED.field_max.ReviewReplyUpdate.reply)}
          request={async () => {
            const r = await api.post(`/reviews/${review.id}/reply/suggest`);
            return typeof r.data?.reply === "string" ? r.data.reply : "";
          }}
          onUse={setDraft}
          focusAfterUse={`reply-${review.id}`}
        />
        <label htmlFor={`reply-${review.id}`} className="block text-sm font-semibold text-primary-dark mb-1 mt-3">
          {t("reply_heading")}
        </label>
        <Textarea inline size="sm"
          id={`reply-${review.id}`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={2}
          {...serverTextLimit(SHARED.field_max.ReviewReplyUpdate.reply)}
          placeholder={t("reply_placeholder")}
          className="w-full resize-none"
        />
        <AiNotice kind="reply" testId="reply-ai-notice" />
        {error && (
          <InlineMessage className="mt-1">{error}</InlineMessage>
        )}
        <div className="flex items-center gap-4 mt-2">
          {/* MEH-1103: action buttons carry min-h-touch (WCAG 2.5.5). */}
          <Button size="sm" onClick={save} loading={saving} disabled={draft.trim().length < 2}>
            {t("reply_save")}
          </Button>
          <Pressable
            type="button"
            onClick={() => { setDraft(reply || ""); setEditing(false); setError(""); }}
            className="min-h-touch min-w-touch inline-flex items-center justify-center text-sm text-fg-muted hover:text-text transition"
          >
            {t("cancel")}
          </Pressable>
        </div>
      </div>
    );
  }

  return (
    <>
      {reply && (
        // MEH-2592: a side rule marks the business's voice — the green box
        // read as a second review card.
        <div ref={justSaved ? focusWhenShown : undefined} tabIndex={-1} className="mt-3 border-s-2 border-primary/40 ps-3 focus:outline-none" data-testid="review-reply">
          <p className="text-sm font-semibold text-primary-dark">{t("reply_heading")}</p>
          <p className="text-sm text-text/85 leading-relaxed whitespace-pre-line mt-0.5" lang={hebrewLang(reply)}>
            {reply}
          </p>
          {review.reply_at && formatReviewDate(review.reply_at, locale) && (
            <p className="text-xs text-fg-muted mt-1" dir="ltr">
              {formatReviewDate(review.reply_at, locale)}
            </p>
          )}
        </div>
      )}
      {/* MEH-1103: 44px hit area + text-[13px] → text-sm (the DESIGN.md 14px
          floor applies to all interactive text, secondary included). */}
      {isOwner && (
        <Pressable
          type="button"
          onClick={() => { setDraft(reply || ""); setEditing(true); }}
          className="mt-2 min-h-touch inline-flex items-center text-sm text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
        >
          {reply ? t("reply_edit") : t("reply_add")}
        </Pressable>
      )}
    </>
  );
}

/**
 * MEH-103 reviews section.
 *
 * Props:
 *   producerId    — UUID string
 *   avgRating     — producer.avg_rating from server (0 if no reviews)
 *   reviewCount   — producer.reviews_count from server
 *
 * Gate: the user contacted the business from the page, through ANY channel
 * (MEH-2999: localStorage `wa_clicked_{id}` or `contacted_{id}`, read via
 * contactedMethodLocal). Backend enforces the same rule via
 * producer_whatsapp_clicks.user_id OR producer_contact_clicks.user_id
 * (reviews.py, MEH-2204).
 * MEH-1428 chunk 2: OR hold the owner's "request a review" token (`?rt=`,
 * kept per producer by lib/review-invite.js) — forwarded as `review_token`
 * and verified server-side (reviews.py `_invited_by_token`).
 * MEH-4242: OR the server says so with page 1 (`can_write_first`) — a buyer who
 * collected a surprise bag or received an order, on any device.
 */
export default function ReviewsSection({
  producerId,
  avgRating = 0,
  reviewCount = 0,
  isOwner = false,
  onTotalChange,
  producerName = "",
  // MEH-4452: page 1 of the reviews, read on the server with the page
  // ([slug]/page.js). With it the rows and the rating bars are in the first
  // frame; the browser still reads page 1 once (for `is_mine`, which a read
  // without the reader's session cannot know) and updates the rows in place.
  initialPage = null,
}) {
  const t = useTranslations("reviews");
  // MEH-848: shared generic error copy (collapsed from reviews.error_generic).
  const tError = useTranslations("error");
  const locale = useLocale();
  const { user, loading: authLoading } = useAuth();
  const seeded = Array.isArray(initialPage?.reviews) ? initialPage : null;
  const [reviews, setReviews] = useState(() => (seeded ? seeded.reviews : []));
  // The rows that came with the page, so page 1's read can tell them from a
  // review posted on this page meanwhile.
  const seededIdsRef = useRef(new Set(seeded ? seeded.reviews.map((x) => x.id) : []));
  const [total, setTotal] = useState(() => seeded?.total ?? reviewCount);
  const [pages, setPages] = useState(() => seeded?.pages ?? 1);
  // MEH-1337: per-star counts from the server; null until it answers.
  const [ratingCounts, setRatingCounts] = useState(() =>
    seeded?.rating_counts && typeof seeded.rating_counts === "object" ? seeded.rating_counts : null,
  );
  const [page, setPage] = useState(1);
  // Two reviews, then «הצגת כל N הביקורות» (Sapir 23/12): one tap shows them
  // all, read page by page from the server.
  // Rows read from page 2 on. On Back the page's effects run again (Activity)
  // and page 1 is re-read: these stay under it, and the rest stays shown.
  const laterIdsRef = useRef(/** @type {Set<any>} */ (new Set()));
  const listRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const { first: firstShown, shown: visibleCount, showAll } = useFold(total, INITIAL_VISIBLE);
  const [loading, setLoading] = useState(() => !seeded);
  const [stars, setStars] = useState(0);
  const [body, setBody] = useState("");
  // MEH-3034: the form's photos (URLs already uploaded) and whether one is
  // still on its way, which holds «פרסום».
  const [photos, setPhotos] = useState(/** @type {string[]} */ ([]));
  const [photoBusy, setPhotoBusy] = useState(false);
  const preview = usePreviewMode();
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  // MEH-4467: three browser-only reads, read as stores (the server and the
  // hydration draw the locked state, as the mount effect they replace did).
  // MEH-2999: a contact on any channel unlocks the form; a contact made on
  // this page (a tel: / mailto: tap keeps the page) announces itself with
  // CONTACTED_EVENT, so the unlock does not wait for a reload.
  const readContacted = useCallback(() => {
    try {
      return Boolean(contactedMethodLocal(producerId));
    } catch {
      return false;
    }
  }, [producerId]);
  const subscribeContacted = useCallback(
    (onChange) => {
      const onContacted = (e) => {
        if (e.detail?.producerId === producerId) onChange();
      };
      window.addEventListener(CONTACTED_EVENT, onContacted);
      window.addEventListener("storage", onChange);
      return () => {
        window.removeEventListener(CONTACTED_EVENT, onContacted);
        window.removeEventListener("storage", onChange);
      };
    },
    [producerId],
  );
  const contactedHere = useSyncExternalStore(subscribeContacted, readContacted, () => false);
  // The reader's own review (prefill below) unlocks it too.
  const [unlockedByReview, setUnlockedByReview] = useState(false);
  // MEH-4242: the server's own answer, for a buyer whose bag or order was
  // handed over (or who contacted from another device): this browser has no
  // contact flag, and the write would be accepted.
  const [canWriteFirst, setCanWriteFirst] = useState(false);
  // Page 1's read has ended (with an answer or an error); until then a star
  // tapped on the contact row waits for it (ReviewInviteCard `waiting`).
  const [firstReadDone, setFirstReadDone] = useState(false);
  const [loadError, setLoadError] = useState("");
  // The answer is about one account: sign-out or a switch drops it. Signing
  // in resolves after the read started, so null -> id keeps it.
  const [answerFor, setAnswerFor] = useState(user?.id ?? null);
  if ((user?.id ?? null) !== answerFor) {
    setAnswerFor(user?.id ?? null);
    if (answerFor !== null) setCanWriteFirst(false);
  }
  const hasClickedWa = contactedHere || unlockedByReview || canWriteFirst;
  // MEH-1428 chunk 2: the invite token for THIS producer, if any. The effect
  // below stores `?rt=` for the login detour; this only reads.
  const readInvite = useCallback(() => peekReviewInvite(producerId, window.location.search), [producerId]);
  const inviteToken = useStoredValue(readInvite, null);
  // Guest login prompt return path: THIS page's reviews (MEH-1428 chunk 2),
  // "/" on the server and while hydrating. Same redirect shape as
  // LoginPromptModal.jsx:103 (clamped by lib/safe-redirect.js on the login
  // side); MEH-3130: the path only, LoginPromptModal builds the /login link.
  const loginNext = useStoredValue(readLoginNext, "/");
  const sectionRef = useRef(null);
  // MEH-2705: the header and the sticky bar render producer.reviews_count from
  // the server (ISR, up to 60 s old), so a new review left them one behind.
  // Report the live total upward; the parent decides what to do with it.
  // MEH-4467: the latest callback, synced after commit (not written in render).
  const onTotalChangeRef = useLatestRef(onTotalChange);
  useEffect(() => {
    onTotalChangeRef.current?.(total);
  }, [total, onTotalChangeRef]);
  // MEH-1426: fire the anonymous-click→login re-ping at most once per mount.
  const rePingedRef = useRef(false);

  // MEH-1426: open the review form and repair the anonymous-click→login edge
  // case. A WhatsApp click made while logged out set wa_clicked_<id> locally but
  // wrote a user_id=NULL row in the DB, so the backend gate (reviews.py guard 3)
  // would 403 despite the local flag. On form open, re-fire ONE authenticated
  // ping (pingWhatsAppBeacon is auth-aware) so an attributed row exists by submit
  // time — the form's stars + ≥10-char body give the keepalive POST ample time to
  // commit. Gated to a logged-in user who has the local flag; once per mount
  // (an extra click row is acceptable, server-side).
  const rePingOnce = () => {
    if (user && hasClickedWa && !rePingedRef.current) {
      // MEH-2999: re-send the click on the channel that was used.
      const method = contactedMethodLocal(producerId);
      if (method === "whatsapp") pingWhatsAppBeacon(producerId);
      // MEH-4094: a re-send, not a new contact — server row only.
      else if (method) resendContactClick(producerId, method);
      rePingedRef.current = true;
    }
  };
  const openReviewForm = () => {
    rePingOnce();
    setShowForm(true);
  };
  // HOT-018 (MEH-782): synchronous in-flight lock — blocks a second fetch
  // before React re-renders, so rapid pagination clicks can't fire overlapping
  // requests whose responses resolve out of order (displayed page ≠ state).
  const inFlightRef = useRef(false);

  // MEH-1428 chunk 2: keep `?rt=` for this producer across the login detour
  // (a write only; `inviteToken` above reads it).
  useEffect(() => {
    captureReviewInvite(producerId, window.location.search);
  }, [producerId]);

  // 13/11/2026: a star tapped on the invite row before the reader could write
  // is kept (ReviewInviteCard) — once they can, open the form with it chosen,
  // as Google does. Fires after sign-in (#reviews return) or a contact tap.
  // MEH-4467: checked during render once per (reader, business) that may
  // write; the stored star is cleared and the re-ping sent after commit.
  const draftFor =
    user && user.producer_id !== producerId && (hasClickedWa || inviteToken)
      ? `${user.id}|${producerId}`
      : null;
  const [draftCheckedFor, setDraftCheckedFor] = useState(/** @type {string | null} */ (null));
  const [draftOpenedFor, setDraftOpenedFor] = useState(/** @type {string | null} */ (null));
  if (draftFor !== draftCheckedFor) {
    setDraftCheckedFor(draftFor);
    // Signed out (or locked again): forget the opened draft, so the same
    // reader signing in again clears their next kept star too.
    if (draftFor === null) setDraftOpenedFor(null);
    const kept = draftFor !== null && !showForm ? peekDraftStars(producerId) : 0;
    if (kept) {
      setStars((s) => s || kept);
      setShowForm(true);
      setDraftOpenedFor(draftFor);
    }
  }
  useEffect(() => {
    // Only for the reader it opened for: a Back re-show after sign-out must
    // not delete a star the guest has just kept.
    if (draftOpenedFor === null || draftOpenedFor !== draftFor) return;
    clearDraftStars(producerId);
    rePingOnce();
  }, [draftOpenedFor, draftFor, producerId]); // eslint-disable-line react-hooks/exhaustive-deps -- rePingOnce reads the current user and gate; it runs once per opened draft

  const fetchPage = (p) => {
    if (inFlightRef.current) return Promise.resolve(false); // HOT-018: drop overlapping requests
    inFlightRef.current = true;
    setLoading(true);
    setLoadError("");
    // MEH-3836: page 1 joins the header quote's read (lib/reviews-page.js).
    const read =
      p === 1
        ? readFirstReviewsPage(producerId)
        : // guard-ok: read's own .catch below records the failure
          api.get(`/producers/${producerId}/reviews`, { params: { page: p } }).then((r) => r.data);
    return read
      .then((data) => {
        const r = { data };
        const fresh = Array.isArray(r.data?.reviews) ? r.data.reviews : [];
        // Append (was replace) so "הצג עוד" accumulates pages. id-dedupe guards
        // a double page-1 fetch (StrictMode / IO re-observe) from producing
        // duplicate React keys; an error keeps what's already loaded.
        // MEH-4452: page 1 replaces what the server sent with the page (up
        // to 60 s old: a row removed since then goes, a new one comes first,
        // and the browser's `is_mine` is on them). A row posted on this page
        // before the read ended stays. Later pages append.
        if (p !== 1) fresh.forEach((x) => laterIdsRef.current.add(x.id));
        setReviews((prev) => {
          const seen = new Set(prev.map((x) => x.id));
          if (p !== 1) return [...prev, ...fresh.filter((x) => !seen.has(x.id))];
          const freshIds = new Set(fresh.map((x) => x.id));
          const kept = prev.filter((x) => !freshIds.has(x.id));
          const later = kept.filter((x) => laterIdsRef.current.has(x.id));
          const postedHere = kept.filter((x) => !laterIdsRef.current.has(x.id) && !seededIdsRef.current.has(x.id));
          return [...postedHere, ...fresh, ...later];
        });
        setTotal(r.data?.total ?? 0);
        setPages(r.data?.pages ?? 1);
        const rc = r.data?.rating_counts;
        if (rc && typeof rc === "object") setRatingCounts(rc);
        setPage((prev) => Math.max(prev, p));
        if (p === 1) setCanWriteFirst(r.data?.can_write_first === true);
        return true;
      })
      .catch((err) => {
        setLoadError(errorMessage(err, tError));
        return false;
      })
      .finally(() => {
        inFlightRef.current = false;
        setLoading(false);
        setFirstReadDone(true);
      });
  };

  // MEH-3836: a business with reviews reads page 1 with the page, as the
  // header quote already does (one shared request). Read on scroll, the rows
  // arrived under the reader's eyes and pushed the write-a-review line and
  // the next section down (CLS 0.12 on a phone, MEH-3809 guard). Web.dev's
  // CLS guide: content that loads late either has its space held or arrives
  // before it is in view. A business with no reviews keeps the scroll gate
  // below, so its page makes no reviews request until it is needed.
  // Decided once, at mount: a first review posted on this page raises
  // reviewCount, and a re-read then would swap the new row for the skeleton.
  const [eager] = useState(() => reviewCount > 0);
  useEffect(() => {
    if (producerId && eager) fetchPage(1);
  }, [producerId, eager]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lazy-load via IntersectionObserver — only fetch when section is visible.
  useEffect(() => {
    if (!producerId || eager) return;
    const el = sectionRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        // The last entry is the current state (see ProducersClient.jsx).
        if (entries.at(-1)?.isIntersecting) {
          io.disconnect();
          fetchPage(1);
        }
      },
      { threshold: 0.1 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [producerId, eager]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pre-fill form if user already has a review (passed WA gate before), in
  // render, once per review read (the effect this replaced re-ran on the same
  // `reviews` change).
  // MEH-3221 (B10): the server says which review is mine — no user_id in
  // the public payload any more.
  const mine = user ? reviews.find((r) => r.is_mine) : undefined;
  const [prefilledFrom, setPrefilledFrom] = useState(/** @type {any} */ (null));
  // MEH-3625: the photos sent replace the saved ones, so no photo is added
  // while a review she already has may be out of sight (the read failed, or
  // it is on a later page).
  const ownReviewKnown = Boolean(mine) || (firstReadDone && !loadError && (canWriteFirst || reviews.length >= total));
  if (mine && mine !== prefilledFrom) {
    setPrefilledFrom(mine);
    setStars(mine.stars);
    setBody(mine.body || "");
    setPhotos(mine.photos || []);
    setUnlockedByReview(true);
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (stars < 1 || stars > 5) {
      setError(t("error_invalid_stars"));
      return;
    }
    if (body.length < 10) {
      setError(t("error_body_too_short"));
      return;
    }
    setSubmitting(true);
    try {
      // MEH-1428 chunk 2: the key is sent only when a token exists, so the
      // WhatsApp-click path posts exactly the body it always did.
      // MEH-3034: photo_urls goes with an opened review, so removing its last
      // photo ([]) removes it on the server too. MEH-3625: a form that never
      // loaded a review sends no empty list; one saved before (the read
      // failed, or it is on a later page) would lose its photos.
      const base = photos.length > 0 || prefilledFrom ? { stars, body, photo_urls: photos } : { stars, body };
      const payload = inviteToken ? { ...base, review_token: inviteToken } : base;
      const r = await api.post(`/producers/${producerId}/reviews`, payload);
      // MEH-3221: one review per user per business, so the previous one is
      // the row with the same id, or the one flagged mine.
      const isPrev = (x) => x.id === r.data.id || x.is_mine;
      const previous = reviews.find(isPrev);
      setReviews((prev) => [r.data, ...prev.filter((x) => !isPrev(x))]);
      setTotal((tt) => tt + (previous ? 0 : 1));
      // MEH-1337: keep the bars in step with the total — move the owner's own
      // star (edit) or add it (new review), so the five counts still sum to it.
      setRatingCounts((rc) => (rc ? shiftRatingCounts(rc, previous?.stars, r.data.stars) : rc));
      setShowForm(false);
      showToast.success(t("saved_toast"), { icon: <Star size={18} weight="fill" /> });
    } catch (err) {
      setError(detailToMessage(err.response?.data?.detail) || tError("generic"));
    } finally {
      setSubmitting(false);
    }
  };

  // MEH-1039: replace a single review in place after its owner reply saves.
  const handleReplySaved = (updated) => {
    setReviews((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  // The rows already here at once, then the remaining pages in order. A page
  // that fails shows «לנסות שוב» in the button's place, and it goes on from there.
  const hasMore = reviews.length > visibleCount || page < pages;
  /** @param {import("react").MouseEvent} [e] none on a retry */
  const handleShowAll = async (e) => {
    const byKeyboard = e?.detail === 0;
    showAll();
    for (let p = page + 1; p <= pages; p += 1) {
      if (!(await fetchPage(p))) return;
    }
    // The button is gone now; a keyboard reader goes on from the first new row.
    if (byKeyboard) {
      requestAnimationFrame(() => {
        const row = listRef.current?.children[visibleCount];
        if (row instanceof HTMLElement) row.focus();
      });
    }
  };

  const showSummary = total > 0 && avgRating > 0;
  // MEH-4452: the layout follows the total, not the counts' arrival. Without
  // the server's page the bars' column holds its place unseen while page 1 is
  // read, instead of turning the one-line summary into a 96px block after the
  // paint. A read that ends without counts (an error) drops it.
  const showDistribution = showSummary && total >= DISTRIBUTION_MIN && (ratingCounts !== null || loading);
  const anonymousFallback = t("anonymous_fallback");
  // MEH-3053: at zero reviews (no heading, no summary, no list) the invite row
  // is the first thing in the section. Its hairline + mt-8 then framed an
  // empty 80px band under the products list; the section's mt-12 is the gap.
  // MEH-3819: not gated on the read. The section mounts with the page now, and
  // at zero reviews its empty state is drawn at once; waiting for `!loading`
  // drew the invite with mt-8 + hairline first and moved it when the read ended.
  const inviteFirst = total === 0 && reviews.length === 0;

  return (
    <section ref={sectionRef} className="mt-12">
      {/* MEH-2634: no heading at zero reviews. MEH-2592 already removed the
          reader empty state, so the heading was announcing an absence on its
          own — «ביקורות» over nothing but the write hint. At zero the section
          is the one quiet line; the count parenthesis was already gated. */}
      {total > 0 && (
        <SectionHeading size="content" className="mb-6">
          {t("section_heading")}
          {/* MEH-4467: the summary line right below says the count itself. */}
          {!showSummary && <span className="text-base font-normal text-fg-muted ms-2">({total})</span>}
        </SectionHeading>
      )}

      {/* Rating summary block — only when ≥3 reviews */}
      {/* MEH-2592: the summary is one line — number · stars · count, aligned to
          the start (Airbnb / Google). The 150px centred box left the stars
          pushed to one side: StarRow is a dir="ltr" flex row, so in a centred
          block it hugged the left edge while the number sat in the middle. */}
      {showSummary && (
        <div
          className={showDistribution ? "flex items-center gap-6 mb-6" : "flex flex-wrap items-center gap-2.5 mb-6"}
          data-testid="reviews-summary"
        >
          {/* MEH-1337: with the bars, the number · stars · count stack into one
              column at the start, bars beside it (Google). Without, one line. */}
          <div className={showDistribution ? "flex shrink-0 flex-col items-start gap-1" : "contents"}>
            <p
              className={
                showDistribution
                  ? "font-headline-md text-4xl font-bold leading-none text-text"
                  : "font-headline-md text-2xl font-bold leading-none text-text"
              }
              dir="ltr"
            >
              {Number(avgRating).toFixed(1)}
            </p>
            <StarRow
              value={Number(avgRating)}
              size={showDistribution ? 14 : 18}
              ariaLabel={t("star_aria", { value: Number(avgRating).toFixed(1) })}
            />
            <p className="text-fg-muted text-sm">{t("summary_count", { count: total })}</p>
          </div>
          {showDistribution && <RatingDistribution counts={ratingCounts} total={total} t={t} />}
        </div>
      )}

      {/* Reviews list */}
      {/* MEH-3819: the section now mounts with the page, so its loading rows
          stand in for the list in place: one row per review that will show
          (up to the two the list opens with), and none for a business with no
          reviews — its empty state is drawn at once, and the read confirms it. */}
      {loading && reviews.length === 0 && total > 0 ? (
        <>
          {/* MEH-3871: rows in the real row's box, and the «הצג עוד» slot held
              when more reviews than the list opens with are coming, so the
              list arriving moves nothing below it. */}
          <SkeletonReviewRows count={Math.min(total, firstShown)} label={t("loading")} />
          {total > firstShown && <div className="mt-4 min-h-touch" aria-hidden="true" data-testid="reviews-show-more-slot" />}
        </>
      ) : loadError && reviews.length === 0 && total > 0 ? (
        <ListLoadError message={loadError} onRetry={() => fetchPage(1)} testId="reviews-load-error" className="py-6" />
      ) : reviews.length === 0 ? (
        // A preview shows what a customer sees, and its page may not be up yet:
        // «לשיתוף החנות שלכם» would share a page nobody can open.
        isOwner && !preview ? (
          <>
            {/* MEH-1114: owner-only marker — this empty state renders only for
                the producer owner (isOwner), never for readers. The eyebrow chip
                makes that explicit so the owner doesn't mistake this internal
                coaching copy for something customers see. */}
            <div className="mb-4 flex justify-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background-alt px-3 py-1 text-xs font-label-md text-fg-muted">
                <EyeSlash size={14} weight="regular" aria-hidden="true" />
                {t("owner_only_eyebrow")}
              </span>
            </div>
            <EmptyState
              icon={Star}
              title={t("owner_empty_title")}
              description={t("owner_empty_description")}
              ctaLabel={t("owner_empty_cta")}
              ctaHref="/producer/dashboard/insights"
            />
          </>
        ) : (
          // MEH-2592 (Sapir, 30/10): a reader sees NO empty state. The old
          // 48px Leaf + «עדיין אין ביקורות כאן.» announced the absence, and
          // before launch that was nearly every page. Google keeps only the
          // write-a-review affordance at zero reviews, Airbnb a one-liner; here
          // the section collapses to its heading and the write hint below
          // (login line / WhatsApp-gate line), which already says what a
          // reader can do. The owner's coaching state above is unchanged.
          null
        )
      ) : (
        <>
          <div ref={listRef} className="divide-y divide-border">
            {reviews.slice(0, visibleCount).map((review) => (
              <div key={review.id} tabIndex={-1} data-testid="review-item" className="bg-background py-6">
                {/* MEH-2592: initial circle · name + date, stars under the name —
                    the stars used to sit at the far edge of the screen, away
                    from the person who gave them. */}
                <div className="flex items-start gap-3 mb-3">
                  <ReviewInitial
                    seedKey={review.id}
                    letter={avatarInitial(formatName(review.user_name, anonymousFallback), "")}
                  />
                  <div className="min-w-0">
                    <p className="font-body-md font-semibold text-base text-text leading-snug [overflow-wrap:anywhere]">
                      <bdi>{formatName(review.user_name, anonymousFallback)}</bdi>
                      {formatReviewDate(review.created_at, locale) && (
                        <span className="ms-2 text-sm font-normal text-fg-muted">
                          {/* dir="ltr" on the date alone: on this span it made ms-2 a
                              left margin, and the date touched the name (MEH-4605).
                              The test id sits on the bdi, which carries the dir. */}
                          <bdi dir="ltr" data-testid="review-date">{formatReviewDate(review.created_at, locale)}</bdi>
                        </span>
                      )}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <StarRow
                        value={review.stars}
                        size={14}
                        ariaLabel={t("star_aria", { value: review.stars })}
                      />
                      {/* MEH-4127: the author received an order from this
                          business through the site (Amazon «Verified purchase»). */}
                      {review.ordered_here && (
                        <span data-testid="review-ordered-here">
                          <Badge size="sm">{t("ordered_here")}</Badge>
                        </span>
                      )}
                    </div>
                  </div>
                  {/* MEH-3260: ⋮ «דיווח על הביקורת» at the card's top-end. */}
                  <div className="ms-auto -mt-2 -me-2 shrink-0">
                    <ReviewReportMenu
                      review={review}
                      producerId={producerId}
                      authorName={formatName(review.user_name, anonymousFallback)}
                    />
                  </div>
                </div>
                {review.body && (
                  <p className="text-base text-text/85 leading-relaxed whitespace-pre-line" lang={hebrewLang(review.body)}>
                    {review.body}
                  </p>
                )}
                <ReviewPhotoRow
                  photos={review.photos}
                  authorName={formatName(review.user_name, anonymousFallback)}
                />
                {/* MEH-1039: business reply (display + owner edit). Endpoint
                    lands in CHUNK B (reviews.py, blocked on MEH-1001). */}
                <ReviewReply
                  review={review}
                  isOwner={isOwner}
                  onSaved={handleReplySaved}
                />
              </div>
            ))}
          </div>

          {loadError && hasMore && visibleCount > reviews.length ? (
            <ListLoadError message={loadError} onRetry={() => handleShowAll()} testId="reviews-more-error" className="py-6" />
          ) : hasMore && (
            // Centered CTA — justify-center is the direction-neutral horizontal-
            // center idiom (no physical props). Replaces the MEH-877 carousel.
            // One way only — no "show less" (MEH-1387 anti-pattern).
            // MEH-3052: the shared ShowMore — one look site-wide.
            <div className="mt-4">
              <ShowMore onClick={handleShowAll} busy={loading} label={t("show_all", { count: total })} />
            </div>
          )}
        </>
      )}

      {/* MEH-2999: who may write a review, as a card UNDER the reviews (was a
          quiet grey line, MEH-2592). Same gates: «login» for a visitor; «contact»
          for a logged-in, non-owner reader who has not contacted the business
          and holds no invite link — at zero reviews too. Nothing visible
          until /auth/me answers, or a signed-in reader sees the guest card for
          a second before it swaps (30/10). */}
      {/* MEH-3871: until /auth/me answers (it waits for hydration, MEH-3828,
          so seconds on a slow phone) the guest card holds its place unseen.
          Most readers are guests, so for them it only becomes visible; it
          used to mount from nothing and push the delivery section down.
          Accepted trade: a signed-in reader whose card is shorter (write
          mode) or absent (the owner on her own page) sees it close once. */}
      {authLoading ? (
        <div className="invisible" aria-hidden="true" inert={INERT_PRESENT} data-testid="reviews-write-hint-placeholder">
          <ReviewInviteCard
            mode="login"
            first={inviteFirst}
            loginNext={loginNext}
            producerId={producerId}
            producerName={producerName}
            testId="reviews-write-hint-held"
          />
        </div>
      ) : !user ? (
        <ReviewInviteCard
          mode="login"
          first={inviteFirst}
          loginNext={loginNext}
          producerId={producerId}
          producerName={producerName}
        />
      ) : user.producer_id === producerId ? null : !hasClickedWa && !inviteToken ? (
        <ReviewInviteCard
          mode="contact"
          waiting={!firstReadDone}
          first={inviteFirst}
          producerId={producerId}
          producerName={producerName}
        />
      ) : showForm ? (
          // 13/11/2026 (Sapir, option ד): no white box — the form opens IN
          // the Google row, the row's own stars are the rating picker.
          <form
            onSubmit={handleSubmit}
            className={inviteFirst ? "space-y-4" : "mt-8 border-t border-border pt-5 space-y-4"}
            data-testid="reviews-form"
          >
            <h3 className="sr-only">{t("form_heading")}</h3>
            <ReviewInviteCard
              mode="write"
              bare
              value={stars}
              onPick={setStars}
              testId="reviews-form-row"
              producerId={producerId}
              producerName={producerName}
            />
            <div>
              <label htmlFor="review-body" className="block text-sm text-text mb-1">
                {t("body_label")}
              </label>
              <Textarea inline size="sm"
                id="review-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={4}
                {...serverTextLimit(SHARED.field_max.ReviewCreateNested.body)}
                className="w-full resize-none"
                placeholder={t("body_placeholder")}
              />
              <p className="text-xs text-fg-muted mt-1">{body.length}/500</p>
            </div>
            {/* Above the photos: a picked photo is checked at once. */}
            <AiNotice kind="review" testId="reviews-form-notice" />
            {ownReviewKnown && <ReviewPhotoPicker value={photos} onChange={setPhotos} onBusy={setPhotoBusy} />}
            {error && (
              <InlineMessage>
                {uiNames(error)}
              </InlineMessage>
            )}
            <div className="flex items-center gap-4">
              <Button type="submit" size="sm" loading={submitting} disabled={photoBusy}>
                {t("submit")}
              </Button>
              <Pressable
                type="button"
                onClick={() => {
                  setShowForm(false);
                  // MEH-3034: photos picked and not sent are dropped with the form.
                  setPhotos(mine?.photos || []);
                }}
                className="min-h-touch min-w-touch inline-flex items-center justify-center text-sm text-fg-muted hover:text-text transition"
              >
                {t("cancel")}
              </Pressable>
            </div>
          </form>
        ) : (
        // Allowed to write, form closed: the same row; a star opens the form
        // with that rating (replaces the «כתבו ביקורת» pill above the list).
        <ReviewInviteCard
          mode="write"
          first={inviteFirst}
          value={stars}
          onPick={(n) => {
            setStars(n);
            openReviewForm();
          }}
          testId="reviews-write-row"
          producerId={producerId}
          producerName={producerName}
        />
      )}
    </section>
  );
}
