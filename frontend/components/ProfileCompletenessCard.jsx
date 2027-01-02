// @ts-check
"use client";

import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { Check, ArrowRight, CaretLeft } from "@phosphor-icons/react";
import { producerCompleteness, COMPLETENESS_FIELDS } from "@/lib/producer-completeness";
import StepMark from "@/components/dashboard/StepMark";
import PhoneVerifyCard from "@/components/PhoneVerifyCard";
import { useResendVerification } from "@/lib/use-resend-verification";
import InlineMessage from "@/components/ui/InlineMessage";
import MarkedText from "@/components/ui/MarkedText";
import Heading from "@/components/ui/Heading";
import DismissHintMenu from "@/components/DismissHintMenu";
import DismissHintNotice from "@/components/DismissHintNotice";
import useDismissedHints from "@/hooks/useDismissedHints";
import DismissedHintsFooter from "@/components/DismissedHintsFooter";
import {
  MISSING_CATEGORY,
  MISSING_EMAIL_VERIFIED,
  MISSING_IMAGE,
  MISSING_LOCATION,
  MISSING_PHONE_VERIFIED,
  MISSING_PRODUCT,
  MISSING_RECEIVING,
  hasWorkshops,
  isDeliveryOnly as gateDeliveryOnly,
  receivingAnchor,
  submissionMissingItems,
} from "@/lib/submission-gate";
import { licenseMissingForProfile } from "@/lib/license-required-categories";
import Button, { buttonLook } from "@/components/ui/Button";
import { useSavedGaps } from "@/lib/presence-saved";

/**
 * ProfileCompletenessCard — MEH-288.
 *
 * Module:   ProfileCompletenessCard
 * Purpose:  Surface a clear onboarding path to the business owner at the top
 *           of /producer/dashboard as a 7-step checklist (photo →
 *           categories+location → first product → primary contact → WhatsApp
 *           verification → opening hours → owner photo, MEH-3032) so a brand-new producer sees concrete next steps instead of
 *           three 0/0/0 analytics cards. Read-only consumer of the shared
 *           completeness heuristic.
 * Does NOT: own the completeness logic — that lives in
 *           lib/producer-completeness.js (heuristic; never edited here) and is
 *           shared with the admin producers list. Does not mutate producer data
 *           or hit any API. The products step is card-only (MEH-1106 B1) —
 *           it never enters the shared heuristic, so the admin list is
 *           unaffected. Does not touch ChangesRequestedBanner (separate admin
 *           channel).
 * Related:  app/[locale]/producer/dashboard/page.js (mount, above analytics);
 *           lib/producer-completeness.js:24 (the heuristic);
 *           lib/badges.js:125 (PRODUCTS_MIN=3 — the auto-badge threshold, now
 *           DECOUPLED from this checklist's CHECKLIST_PRODUCTS_MIN=1, MEH-1238);
 *           app/[locale]/producer/dashboard/edit/page.js (deep-link anchors).
 * History:  MEH-288 (creation) — unblocks MEH-290 onboarding-tour step 1.
 *           MEH-897 (state-progressive checklist). MEH-1092 (F3 de-red).
 *           MEH-1106 (4-step checklist; card-only products step, B1).
 *           MEH-1238 (checklist products step 3→1; badge threshold unchanged).
 *           MEH-1895 (hours as the 5th step; the ring's divisor became
 *           steps.length, closing the gap MEH-1884 left — the card mounted for
 *           missing hours while showing 4/4 green).
 *           MEH-4407 (a row the owner's presence check on this device also
 *           found missing says so).
 *           MEH-3659 (one checklist: ring, chips, next-step box and bottom CTA
 *           removed; draft mode lists only what blocks «שליחה לבדיקה»).
 *
 * States:
 *   draft                — the submit gate only (details · image · product ·
 *                          WhatsApp), «N מתוך M», the first undone row open
 *                          (the WhatsApp row hosts the OTP card); the submit
 *                          button (footer) shows once every row is done.
 *   improve, complete    — collapses to a single confirmation line.
 *   improve, incomplete  — «לשפר את העמוד», «N מתוך M» over the 7 steps, the
 *                          first undone row open with one «להשלמה» link.
 *                          Never red (MEH-1092).
 */

