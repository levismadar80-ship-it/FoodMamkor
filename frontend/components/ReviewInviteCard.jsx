// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
import { ShieldCheck, Star, User } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import LoginPromptModal from "@/components/LoginPromptModal";
import { showToast } from "@/lib/toast";
import Pressable from "@/components/ui/Pressable";
import { scrollBehavior } from "@/lib/reduced-motion";

/**
 * Module:   ReviewInviteCard
 * Purpose:  The invitation to write a review, for a reader who cannot open the
 *           form yet. Google Maps' «Rate and review» row: a person circle, a
 *           question naming the business, five empty stars — straight on the
 *           page background under a hairline, no box — and one trust line.
 *           The star that is tapped is KEPT (sessionStorage) and pre-selected
 *           when the form opens after sign-in / contact, as on Google.
 * Does NOT: open the review form or decide who may write — ReviewsSection
 *           owns the gate (any contact channel, or the owner's invite link;
 *           server half in reviews.py, MEH-2204) and consumes the kept star
 *           (peekDraftStars, then clearDraftStars). Never shown to the owner.
 * Modes:
 *   "write"   — may write (contacted, or holds an invite link). The same row;
 *               a star opens the form with that rating, and inside the open
 *               form (bare) the stars ARE the rating picker.
 *   "login"   — guest. A star opens LoginPromptModal, which says why an
 *               account is needed before it sends anyone to /login (MEH-3130;
 *               it was a bare link to /login). «היכנסו» returns to this
 *               page's #reviews (ReviewsSection builds `loginNext`).
 *   "contact" — signed in, has not contacted the business yet. Each star
 *               scrolls to the contact card and a toast says why (MEH-3130;
 *               the scroll used to be silent). A toast, not a line here: the
 *               scroll moves this row off screen. While `waiting` (the server
 *               has not said yet whether she may write, MEH-4242) the tapped
 *               star lights up and nothing is said; the form opens on a yes,
 *               and the scroll + toast come on a no.
 * History:  MEH-2999 (creation) — replaced «התחברו וצרו קשר בוואטסאפ כדי
 *           לכתוב ביקורת». 13/11/2026 (Sapir, option ד): white card → the
 *           Google row; «קניתם אצלם?» → a question with the business name (not
 *           every business sells: workshops, events); the fine print → a
 *           trust line; a tapped star is no longer thrown away.
 */

const STAR_COUNT = 5;
const STAR_SIZE = 28;
// One «contact first» toast per burst of taps (toasts last ~4 s).
const TOAST_GAP_MS = 4000;
const DRAFT_KEY = (producerId) => `review_draft_stars_${producerId}`;

/** Remember the star a reader tapped before they were allowed to write. */
function saveDraftStars(producerId, value) {
  try {
    sessionStorage.setItem(DRAFT_KEY(producerId), String(value));
  } catch { /* full quota: the tapped star is not kept through sign-in */ }
}

/** Read the kept star without clearing it; 0 when none (or storage is blocked). */
export function peekDraftStars(producerId) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- restores a draft the visitor typed on this page earlier; the field it fills is already on screen
    const n = Number(sessionStorage.getItem(DRAFT_KEY(producerId)));
    if (n >= 1 && n <= STAR_COUNT) return n;
  } catch { /* cannot read: no star kept */ }
  return 0;
}

/** Forget the kept star (after the form opened with it). */
export function clearDraftStars(producerId) {
  try {
    sessionStorage.removeItem(DRAFT_KEY(producerId));
  } catch { /* cannot remove: the star may be offered once more */ }
}

/** The contact card renders twice (inline on phones, sidebar on desktop). */
function scrollToContactCard() {
  const cards = [
    .../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-testid="contact-card"]')),
  ];
  const visible = cards.find((el) => el.offsetParent !== null) || cards[0];
  visible?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
}

const STAR_TAP =
  "inline-flex min-h-touch min-w-touch items-center justify-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

function InviteStar({ value, lit, mode, producerId, ariaLabel, onHover, onPick, onAsk, pressed }) {
  const icon = (
    <Star
      size={STAR_SIZE}
      weight={lit ? "fill" : "regular"}
      className={lit ? "text-accent" : "text-fg-muted"}
      aria-hidden="true"
    />
  );
  const common = {
    "data-testid": `reviews-star-${value}`,
    "aria-label": ariaLabel,
    className: STAR_TAP,
    // A real mouse only: on touch a tap fires an emulated enter with no
    // leave, which left the stars lit after the tap (MEH-2418, same idea).
    onPointerEnter: (e) => {
      if (e.pointerType === "mouse") onHover(value);
    },
  };
  if (mode === "write") {
    return (
      <Pressable type="button" aria-pressed={pressed} onClick={() => onPick(value)} {...common}>
        {icon}
      </Pressable>
    );
  }
  return (
    <Pressable
      type="button"
      onClick={() => {
        saveDraftStars(producerId, value);
        onAsk(value);
      }}
      {...common}
    >
      {icon}
    </Pressable>
  );
}