// The checklist steps drive the «N מתוך M» counter (goal-gradient). Named per
// exec §10. Steps ①②④⑤ derive from the shared heuristic (image, category+city+
// location, contact, hours); step ③ (products) is card-only per MEH-1106 B1.
//
// MEH-1895: the count is NOT a constant any more. It was `STEP_COUNT = 4`,
// which meant adding a step silently produced percentages over 100 — and,
// worse, left the card mounting for a missing field it could not name.
// `steps.length` is the single source; there is nothing left to keep in sync.

// MEH-1238: the checklist products step is DECOUPLED from the badge threshold.
// badges.js:125 PRODUCTS_MIN = 3 stays as the auto-badge rule (intentionally
// left untouched), but a business with a single product must be able to reach
// 100% on the onboarding checklist — a step that can never complete kills the
// goal-gradient effect (Sapir decision 16/07). Checklist = minimum to activate,
// not the ideal. So the checklist requires 1; the badge still requires 3.
const CHECKLIST_PRODUCTS_MIN = 1;

// Canonical profile-editor hub. Every business field is editable here; the
// per-step deep-links target section anchors added on the edit page
// (edit/page.js — id="profile-*"). Named per exec §10.
const EDIT_HUB = "/producer/dashboard/edit";

// Build the checklist steps from the shared heuristic + the card-only
// products signal. Each step: { key, done, href }.
function buildSteps(producer, missingLabels) {
  // MEH-213: delivery-only producers have no lat/lng — the location field is
  // `delivery` (areas) instead of `coords`. Mirror the heuristic's own split
  // (lib/producer-completeness.js:26) so the location step matches what the
  // heuristic actually flags for this producer shape.
  const isDeliveryOnly =
    producer.has_physical_location === false && producer.offers_delivery;
  const locationSlug = isDeliveryOnly ? "delivery" : "coords";

  // Card-only products signal (MEH-1106 B1). /producers/me joinloads the
  // products relation (producer_me.py:69) so the array length is the reliable
  // source; the scalar products_count is a listing-serializer field that
  // defaults to 0 here, so it's only a fallback.
  const productsCount = Array.isArray(producer.products)
    ? producer.products.length
    : producer.products_count ?? 0;

  const has = (slug) => !missingLabels.has(COMPLETENESS_FIELDS[slug]);

  // MEH-2100: `required` marks the items the SUBMIT GATE blocks on
  // (backend/app/services/submission_gate.py), as distinct from the ones that
  // only move the completeness ring. Opening hours are the single recommended
  // step — Google precedent, Sapir 16/08 — and a business can be sent for
  // review without them.
  //
  // CONTACT IS REQUIRED, BUT `has("contact")` IS NOT THE GATE'S CONDITION.
  // This comment previously justified the flag with "there is nothing to
  // verify without a phone" — true, and not what the gate checks. The gate
  // blocks on `phone_verified`; `has("contact")` is
  // `p.phone || p.instagram` (producer-completeness.js:74), so an
  // Instagram-only business satisfies it with no phone at all, and a business
  // that typed a phone but never ran the OTP satisfies it too.
  //
  // The consequence is a real one and it is NOT fixed here: a business that
  // typed a phone but never ran the OTP reads «פרטי קשר ✓ חובה» in this
  // checklist while the banner below it still blocks on «אימות וואטסאפ». Two
  // surfaces on one page, disagreeing about whether a required item is done.
  //
  // Conjoining this row's done-signal with `phone_verified` was tried and
  // REVERTED, because it is not the small fix it looks like: `done` feeds
  // `doneCount`, the percentage, the ring, and the `isComplete` collapse, so
  // the change lowers the completeness score of every producer with an
  // unverified phone and reddened 12 existing assertions in
  // ProfileCompletenessCard.test.jsx. That is a product decision about what
  // the ring measures, which MEH-2100 has no mandate over — and rewriting a
  // dozen fixtures to match would have hidden it.
  //
  // The alternative, retitling the step so it stops implying gate-readiness,
  // is user-facing copy and belongs to Sapir (workflow rule 22). Raised on
  // the PR with both options rather than silently picking one.
  // .claude/rules/labels.md is the frame: a label must not over-claim, and
  // this one currently does.
  return [
    { key: "image", done: has("image"), required: true, href: `${EDIT_HUB}#profile-images` },
    {
      key: "location",
      required: true,
      // "Categories + location" = category filled AND the location pair
      // (city + coords/delivery) filled.
      done: has("category") && has("city") && has(locationSlug),
      // MEH-1165 item 4: was #profile-categories — the location row must land
      // on the location editor, not the categories card. MEH-2058: the
      // owner-facing coords editor is LocationsEditor (#locations,
      // edit/page.js KEY_TO_ANCHOR) — the old #location target
      // (LocationCard, the duplicate map-pin editor) was deleted.
      href: `${EDIT_HUB}#locations`,
    },
    {
      key: "products",
      // MEH-4467: one label for this item everywhere, and it names a workshop.
      gateLabel: MISSING_PRODUCT,
      required: true,
      // MEH-4423: a workshop counts as the offering, as in the submit gate.
      done: productsCount >= CHECKLIST_PRODUCTS_MIN || hasWorkshops(producer),
      href: `${EDIT_HUB}#profile-products`,
    },
    { key: "contact", done: has("contact"), required: true, href: `${EDIT_HUB}#profile-contact` },
    {
      // MEH-2100, Sapir 16/08 — the SPLIT that resolves the contact/gate
      // mismatch, and it is deliberately neither of the two options that were
      // on the table.
      //
      // The problem: the submit gate blocks on `phone_verified`, while
      // `has("contact")` is `p.phone || p.instagram`
      // (producer-completeness.js:74). So a business with a typed-but-
      // unverified number — or with Instagram and no phone at all — read
      // «פרטי קשר ✓ חובה» here while the banner below still blocked her.
      //
      // Conjoining the two was rejected: `done` feeds doneCount, the
      // percentage, the ring and the isComplete collapse, so it would have
      // silently demoted every producer who had legitimately supplied contact
      // details. Retitling the row was rejected too — it would have made an
      // earned ✓ disappear. Both options paid for the fix by taking something
      // away from a business that had done nothing wrong.
      //
      // Splitting costs nothing instead: presence keeps its ✓, verification
      // gets its own row, and the two stop pretending to be one fact.
      key: "phone_verified",
      required: true,
      done: !!producer?.phone_verified,
      // The OTP card lives in the dashboard banner, not the edit hub. The
      // draft banner is the only carrier of this anchor since the second one
      // went with the `pending_whatsapp` status, removed in MEH-2124.
      href: "#phone-verify",
    },
    // MEH-1895: hours reads the SAME heuristic slug that mounts this card
    // (producer-completeness.js, MEH-1884) — no second condition to drift.
    //
    // MEH-3790: the anchor is `#hours` again. MEH-2142 had moved it to
    // `#locations` when store hours lived in each location's form; they now
    // live in the one «שעות» card (HoursCard.jsx), and `#hours` is registered
    // in ANCHOR_TO_KEY (lib/dashboard-edit-anchors.js) and opens it.
    {
      key: "hours",
      done: has("hours"),
      required: false,
      href: `${EDIT_HUB}#hours`,
      // MEH-4463: a market stand or a by-appointment workshop has no fixed
      // hours — «לא רלוונטי לעסק שלנו» takes the row out of the count.
      dismissKey: "checklist:hours",
    },
    // MEH-3032: the owner's own photo — the face on the public OwnerCard
    // (Airbnb «meet your host», Etsy «meet the owner»). Recommended, and
    // card-only like products (MEH-1106 B1): it never enters the shared
    // heuristic, so the admin list, the QR-card gate and the dashboard's
    // isComplete are unaffected. Same trim as OwnerCard.jsx:42 reads it with.
    {
      key: "owner_photo",
      done: !!producer.owner_photo_url?.trim(),
      required: false,
      href: `${EDIT_HUB}#owner-story`,
      dismissKey: "checklist:owner_photo",
    },
  ];
}

// MEH-3659: the draft checklist. Rows come from the SUBMIT GATE
// (lib/submission-gate.js, the client mirror of submission_gate.py), so a
// business in draft sees exactly what blocks «שליחה לבדיקה» and nothing else —
// the recommended items wait for «לשפר את העמוד» after she submits
// (Shopify setup guide / Airbnb: only what blocks publishing, before publishing).
// Category + location share one «פרטי העסק» row; it opens only if one is missing.
// MEH-3697: a business with a place to visit gets its town's centre as an
// approximate point at signup (producer_queries.create_primary_branch_location,
// MEH-2480), so its location is there. A delivery-only business is not: the
// delivery cities left the form (MEH-2640), so right after signup its location
// is missing — and «פרטי העסק», which she has just filled, would tell her
// nothing. When only the location is missing the row reads the banner's
// «מיקום או אזורי משלוח» instead (same key, no new copy).
function buildDraftRows(producer) {
  const missing = new Set(submissionMissingItems(producer));
  const categoryMissing = missing.has(MISSING_CATEGORY);
  const locationMissing = missing.has(MISSING_LOCATION);
  const locationHref = gateDeliveryOnly(producer)
    ? `${EDIT_HUB}#delivery`
    : `${EDIT_HUB}#locations`;
  return [
    {
      key: "details",
      done: !categoryMissing && !locationMissing,
      gateLabel: !categoryMissing && locationMissing ? MISSING_LOCATION : undefined,
      href: categoryMissing ? `${EDIT_HUB}#profile-categories` : locationHref,
    },
    // MEH-4467: only while it is missing, like the email row. Most sign-ups
    // answer it with one tick, so a permanent row would be one more line.
    ...(missing.has(MISSING_RECEIVING)
      ? [{ key: MISSING_RECEIVING, gateLabel: MISSING_RECEIVING, done: false, href: `${EDIT_HUB}#${receivingAnchor(producer)}` }]
      : []),
    { key: "image", done: !missing.has(MISSING_IMAGE), href: `${EDIT_HUB}#profile-images` },
    { key: "product", gateLabel: MISSING_PRODUCT, done: !missing.has(MISSING_PRODUCT), href: `${EDIT_HUB}#profile-products` },
    // The OTP card opens inside this row — no navigation.
    { key: "phone_verified", done: !missing.has(MISSING_PHONE_VERIFIED), inline: true },
    // MEH-3660: only while the owner's email is unconfirmed (a Google signup
    // never sees it). Last in the list, and open from the start.
    ...(missing.has(MISSING_EMAIL_VERIFIED) ? [{ key: "email_verified", done: false, inline: true }] : []),
  ];
}