/**
 * @param {object} p
 * @param {"login"|"contact"|"write"} p.mode  write = may write: a star calls
 *   onPick (opens the form / sets the rating); value = the chosen rating.
 * @param {boolean} [p.waiting]  mode contact: the server's answer is on its way.
 * @param {boolean} [p.bare]  inside the form, which draws the hairline itself.
 * @param {boolean} [p.first]  nothing above it in the section (zero reviews):
 *   no hairline and no top gap — they separate the row from reviews that
 *   are not there (MEH-3053).
 * @param {string} [p.loginNext]  path to return to after login (mode login).
 * @param {string|number} [p.producerId]
 * @param {string} [p.producerName]
 * @param {number} [p.value]  the chosen rating (mode write).
 * @param {(n: number) => void} [p.onPick]
 * @param {string} [p.testId]
 */
export default function ReviewInviteCard(p) {
  const { mode, loginNext, producerId, producerName, value = 0, onPick, bare, first, testId, waiting = false } = p;
  const t = useTranslations("reviews");
  const [hovered, setHovered] = useState(0);
  const [loginOpen, setLoginOpen] = useState(false);
  // The toast layer does not dedupe: fast repeat taps would stack copies.
  const lastToastRef = useRef(0);
  // MEH-4242: the star tapped while the answer is on its way (0 = none).
  const [waitingStar, setWaitingStar] = useState(0);
  // MEH-3130: a star the reader may not use yet says why. Guest → the shared
  // login prompt; signed in without a contact → contact card + a toast.
  const askForContact = () => {
    scrollToContactCard();
    const now = Date.now();
    if (now - lastToastRef.current < TOAST_GAP_MS) return;
    lastToastRef.current = now;
    showToast.info(t("contact_first_toast"));
  };
  const onAsk = (star) => {
    if (mode === "login") setLoginOpen(true);
    else if (waiting) setWaitingStar(star);
    else askForContact();
  };
  // The answer was no: say so now, for the star tapped meanwhile. On a yes
  // ReviewsSection has already replaced this row with the form.
  const askNow = mode === "contact" && !waiting && waitingStar > 0;
  useEffect(() => {
    if (askNow) askForContact();
  }, [askNow]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the answer arrives
  // MEH-4301 (Sapir 04/12): on the business page the name is already in the
  // page head and in the assistant box right above, so the visible line is a
  // bare «איך היה?». The star group keeps the name in its label, so a screen
  // reader landing on it still hears whose stars they are.
  const title = t("invite_title", { name: producerName || "" });
  const visibleTitle = t("invite_title_on_page");
  const shown = hovered || (mode === "write" ? value : waiting ? waitingStar : 0);
  return (
    <div
      className={bare || first ? "" : "mt-8 border-t border-border pt-5"}
      data-testid={testId || "reviews-write-hint"}
      data-mode={mode}
    >
      <div className="flex flex-wrap items-center gap-3.5">
        <span
          className="flex h-12 w-12 flex-none items-center justify-center rounded-full bg-background-alt text-fg-muted"
          aria-hidden="true"
        >
          <User size={24} />
        </span>
        <div className="min-w-0 flex-auto basis-[220px]">
          <p className="font-body-md text-base font-bold text-text" data-testid="reviews-invite-title">{visibleTitle}</p>
          {/* -ms-2 on the outer box (page direction) lines the first star's
              edge up with the title: 44px tap − 28px icon = 8px each side. */}
          <div className="-ms-2 mt-0.5">
          <div
            className="inline-flex"
            dir="ltr"
            role="group"
            aria-label={title}
            data-testid="reviews-invite-stars"
            onPointerLeave={() => setHovered(0)}
          >
            {Array.from({ length: STAR_COUNT }, (_, i) => (
              <InviteStar
                key={i}
                value={i + 1}
                lit={i < shown}
                pressed={mode === "write" ? value === i + 1 : undefined}
                onPick={onPick}
                mode={mode}
                onAsk={onAsk}
                producerId={producerId}
                ariaLabel={t("star_aria", { value: i + 1 })}
                onHover={setHovered}
              />
            ))}
          </div>
          </div>
        </div>
      </div>
      {mode !== "write" && (
        <p className="mt-2 flex items-center gap-1.5 text-sm text-fg-muted">
          <ShieldCheck size={16} className="flex-none text-primary" aria-hidden="true" />
          {t("invite_hint")}
        </p>
      )}
      {mode === "login" && (
        <LoginPromptModal
          open={loginOpen}
          reason="review"
          onClose={() => setLoginOpen(false)}
          title={t("login_prompt_title")}
          message={t("login_prompt_message")}
          nextPath={loginNext || "/"}
        />
      )}
    </div>
  );
}