/** The open email row: one resend button, then «✓ נשלח» (MEH-3660). */
function EmailResend({ t }) {
  // «✓ נשלח» is the site's resend wording; one key for it (MEH-3657).
  const tVerify = useTranslations("auth.verify");
  const { resendSent, resendSending, resendError, handleResend } = useResendVerification();
  if (resendSent) {
    return (
      <p className="text-sm text-primary font-medium" data-testid="completeness-email-sent" role="status">
        <MarkedText mark="done">{tVerify("sent")}</MarkedText>
      </p>
    );
  }
  // A failed send (429, network) keeps the button: the message says why, and
  // the owner can try again without reloading the dashboard.
  return (
    <div className="flex flex-col items-start gap-2">
      {resendError && (
        <InlineMessage data-testid="completeness-email-error">{resendError}</InlineMessage>
      )}
      {/* Outlined, like the code button above it: the row is always open, and
          the filled button belongs to the next step. */}
      <Button
        variant="outlined"
        onClick={handleResend}
        loading={resendSending}
        className="w-full sm:w-auto"
        data-testid="completeness-email-resend"
      >
        {t("email_resend")}
      </Button>
    </div>
  );
}

const ROW_LINK =
  "flex flex-1 items-center gap-2 text-sm rounded-sm -mx-2 px-2 py-1.5 min-h-touch md:min-h-0 hover:bg-primary/5 transition-colors focus-ring";
const PRIMARY_BTN =
  "inline-flex items-center justify-center gap-2 min-h-touch px-5 rounded-full font-medium bg-action-primary hover:bg-action-primary-hover text-white transition-colors focus-ring";

/** Draft rows whose label lives under dashboard.producer.draft.missing. */
const SHARED_GATE_LABELS = new Set(["phone_verified", "email_verified"]);

/**
 * One list for both modes. Done rows: a full ✓ + label (still a link, so she can
 * edit). The FIRST row not done is the open one — tinted, with one button
 * (or, for the WhatsApp row, the OTP card itself). Every other row not done is
 * a plain label link. One open row at a time is the Shopify setup-guide shape; the
 * WhatsApp code row (MEH-3886) and the email row are the exceptions: both stay
 * open while undone.
 */
/** Checklist row → the presence-check question that found it missing (MEH-4407).
 * Not the photos: the check asks about photos on Google Maps, not on this page. */
const CHECK_QUESTION = { products: "products", product: "products", hours: "hours" };

/** «לא רלוונטי לעסק שלנו» under a recommended row (MEH-4463). */
const canDismiss = (row, onDismiss) => Boolean(onDismiss && row.dismissKey && !row.done);

function DismissRow({ row, onDismiss, text }) {
  if (!canDismiss(row, onDismiss)) return null;
  return <DismissHintMenu item={text} onDismiss={() => onDismiss(row.dismissKey)} testId={`completeness-dismiss-${row.key}`} />;
}

/** MEH-3745: hover is the only cue a row is a link, and a phone has no hover. */
function RowCaret({ done }) {
  return (
    <CaretLeft
      size={14}
      aria-hidden="true"
      data-testid="row-caret"
      className={`ms-auto shrink-0 ltr:rotate-180 ${done ? "text-fg-muted" : "text-primary"}`}
    />
  );
}

/** The presence check found this one missing (MEH-4407). */
function CheckNote({ row, checkGaps, t }) {
  if (row.done || !checkGaps.includes(CHECK_QUESTION[row.key])) return null;
  return <span className="block text-xs font-normal text-fg-muted" data-testid={`completeness-check-${row.key}`}>{t("from_check")}</span>;
}

/**
 * MEH-3886: the WhatsApp code row is always open while undone. It
 * depends on no other step, and as a grey line behind «מוצר» it left an
 * owner with no button to press (Farmerim, 26/11). Google Business
 * Profile and Airbnb keep their verify action reachable at any point.
 * The email row too (23/12): sign-up ends with «not arrived? send it
 * again from the dashboard», and VerifyBanner leaves the job to this row.
 */
const opensWhileUndone = (row) => SHARED_GATE_LABELS.has(row.key) && !row.done;

function Checklist({ rows, label, labelOf, t, openContent = undefined, onDismiss = undefined, checkGaps = [], quiet = false }) {
  const openKey = rows.find((r) => !r.done)?.key;
  const anyMenu = rows.some((r) => canDismiss(r, onDismiss));
  return (
    <ul className="mt-4 space-y-1" aria-label={label} data-testid="completeness-list">
      {rows.map((r) => {
        const text = labelOf(r);
        const note = <CheckNote row={r} checkGaps={checkGaps} t={t} />;
        const status = <span className="sr-only">{t(r.done ? "checklist_done" : "checklist_todo")}</span>;
        if (r.key === openKey || (openContent && opensWhileUndone(r))) {
          // One filled button per card (visual review on #8046, 27/12): the
          // first open row holds it; a verify row kept open behind it stays
          // reachable at secondary emphasis.
          const first = r.key === openKey;
          return (
            <li
              key={r.key}
              // MEH-3659: only the draft row hosts the OTP card; in improve mode
              // #phone-verify belongs to the dashboard's reverify wrapper.
              id={openContent && r.key === "phone_verified" ? "phone-verify" : undefined}
              data-testid={`completeness-open-${r.key}`}
              data-first={first}
              className={`${first ? "bg-primary/5 border-primary/20" : "border-border"} border rounded-md p-4 my-2`}
            >
              <div className="flex items-start gap-2">
                <p className="flex flex-1 items-center gap-2 text-sm font-semibold text-text">
                  <StepMark done={false} />
                  <span>{text}{note}</span>
                  {status}
                </p>
                <DismissRow row={r} onDismiss={onDismiss} text={text} />
              </div>
              <div className="mt-3">
                {openContent?.(r, first) ?? (
                  <Link href={r.href} className={quiet ? buttonLook("outlined") : PRIMARY_BTN} data-testid={`completeness-open-cta-${r.key}`}>
                    {t("open_cta")}
                    <ArrowRight size={16} weight="bold" aria-hidden="true" className="rtl:rotate-180" />
                  </Link>
                )}
              </div>
            </li>
          );
        }
        return (
          <li key={r.key} data-testid={`completeness-row-${r.key}`} data-done={r.done} className="flex items-center gap-1">
            {r.inline ? (
              <span className={ROW_LINK}>
                <StepMark done={r.done} />
                <span className={r.done ? "text-text" : "text-fg-muted"}>{text}</span>
                {status}
              </span>
            ) : (
              <Link href={r.href} className={ROW_LINK}>
                <StepMark done={r.done} />
                <span className={r.done ? "text-text" : "text-primary font-medium"}>{text}{note}</span>
                {status}
                <RowCaret done={r.done} />
              </Link>
            )}
            <DismissRow row={r} onDismiss={onDismiss} text={text} />
            {/* MEH-4467: the ⋮'s width is kept on a row without one, so the arrows stand in one line. */}
            {anyMenu && !canDismiss(r, onDismiss) && <span aria-hidden="true" className="w-11 shrink-0" />}
          </li>
        );
      })}
    </ul>
  );
}

/** A draft with every step done: the card says «הכול מוכן» and offers to send. @param {any} producer */
export const draftIsReady = (producer) => producer?.status === "draft" && buildDraftRows(producer).every((row) => row.done);

/** Title + «N מתוך M» — the one heading both modes share. */
function CardHead({ title, done, total, t, embedded = false }) {
  // MEH-4467: inside the welcome card the checklist is a sub-section (h3).
  // The stand-alone h2 stays literal so the MEH-3020 heading ratchet sees it.
  return (
    <>
      {embedded ? (
        <Heading level={3} variant="sans" aria-live="polite">
          {title}
        </Heading>
      ) : (
        <h2 className="font-headline-lg text-xl md:text-2xl font-bold text-text" aria-live="polite">
          {title}
        </h2>
      )}
      <p className="text-sm text-fg-muted mt-1" data-testid="completeness-counter">
        {t("counter", { done, total })}
      </p>
    </>
  );
}

// MEH-2883: `footer` — for a business in `draft`, the dashboard passes the
// submit action (DraftSubmitBanner variant="actions"). MEH-3659: it renders
// only once every row is done, under «הכול מוכן».
// MEH-4467: `embedded` — the welcome card hosts the checklist (Sapir 9/12,
// «כרטיס אחד»), so it drops its own card shell and its heading becomes an h3.
/** @param {{ producer: any, footer?: import("react").ReactNode, onPhoneVerified?: () => void, embedded?: boolean, quiet?: boolean, assistant?: import("react").ReactNode }} props quiet: a status card above holds the one filled button; assistant: a quiet line under the draft's head (OwnerAssistantNudge «link») */
export default function ProfileCompletenessCard({ producer, footer = null, onPhoneVerified, embedded = false, quiet = false, assistant = null }) {
  const shell = (/** @type {string} */ own) => (embedded ? "mt-4 border-t border-border pt-4" : own);
  const t = useTranslations("dashboard.producer.completeness");
  // Rows that are also gate codes read the banner's label, so one string has
  // one key (messages-hygiene guard, MEH-3657).
  const tMissing = useTranslations("dashboard.producer.draft.missing");
  const tQ = useTranslations("dashboard.producer.questions");
  // MEH-4463: tips she marked «לא רלוונטי לעסק שלנו», kept on the server.
  const dh = useDismissedHints(producer);
  const checkGaps = useSavedGaps();
  if (!producer) return null;

  if (producer.status === "draft") {
    const rows = buildDraftRows(producer);
    const doneCount = rows.filter((r) => r.done).length;
    const remaining = rows.length - doneCount;
    const ready = remaining === 0;
    return (
      <div
        data-testid="profile-completeness-card"
        data-mode="draft"
        className={shell("bg-background border border-border rounded-lg p-6 md:p-8 mb-8")}
      >
        <CardHead
          title={ready ? t("draft_ready") : t("draft_headline", { count: remaining })}
          done={doneCount}
          total={rows.length}
          t={t}
          embedded={embedded}
        />
        {!ready && assistant}
        <Checklist
          rows={rows}
          label={t("checklist_aria")}
          labelOf={(row) =>
            row.gateLabel ? tMissing(row.gateLabel)
              : SHARED_GATE_LABELS.has(row.key) ? tMissing(row.key)
                : t(`draft_steps.${row.key}`)}
          t={t}
          checkGaps={checkGaps}
          openContent={(r, first) =>
            r.key === "phone_verified" ? (
              <div data-testid="draft-phone-verify">
                <PhoneVerifyCard variant="inline" secondary={!first} phone={producer.phone} onVerified={() => onPhoneVerified?.()} />
              </div>
            ) : r.key === "email_verified" ? (
              <EmailResend t={t} />
            ) : null
          }
        />
        {/* Not a gate item: a licence-required category without a number can
            be submitted, but cannot be approved (MEH-3026). One line, a link
            to the licence card. */}
        {licenseMissingForProfile(producer) && (
          <Link
            href={`${EDIT_HUB}#license`}
            className="mt-3 inline-flex min-h-touch items-center text-sm text-primary text-link focus-ring rounded"
            data-testid="completeness-license-note"
          >
            {t("license_note")}
          </Link>
        )}
        {ready && footer && <div className="mt-5" data-testid="completeness-footer">{footer}</div>}
      </div>
    );
  }

  const { missing } = producerCompleteness(producer);
  // A dismissed recommended row leaves the list and the count. A required
  // row has no dismissKey, so it can never leave.
  const steps = buildSteps(producer, new Set(missing)).filter(
    (s) => !(s.dismissKey && !s.done && dh.isDismissed(s.dismissKey)),
  );
  const rowHidden = dh.lastHidden?.startsWith("checklist:") ? dh.lastHidden : null;
  const extras = (
    <>
      {rowHidden && (
        <DismissHintNotice text={tQ("row_hidden")} onUndo={dh.undo} testId="completeness-row-hidden" />
      )}
      <DismissedHintsFooter dh={dh} part="rest" />
    </>
  );
  const doneCount = steps.filter((s) => s.done).length;

  // Complete → collapse to a single confirmation line (the card never fully
  // disappears, per the locked design decision).
  if (doneCount === steps.length) {
    return (
      <div
        data-testid="profile-completeness-card"
        className={shell("bg-background border border-border rounded-lg px-6 py-4 mb-8")}
        role="status"
      >
        <div className="flex items-center gap-3">
          <Check size={20} weight="bold" className="text-primary shrink-0" aria-hidden="true" />
          <p className="font-headline-md text-base font-bold text-primary">
            {t("green_headline")}
          </p>
        </div>
        {extras}
        {footer && <div className="mt-4">{footer}</div>}
      </div>
    );
  }

  // MEH-3659: after submission — «לשפר את העמוד», N מתוך M, one open row.
  // The WhatsApp row stays a link to the reverify card on the dashboard.
  return (
    <div
      data-testid="profile-completeness-card"
      data-mode="improve"
      className={shell("bg-background border border-border rounded-lg p-6 md:p-8 mb-8")}
    >
      <CardHead title={t("improve_headline")} done={doneCount} total={steps.length} t={t} embedded={embedded} />
      <Checklist
        rows={steps}
        label={t("checklist_aria")}
        labelOf={(row) => (row.gateLabel ? tMissing(row.gateLabel) : t(`steps.${row.key}`))}
        t={t}
        onDismiss={dh.hide}
        checkGaps={checkGaps}
        quiet={quiet}
      />
      {extras}
      {footer && <div className="mt-6 border-t border-border pt-5">{footer}</div>}
    </div>
  );
}
