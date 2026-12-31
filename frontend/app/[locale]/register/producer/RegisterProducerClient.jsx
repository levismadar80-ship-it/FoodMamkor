// @ts-check
"use client";

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { Info, UserCircle } from "@phosphor-icons/react";
import api from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { renumberTitle, stepNumberOf } from "@/lib/wizard-step-numbers";
import { trackEvent } from "@/lib/analytics";
import { humanCheck, startHumanCheck } from "@/lib/human-check";
import CategoryRequestModal from "@/components/CategoryRequestModal";
import { Link } from "@/i18n/navigation";
import { submitRefusal } from "./submit-refusal";
import AccountStep from "./steps/AccountStep";
import DetailsStep from "./steps/DetailsStep";
import CategoryStep from "./steps/CategoryStep";
import StoryStep from "./steps/StoryStep";
import ConfirmUpgradedStep from "./steps/ConfirmUpgradedStep";
import ConfirmInboxStep from "./steps/ConfirmInboxStep";
import ImportOpener, { IMPORT_SCREENS, NOTHING_TYPED } from "./steps/ImportOpener";
import ImportEntry from "./steps/ImportEntry";
import { claimPendingImport, clearPendingImport, formFromScan, importConsentFields, savePendingImport } from "@/lib/signup-import";
import {
  CROSS_STEP_REQUIRED,
  STEP,
  fulfilmentBooleans,
  fulfilmentHasAxis,
  marketStandsForPayload,
  STEP_NAME,
  safeResumeStep,
  EMPTY_FORM,
} from "./registerProducerShared";
// MEH-4452: the MiniMap dynamic import that sat here was never rendered in
// this file (the confirmation map is mounted elsewhere); removed rather than
// moved to MiniMapLazy.
// Street-level framing for a "is this the right spot?" check. MiniMap's own
// default (14) is neighbourhood context for a business page — a different job.
const ADDRESS_CONFIRM_ZOOM = 16;
import { validateIsraeliPhone } from "@/lib/validators";
import { useAuth } from "@/lib/auth-context";
import { getPlaceholderSeason } from "@/lib/producer-description-placeholders";
import { licenseRequiringCategoryNames } from "@/lib/license-required-categories";
// MEH-1977: the draft's on-disk rules (envelope, 7-day expiry, what counts as
// content) live in one module so they can be tested without rendering this
// wizard. What is NOT there: which step a restored draft may land on — that
// depends on auth state, which only this component knows.
import {
  CONTACT_SESSION_KEY,
  DRAFT_KEY,
  hasDraftContent,
  packContact,
  packDraft,
  parseContact,
  parseDraft,
} from "@/lib/register-draft";
import { FARMER_DECLARATION_CATEGORIES } from "@/lib/farmer-declaration";
import BrandLoader from "@/components/BrandLoader";
import { showToast } from "@/lib/toast";
import { shareOrCopyText } from "@/lib/share-link";
import { useNow } from "@/lib/use-israel-today";
import Notice, { NoticeLine } from "@/components/ui/Notice";
import PageTitle from "@/components/ui/PageTitle";
import StatusPage from "@/components/StatusPage";
import AuthUnreachableState from "@/components/AuthUnreachableState";
import Pressable from "@/components/ui/Pressable";
import { useHistoryStep } from "@/lib/use-history-step";

// MEH-297: set once the signup opener was answered in this tab.

// MEH-3294: wizard constants and pure helpers live in ./registerProducerShared.

/**
 * Start the robot check on the steps that can end with the send; the tick
 * renews one gone old. @param {boolean} isUpgrade @param {number} step @param {boolean} agreed
 */
function useEarlyRobotCheck(isUpgrade, step, agreed) {
  const nearSend = !isUpgrade && (step === STEP.CATEGORY || step === STEP.STORY);
  useEffect(() => {
    if (nearSend) startHumanCheck("business_signup");
  }, [nearSend, agreed]);
}

function RegisterProducerPageFallback() {
  const t = useTranslations();
  return <BrandLoader label={t("auth.register.producer.loading_form")} className="max-w-2xl mx-auto px-4 py-12" />;
}

// MEH-2773: `kind` comes from the ROUTE, not from a control on the page.
// /register/producer → "producer"; /register/organizer → "organizer". The
// organizer door used to be a secondary line under the business CTA (MEH-2640),
// which showed every business owner a path that is not hers. Organizers now
// get their own link, which Sapir sends them directly.
const isConfirmStep = (s) => s === STEP.CONFIRM;

export default function RegisterProducerPage({ kind = "producer" }) {
  return (
    <Suspense fallback={<RegisterProducerPageFallback />}>
      <RegisterProducerPageBody routeKind={kind === "organizer" ? "organizer" : "producer"} />
    </Suspense>
  );
}

/** The account the business joins, and what a personal link filled in. */
function AccountNotice({ user, filledIn }) {
  const t = useTranslations();
  return (
    <Notice icon={UserCircle} className="mb-4" data-testid="register-account-notice">
      <NoticeLine>{t("auth.register.producer.upgrade_banner.connected_with", { email: user.email })}</NoticeLine>
      <NoticeLine>{t("auth.register.producer.upgrade_banner.attached_to_account")}</NoticeLine>
      {/* MEH-4138: registering ends a staff membership; say so before submit. */}
      {user.staff_of?.name && (
        <NoticeLine className="mt-1 font-medium" data-testid="register-upgrade-leaves-staff">
          {t("auth.register.producer.upgrade_banner.leaves_staff", { business: user.staff_of.name })}
        </NoticeLine>
      )}
      {filledIn && <NoticeLine className="mt-1">{t("auth.register.producer.prefill_notice")}</NoticeLine>}
    </Notice>
  );
}

function RegisterProducerPageBody({ routeKind }) {
  const routeIsOrganizer = routeKind === "organizer";
  const routePath = routeIsOrganizer ? "/register/organizer" : "/register/producer";
  const t = useTranslations();
  const tPassword = useTranslations("auth.passwordValidation");
  // MEH-2827 PR 8: «הזמינו בתי עסק» opens the phone's own share sheet. The
  // approved message keeps its words; its link travels as `url` (iOS then
  // shares a link card), the rest as text. No sheet → copy the link.
  const shareRegisterInvite = async () => {
    const msg = t("auth.register.producer.success.share_msg");
    const url = (msg.match(/https?:\/\/\S+/) || [])[0];
    const text = url ? msg.replace(url, "").trim() : msg;
    // MEH-2996: the site's one share sequence (lib/share-link.js).
    const outcome = await shareOrCopyText({ data: url ? { text, url } : { text }, copyText: url || msg });
    if (outcome === "copied") showToast.success(t("share.copied_toast"));
  };
  const router = useRouter();
  const params = useSearchParams();
  const prefillToken = params.get("prefill");
  const { user, loading: authLoading, authUnreachable, refreshUser } = useAuth();
  // MEH-143: if already logged in, skip account-creation step.
  const isUpgrade = !!user;
  // Initialize step from localStorage token so there's no flicker — auth
  // context loads async, but the token presence is synchronous.
  // Wrapped in try/catch — localStorage can throw on quota / private-mode.
  const [step, setStep] = useState(() => {
    try {
      // eslint-disable-next-line no-restricted-syntax -- the session token, read to send a request or pick a code path; it is never painted
      if (typeof window !== "undefined" && localStorage.getItem("token")) return STEP.DETAILS;
    } catch {
      // private browsing / storage disabled — fall through to step 1
    }
    return STEP.ACCOUNT;
  });
  // Sapir 22/12: the phone's own Back returns to the previous step instead of
  // leaving the sign-up. Every move the visitor makes (Next, «חזרה», a jump
  // to a missing field) goes through goToStep; the moves the screen makes by
  // itself (sign-in, resume, the sent form) keep setStep. The sent form stays
  // put on Back: the business is already registered, and a signed-in visitor
  // (Google, Apple) is not sent back to the account step.
  const parseStep = useCallback(
    (raw) => {
      const n = Number(raw);
      if (!Object.values(STEP).includes(n)) return null;
      return isUpgrade && n === STEP.ACCOUNT ? STEP.DETAILS : n;
    },
    [isUpgrade],
  );
  const clearStepErrors = () => {
    setStepError("");
    setError("");
  };
  const goToStep = useHistoryStep({ key: "step", step, setStep, parse: parseStep, isLocked: isConfirmStep, onPop: clearStepErrors });
  const [prefillApplied, setPrefillApplied] = useState(false);
  // Only a link that was found filled anything in; an unknown one says nothing (MEH-4467).
  const [prefillFilled, setPrefillFilled] = useState(false);
  // MEH-297: the import opener «כבר יש לכם אתר או תפריט?» opens from a row
  // at the top of the first step (ImportEntry); `imported` hides that row
  // once a read was applied.
  // MEH-4590: /join's «יש לכם אתר, תפריט או חנות בוולט?» links here with
  // ?import=1 and lands on the opener itself.
  const [importScreen, setImportScreen] = useState(
    /** @returns {import("./steps/ImportOpener").ImportScreen} */
    () => (params.get("import") === "1" && !prefillToken && routeKind !== "organizer" ? "choose" : "form"),
  );
  const [imported, setImported] = useState(false);
  // What the opener read. It stays here after «נראה טוב, ממשיכים», so the
  // phone's Back from the form finds the preview again.
  const [importRead, setImportRead] = useState(null);
  const [importTyped, setImportTyped] = useState(NOTHING_TYPED);
  const appliedRead = useRef(null);
  // MEH-3656: the MEH-994 pre-flight screen («לפני שמתחילים») is gone. It
  // was a whole screen of things to prepare before the first field — the
  // first of the six screens Sapir named as too much (MEH-3653). Its organizer
  // door is kept on the account step below; the rest lives on /join.
  // MEH-4467: through the shared read cache (the same key as the admin form),
  // read on mount instead of in a mount effect.
  const categoriesRead = useApi("/categories");
  const categories = useMemo(
    () => (Array.isArray(categoriesRead.data) ? categoriesRead.data : []),
    [categoriesRead.data],
  );
  // MEH-3193: a failed /categories left step 3 with no tiles and a required
  // choice nobody could make. Now it says so and offers a retry; while the
  // retry runs the error goes away, as before.
  const categoriesFailed =
    Boolean(categoriesRead.error) && categoriesRead.data === undefined && !categoriesRead.isValidating;
  const loadCategories = () => categoriesRead.mutate();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // MEH-1769: false on the server AND on the first client render, raised only
  // by the mount effect below once the storage read has resolved. That ordering
  // is what keeps the banner off a first paint entirely — there is no
  // pre-hydration frame in which it can appear and then vanish, so this is NOT
  // the accepted first-paint flash BusinessCtaLink.jsx documents for MEH-1489
  // (that one paints a default branch and swaps it; this one paints nothing).
  // Same shape as InstallPrompt.jsx: default hidden, storage read inside an
  // effect. Do not move this read into a lazy useState initialiser — that runs
  // during SSR too, where localStorage does not exist.
  const [showDraftBanner, setShowDraftBanner] = useState(false);
  const [form, setForm] = useState(() => ({ ...EMPTY_FORM, kind: routeKind }));
  const [stepError, setStepError] = useState("");
  // «הבא» was pressed on step 2: from here its marks follow the form, also after
  // going back a step, a restored draft or an import.
  const [detailsAttempted, setDetailsAttempted] = useState(false);
  // The CROSS_STEP_REQUIRED fields a gate has already checked. Only the names
  // are stored: `fieldErrors` below is derived from them and the form, so a
  // message can neither outlive its cause nor vanish before it is fixed.
  const [gatedFields, setGatedFields] = useState(/** @type {string[]} */ ([]));
  // MEH-1807: the element the NEXT render must focus. The id rides a ref and
  // only the sequence number is state, so requesting focus twice for the SAME
  // field still re-fires the effect and the effect never has to setState to
  // consume the request (no cascading render). requestFocus is called in the
  // same handler as setStep, so React batches both into one render and the
  // effect runs after the destination frame has mounted.
  const pendingFocusIdRef = useRef(null);
  const [focusRequestSeq, setFocusRequestSeq] = useState(0);
  // MEH-1807: true only while a FINAL-SUBMIT bounce is unresolved. A per-step
  // block sets fieldErrors too, but moves nobody — the summary's copy
  // ("הועברתם לשדה") would be a false statement there.
  const [submitBounced, setSubmitBounced] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  useEarlyRobotCheck(isUpgrade, step, agreedToTerms);
  // MEH-759 Chunk C (ADR-022 gate 2): the binding licensing declaration and
  // the conditional grower declaration are separate affirmative acts from the
  // ToS/privacy consent above (ADR-014 voice: first-person legal vs plural
  // chrome). Both fold into the single declaration_accepted bool — no new API
  // field. A distinct affirmative act = stronger evidentiary value (Brief Q1.4).
  const [declarationConfirmed, setDeclarationConfirmed] = useState(false);
  const [farmerConfirmed, setFarmerConfirmed] = useState(false);
  // MEH-3326: opt-in to a post on Mehamakor's Instagram and Facebook.
  // Optional and unticked by default; never gates the submit.
  const [socialConsent, setSocialConsent] = useState(false);
  const socialConsentBox = { checked: socialConsent, onChange: setSocialConsent };
  // MEH-328 Chunks C+D: emailExistsWarning (onBlur) + emailExistsSubmitError
  // (409 on submit) state both removed. Backend's non-upgrade path no longer
  // returns 409 (collisions return identical 200 ack); the duplicate-attempt
  // email is the only signal to the legitimate owner. Upgrade-path 409
  // ("user already has producer") flows through the existing `error` state.
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  // MEH-287: true when server confirms Twilio config is present (WhatsApp
  // expected to arrive). False → show dashboard-fallback banner on step 3.
  // MEH-328: only meaningful on the upgrade path (non-upgrade renders the
  // inbox-check screen which doesn't reference WhatsApp).
  const [whatsappSent, setWhatsappSent] = useState(true);
  // MEH-328 Chunk D: step-3 branch signal. True after a successful upgrade
  // (response had access_token); false after a successful non-upgrade
  // signup (response was the OWASP ack). Drives step-3 render branching.
  const [didUpgrade, setDidUpgrade] = useState(false);
  // MEH-1814: the post-submit screen OWNS the render from the moment the
  // submit succeeds. Set BEFORE refreshUser() so there is no render in which
  // the role has flipped to "producer" while this is still false — the two
  // updates are in program order, so React can never apply the later one
  // first. This is what makes the fix an ordering guarantee rather than a
  // race that usually wins.
  const [submitted, setSubmitted] = useState(false);
  // Sapir 22/12: the phone's Back walks the opener's screens too, down to the
  // form she opened it from. Once the form is sent there is nothing to return to.
  const parseImportScreen = (raw) => {
    if (!IMPORT_SCREENS.includes(raw)) return null;
    return raw === "preview" && !importRead ? "choose" : raw;
  };
  const goToImport = useHistoryStep({ key: "way", step: importScreen, setStep: setImportScreen, parse: parseImportScreen, isLocked: () => submitted });
  // MEH-532: seasonal placeholder is locked to the value at first render
  // so it doesn't flicker if the user crosses a season boundary mid-session.
  // Disabled flag is set when the seller picks "אני אכתוב אחר כך".
  const now = useNow();
  const [placeholderSeason] = useState(() => getPlaceholderSeason(now));
  const descriptionPlaceholder = t(`auth.register.producer.description_placeholder.${placeholderSeason}`);
  const [descriptionDisabled, setDescriptionDisabled] = useState(false);
  // MEH-619: snapshot of the user-typed description captured at the moment
  // they click "אני אכתוב אחר כך", so the matching "ערוך תיאור" undo link
  // can restore it. Plain ref (not state) — the value is read only inside
  // the undo handler; no re-render needed when it changes.
  const descriptionBeforeDisableRef = useRef("");
  const isOrganizer = form.kind === "organizer"; // MEH-2460

  // MEH-0000: every number a user SEES comes from a position in this array.
  //
  // The STEP enum stays the state machine — it is the single source for the
  // 3→5 re-index (MEH-847) and every comparison still uses it. What it is not
  // is a display value. Two steps are conditionally absent, and the enum cannot
  // know that:
  //   · an organizer never visits CATEGORY (MEH-2460), so /register/organizer
  //     showed «01 02 04» in the stepper and jumped «2.» → «4.» in the headings;
  //   · an upgrade (already signed in) starts past ACCOUNT, so its headings
  //     began at «2.».
  // Deriving from the visible position fixes both, and leaves the ordinary
  // business path byte-identical (1, 2, 3, 4).
  const visibleSteps = useMemo(
    () =>
      // MEH-3656: a business never visits STORY any more — it submits from
      // CATEGORY (MEH-3653: story, tagline and attribution move to the
      // dashboard). An organizer keeps STORY and never visits CATEGORY.
      [STEP.ACCOUNT, STEP.DETAILS, STEP.CATEGORY, STEP.STORY].filter(
        (s) =>
          !(isOrganizer && s === STEP.CATEGORY) &&
          !(!isOrganizer && s === STEP.STORY) &&
          !(isUpgrade && s === STEP.ACCOUNT),
      ),
    [isOrganizer, isUpgrade],
  );

  // Both helpers are pure and live in lib/wizard-step-numbers.js, so the digit
  // swap can be tested against the REAL approved Hebrew — this file's test mock
  // makes t(key) return the key path, which carries no number to swap.
  const stepNumber = (s) => stepNumberOf(visibleSteps, s);
  const numberedTitle = (title, s) => renumberTitle(title, stepNumber(s));
  // MEH-2640: the stored answer; the payload's booleans come from it.
  const fulfilment = form.fulfilment;
  // Sapir 22/11: signup no longer asks for the licence number — the dashboard
  // does (anchor #license). A licence-required category registers as
  // license_pending, so the backend's register-time 422 is skipped.
  const licenseRequired =
    !isOrganizer && licenseRequiringCategoryNames(categories, form.category_ids).length > 0;
  // MEH-1807: per-field messages for CROSS_STEP_REQUIRED, keyed by form field.
  // The fulfilment question is not in here: `crossStepErrors` below feeds the
  // submit-gate summary, which lists only these fields (MEH-2640).
  /** @type {Record<string, string>} */
  const fieldErrors = {};
  for (const c of CROSS_STEP_REQUIRED) {
    if (!gatedFields.includes(c.field) || !c.isMissing(form)) continue;
    const key = typeof c.messageKey === "function" ? c.messageKey(form) : c.messageKey;
    fieldErrors[c.field] = t(`auth.register.producer.validation.${key}`);
  }
  // MEH-1807: the phone field has two distinct error sources — the pre-existing
  // as-you-type format check (fires only once something is typed) and the new
  // required-gate message (fires on empty too). One derived string so the
  // aria-invalid / aria-describedby / border wiring has a single condition.
  const phoneErrorMessage =
    fieldErrors.phone ||
    (form.phone && !validateIsraeliPhone(form.phone)
      ? t("auth.register.producer.validation.phone_invalid")
      : "");
  // MEH-2640: addressConfirmed / addressConfirmLabel / addressCityMismatch
  // left with the address block. `form.address` and lat/lng stay in the form
  // shape (and in the payload, where the schema makes them optional) so the
  // upgrade path keeps its keys.
  // MEH-2915: a saved draft no longer does — address/lat/lng/address_city are
  // in DRAFT_OMITTED_FIELDS, so they live in form state for the session only.

  // MEH-1807: the GOV.UK-style summary next to "הצטרפו" is DERIVED from
  // fieldErrors rather than stored, so fixing a field removes its summary row
  // with no second piece of state to keep in sync.
  const crossStepErrors = Object.entries(fieldErrors);
  // «הועברתם לשדה» is true only on the step that owns one of those fields.
  const bounceShown =
    submitBounced && CROSS_STEP_REQUIRED.some((c) => c.step === step && fieldErrors[c.field]);
  // MEH-759 Chunk C: the grower declaration line is shown (and required) only
  // for the two agricultural categories. Name-match mirrors requiresProducerLicense
  // (IDs are seed-ordering-dependent; names are stable). Source: seed_data.py:15-16.
  const farmerDeclarationRequired =
    !isOrganizer &&
    categories
      .filter((c) => form.category_ids.includes(c.id))
      .some((c) => FARMER_DECLARATION_CATEGORIES.includes(c.name));

  // Sync step when auth resolves (user may load after initial render).
  // During render, when isUpgrade changes (MEH-4467: was an effect, which
  // painted one frame of the account step first).
  const [upgradeSeen, setUpgradeSeen] = useState(false);
  if (isUpgrade !== upgradeSeen) {
    setUpgradeSeen(isUpgrade);
    if (isUpgrade && step === STEP.ACCOUNT) setStep(STEP.DETAILS);
  }

  // MEH-435: funnel instrumentation. One effect covers every step transition
  // (forward, back, OAuth jump, and the CONFIRM landing) — DRY over
  // instrumenting each setStep call site. Gated on showPreflight so the first
  // "step_viewed" fires when the wizard actually opens, not on the pre-flight
  // intro screen. trackEvent is itself consent-gated + no-op unless a PostHog
  // key is set, so this is safe to fire unconditionally here.
  useEffect(() => {
    trackEvent("producer_register_step_viewed", { step: STEP_NAME[step] });
  }, [step]);

  // MEH-2138 chunk F: the wizard is ONE long page, so submitting from STORY
  // leaves the scroll position exactly where the seller left it. Measured at
  // 1440 on staging: docH 1493, viewport 900, scrollY 539 — the success screen
  // mounts entirely above the fold and she lands on the FOOTER, not on the
  // thing she just earned. (It is why MEH-2136's hierarchy fix read as a no-op
  // in the desktop before/after captures: the screen was correct and unseen.)
  //
  // One effect on `step`, not a call inside each branch. It began as a
  // CONFIRM-only effect for the reason below — CONFIRM renders two different
  // screens, the upgrade path and the inbox-check path, and a third added
  // later cannot forget this — and MEH-2927 widened it to every step change on
  // the same DRY argument: a frame added to the wizard later gets this for
  // free rather than having to remember it.
  //
  // `behavior: "instant"` is deliberate and is NOT the convention 20 lines
  // below, which omits `behavior` to defer to the stylesheet. That call moves
  // focus to an errored field mid-form, where a smooth ride is a sighted user
  // tracking WHERE the page went; here there is nothing to track — the
  // destination is a screen she has not seen yet, and an animated approach to
  // it is precisely what prefers-reduced-motion exists to suppress. "instant"
  // says that unconditionally instead of inheriting whatever `scroll-behavior`
  // happens to be on <html>. Precedent for the literal: ChipScrollRow.jsx:158.
  // MEH-2927 (pilot B3a): EVERY step change starts at the top of the new step,
  // not only CONFIRM. Measured at 390x844 before this: advancing ACCOUNT →
  // DETAILS kept `scrollY` at 460 and left the step heading at y=-330, so the
  // seller landed mid-form on a frame whose top she had never seen — four
  // fields and the step's own question were above her.
  // (Those numbers are the probe's output, quoted in the PR; the committed
  // frame qa-artifacts/MEH-2927/02-step2-on-entry-390-AFTER.webp is the same
  // view AFTER the fix. The before frame was not committed, so it is not
  // cited as though it were.)
  //
  // The ONE exception is a cross-step validation bounce. MEH-1807 sets
  // `pendingFocusIdRef` synchronously in `requestFocus`, BEFORE the `setStep`
  // that sends her back, then focuses the offending field and scrolls it to
  // `block: "center"`. Jumping to the top first would move the page out from
  // under that and land her above the error she was sent to fix. The ref is
  // still populated here because this effect is declared ABOVE the focus
  // effect, so it runs first in the same commit — do not reorder them.
  // Mount is not a step CHANGE, and scrolling there would be a no-op at best
  // and a fight with the browser's own scroll restoration on a back-navigation
  // at worst. A draft that resumes onto a later frame still scrolls, because
  // that `setStep` lands after this ref is already set.
  // Compares the previous step rather than arming a flag on first run: in
  // StrictMode (dev) the effect body runs twice on mount, so a "have I run
  // before" flag is set by the first invocation and the second one scrolls a
  // page nobody navigated. A previous-value comparison is false on both.
  // MEH-4467: a layout effect, so the jump comes before the new step is painted.
  // A step set after an await (the final send, a sign-in) is not a click any
  // more, so a plain effect ran one frame late: the shorter step was shown at
  // the old scroll position first, and the footer flashed on screen.
  const prevStepRef = useRef(step);
  useLayoutEffect(() => {
    const previous = prevStepRef.current;
    prevStepRef.current = step;
    if (previous === step) return;
    if (pendingFocusIdRef.current) return;
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [step]);

  // MEH-1807 (GOV.UK error-summary pattern): move focus to the offending field
  // so the seller lands ON it, not merely near it. The id is queried rather
  // than held in a ref because a cross-step bounce focuses a field that did not
  // exist in the DOM when the submit button was clicked.
  useEffect(() => {
    const targetId = pendingFocusIdRef.current;
    if (!targetId) return;
    pendingFocusIdRef.current = null;
    const el = document.getElementById(targetId);
    if (el) {
      el.focus();
      // No explicit `behavior`: passing "smooth" here would override CSS
      // scroll-behavior, including the `!important` reset globals.css:145 applies
      // under prefers-reduced-motion. Omitting it defers to the stylesheet.
      el.scrollIntoView?.({ block: "center" });
    }
  }, [focusRequestSeq]);

  // MEH-1489: the admin case is now handled by the early gate below (a terminal
  // "separate account for admin" screen), not a silent /admin redirect — same
  // intent as the auth.py:~477 403 backstop, surfaced up-front instead of at
  // submit. The producer case joins it (409 already_has_producer at submit).

  useEffect(() => {
    try {
      // eslint-disable-next-line no-restricted-syntax -- restores a draft the visitor typed on this page earlier; the field it fills is already on screen
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const draft = parseDraft(saved, Date.now());
        if (!draft) {
          // MEH-1977: expired, garbage, or a shape we no longer understand.
          // Deleting is the point rather than the cleanup — a draft holding a
          // seller's name, phone and address should not sit on a shared
          // machine indefinitely just because nobody came back for it.
          localStorage.removeItem(DRAFT_KEY);
        } else {
          // MEH-1977: a pre-envelope draft has no recoverable age, so it is
          // grandfathered exactly once — re-written as v2 stamped now, after
          // which it expires normally. See parseDraft's LEGACY note for why
          // this beats deleting it.
          if (draft.restamp) {
            localStorage.setItem(DRAFT_KEY, packDraft(draft.form, null, Date.now()));
          } else if (draft.stripped) {
            // MEH-2915: the draft on disk still carries fields the form no
            // longer accepts. parseDraft keeps them out of `form`, which is
            // what the seller sees; this rewrite is what takes them off the
            // device, without waiting for her next keystroke, a dismiss, or
            // the 7-day expiry.
            //
            // Re-packed at the draft's ORIGINAL savedAt, never Date.now():
            // stamping it now would restart MEH-1977's expiry for a draft
            // nobody touched — the same defect the setAndSave no-op guard
            // below exists to prevent.
            localStorage.setItem(
              DRAFT_KEY,
              packDraft(draft.form, draft.step, draft.savedAt),
            );
          }
          // MEH-1769: hasDraftContent replaces the 3-field truthiness test. An
          // empty-storage visit never reaches here at all (getItem returns
          // null); a draft that exists but holds nothing the seller typed no
          // longer earns a banner promising a "מילוי קודם".
          // MEH-4467 deliberate: a banner decided once from browser storage
          // after hydration. Reading it in render would differ from the
          // server HTML, and a live storage read (useSyncExternalStore) would
          // raise the banner while she types, since every keystroke saves.
          // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of browser storage after hydration; see the lines above
          if (hasDraftContent(draft.form)) setShowDraftBanner(true);
        }
      }
      // MEH-2915 follow-up: a fill that so far holds only her phone (or
      // name / email) lives in the tab session alone, and is offered back too.
      // eslint-disable-next-line no-restricted-syntax -- restores contact details the visitor typed in this tab; the fields it fills are already on screen
      if (Object.keys(parseContact(sessionStorage.getItem(CONTACT_SESSION_KEY))).length > 0) {
        setShowDraftBanner(true);
      }
    } catch { /* cannot read: no banner offering the saved contact details */ }
  }, []);

  // MEH-2915 follow-up (Sapir 09/12): a signed-in owner whose account already
  // has a phone gets it in the WhatsApp field, still editable, never over what
  // she typed (MEH-3112's rule). Read from `useAuth` like the rest of this
  // wizard; the account phone is never written to any storage from here.
  const accountPhone = typeof user?.phone === "string" ? user.phone.trim() : "";
  // Adjusted during render, not in an effect (react.dev «You Might Not Need an
  // Effect» → adjusting state when a prop changes): once per account phone.
  // Review (rule 5a): the field follows the ACCOUNT, not the first value — a
  // phone that is still exactly the previous account's prefill is replaced
  // (or emptied on sign-out), so one person's number never stays for the next.
  // What she typed is never touched. This is useAccountPrefill's rule
  // (MEH-3112); the hook itself is not used because it reads
  // useOptionalAuth, which this wizard's tests and gate do not provide.
  const [prefilledPhone, setPrefilledPhone] = useState("");
  if (accountPhone !== prefilledPhone) {
    const previous = prefilledPhone;
    setPrefilledPhone(accountPhone);
    setForm((prev) => {
      const typed = String(prev.phone || "").trim();
      if (typed && typed !== previous) return prev;
      return typed === accountPhone ? prev : { ...prev, phone: accountPhone };
    });
  }

  // MEH-22: admin-minted prefill token
  useEffect(() => {
    if (!prefillToken || prefillApplied) return;
    api
      .get(`/register/producer/prefill/${prefillToken}`)
      .then((r) => {
        const d = r.data || {};
        setForm((prev) => ({
          ...prev,
          producer_name: d.name ?? prev.producer_name,
          phone: d.phone ?? prev.phone,
        }));
        setPrefillFilled(true);
        setPrefillApplied(true);
      })
      .catch(() => setPrefillApplied(true));
  }, [prefillToken, prefillApplied]);

  // MEH-1977: `step` is captured so a resumed draft can land where the seller
  // left off. It is written on every field change, so it tracks the frame the
  // keystroke happened on — not the furthest frame ever reached, which would
  // promise progress the form fields do not actually hold.
  const saveDraft = (updated, atStep) => {
    try {
      localStorage.setItem(DRAFT_KEY, packDraft(updated, atStep, Date.now()));
    } catch { /* full quota: the draft is not kept, the form still works */ }
    // MEH-2915 follow-up: name / email / phone never enter the 7-day draft
    // above; they live in this tab only, so a reload no longer empties them.
    try {
      // Signed in, the wizard never shows the account frame: only the phone
      // is hers to type here, so only the phone is kept (review, rule 5a).
      const packed = packContact(user ? { phone: updated.phone } : updated);
      if (packed === "{}") sessionStorage.removeItem(CONTACT_SESSION_KEY);
      else sessionStorage.setItem(CONTACT_SESSION_KEY, packed);
    } catch { /* full quota: the contact details are not kept for this tab */ }
  };

  // MEH-297 + MEH-3457: the opener is answered. A scan fills the fields it
  // read (each one is still shown on its step); product rows wait in this
  // browser for her review on the dashboard (lib/signup-import.js).
  // The opener and the form swap in place, so she starts the form at its top.
  const closeOpener = () => {
    goToImport("form");
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const applyImport = (/** @type {import("./steps/ImportOpener").ImportRead} */ result) => {
    // Back to the preview and on again: the form holds this read already, and
    // filling it twice would write over what she corrected since.
    if (appliedRead.current === result) {
      closeOpener();
      return;
    }
    appliedRead.current = result;
    const { scan, rows, consentedAt, source = null, readInfo = null } = result;
    const import_consent = { consentedAt, sourceUrl: scan?.url ?? null };
    setAndSave((prev) => ({ ...(scan ? formFromScan(prev, scan) : prev), import_consent }));
    savePendingImport({ rows, sourceUrl: scan?.url ?? null, consentedAt, source, readInfo });
    trackEvent("producer_register_import", { kind: scan ? "link" : source ?? "menu", products: rows.length });
    setImported(true);
    closeOpener();
  };

  const clearContact = () => {
    try { sessionStorage.removeItem(CONTACT_SESSION_KEY); } catch { /* cannot remove: the details leave with the tab */ }
  };

  const restoreDraft = () => {
    // MEH-2915 follow-up: the tab-session contact fields come back with the
    // draft (and on their own when nothing else was typed yet).
    let contact = {};
    try {
      // eslint-disable-next-line no-restricted-syntax -- restores contact details the visitor typed in this tab; the fields it fills are already on screen
      contact = parseContact(sessionStorage.getItem(CONTACT_SESSION_KEY));
    } catch { /* cannot read: the contact fields stay empty */ }
    if (Object.keys(contact).length > 0) setForm((prev) => ({ ...prev, ...contact }));
    try {
      // eslint-disable-next-line no-restricted-syntax -- restores a draft the visitor typed on this page earlier; the field it fills is already on screen
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const draft = parseDraft(saved, Date.now());
        if (draft) {
          // MEH-2773: the route decides the kind, never the stored draft —
          // both routes share DRAFT_KEY, so a business draft restored on the
          // organizer link (or the reverse) must not switch the flow.
          setForm((prev) => ({ ...prev, ...draft.form, ...contact, kind: routeKind }));
          // MEH-1977: only ever forward, and only where the seller can
          // actually finish from — see safeResumeStep for why a signed-out
          // resume must still cross the account frame.
          let hasToken = false;
          // eslint-disable-next-line no-restricted-syntax -- the session token, read to send a request or pick a code path; it is never painted
          try { hasToken = Boolean(localStorage.getItem("token")); } catch { /* cannot read: treated as signed out */ }
          const resumeAt = safeResumeStep(draft.step, hasToken);
          // MEH-2915: the draft no longer carries a phone and nothing
          // prefills one, so a resume onto CATEGORY or STORY would hand her a
          // frame she can complete and then bounce at submit — back to
          // DETAILS, onto a required field she never saw go empty
          // (CROSS_STEP_REQUIRED, the gate at the «הצטרפו» handler). Landing
          // on the frame that owns the missing field is the honest stop.
          const cappedResume =
            resumeAt && !validateIsraeliPhone(contact.phone ?? form.phone) ? STEP.DETAILS : resumeAt;
          // MEH-2460 (review #3711): an organizer never stands on CATEGORY —
          // neither as a resume target nor as the frame she was on when she
          // pressed «continue».
          const skipCategory = (s) => (routeIsOrganizer && s === STEP.CATEGORY ? STEP.STORY : s);
          // MEH-3656: the reverse for a business — a draft saved on STORY
          // before the story step left the business path resumes on CATEGORY,
          // which is now where a business submits.
          const skipStory = (s) => (!routeIsOrganizer && s === STEP.STORY ? STEP.CATEGORY : s);
          if (cappedResume) setStep(skipStory(skipCategory(cappedResume)));
          else if (routeIsOrganizer) setStep(skipCategory);
        } else {
          localStorage.removeItem(DRAFT_KEY);
        }
      }
    } catch {
      // Bad JSON or storage disabled — clear and ignore.
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* cannot remove the bad draft: the form starts empty anyway */ }
    }
    setShowDraftBanner(false);
  };

  // MEH-1769: "לא" has to stay dismissed across a reload. showDraftBanner is
  // component state only, so hiding it left the stored draft intact and the
  // mount read above re-raised the banner on the very next load — the seller
  // could decline the same prompt indefinitely. Dropping the draft IS what
  // "no, don't continue the previous fill" means, and it keeps the decision in
  // the one key that already owns it instead of adding a second dismissed-flag
  // key that the next keystroke would immediately contradict.
  const dismissDraft = () => {
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* cannot remove: the draft offer may show once more */ }
    clearPendingImport(); // the imported products go with the draft
    clearContact();
    setShowDraftBanner(false);
  };

  // Functional updater + draft save in one step. Used for every field —
  // text inputs, checkboxes, multi-select category list — so draft
  // persistence covers all writes uniformly (previously only text inputs
  // hit saveDraft, so checkboxes/categories were silently lost on refresh).
  // saveDraft is called inside the updater; in React strict mode the
  // updater can run twice — localStorage writes are idempotent so the
  // duplicate write is harmless.
  const setAndSave = (updater) => {
    setForm((prev) => {
      const next = updater(prev);
      // MEH-2915: an updater that returns `prev` is a no-op — React bails out
      // of the render, and writing here would still re-stamp the envelope's
      // `savedAt`, restarting the 7-day expiry (MEH-1977) for a change that
      // never happened. `handleCityKnownChange` takes that branch every time a
      // late /cities response confirms the verdict it already had.
      if (next === prev) return prev;
      saveDraft(next, step);
      return next;
    });
  };

  // MEH-2241 chunk B: the async half of CitySearch's verdict — a /cities fetch
  // that resolves after the keystroke can turn "unknown" into "known" (or the
  // reverse) for the value still in the field. Only the flag moves; `city`
  // itself is untouched, so nothing keyed on the value re-fires.
  // Not memoised on purpose: setAndSave closes over the current `step` for the
  // draft write, and a []-deps callback would pin the first render's step.
  // Two things keep this loop-safe, and both are pinned by tests:
  //  1. CitySearch (chunk A) calls onKnownChange only when the verdict flips —
  //     __tests__/CitySearchQuery.test.jsx asserts toHaveBeenCalledTimes(1)
  //     across a fetch that flips it.
  //  2. Even an unconditional call with the SAME value is a no-op here: the
  //     updater returns `prev` unchanged, so React bails out with no render.
  // A re-render loop therefore needs chunk A to alternate verdicts on a fixed
  // value, which its own guard forbids.
  const handleCityKnownChange = (known) =>
    setAndSave((prev) => (prev.city_known === known ? prev : { ...prev, city_known: known }));

  const requestFocus = (elementId) => {
    pendingFocusIdRef.current = elementId;
    setFocusRequestSeq((seq) => seq + 1);
  };

  // MEH-1807: run the CROSS_STEP_REQUIRED subset `candidates` against the
  // current form, and remember that these fields were checked (`fieldErrors`).
  // Returns the offenders in wizard order; caller decides where to go.
  //
  // `isSubmit` owns the bounce flag on BOTH edges, which is why it lives here
  // rather than at the call sites: adversarial review found the flag latching
  // true after a bounce with nothing ever lowering it, so the next per-step
  // block re-raised "הועברתם לשדה" having moved nobody. It read as
  // self-clearing because the summary also needs a non-empty fieldErrors —
  // the flag itself survived the fix that emptied it.
  const runRequiredGate = (candidates, { isSubmit = false } = {}) => {
    const offenders = candidates.filter((c) => c.isMissing(form));
    setGatedFields((prev) => [...new Set([...prev, ...candidates.map((c) => c.field)])]);
    setSubmitBounced(isSubmit && offenders.length > 0);
    if (offenders.length > 0) requestFocus(offenders[0].focusId);
    return offenders;
  };

  const set = (field) => (e) => {
    const value = e.target.value;
    // MEH-328 Chunk D: emailExistsSubmitError clear removed with the state.
    setAndSave((prev) => ({ ...prev, [field]: value }));
  };

  const toggleCategory = (id) => {
    setAndSave((prev) => ({
      ...prev,
      category_ids: prev.category_ids.includes(id)
        ? prev.category_ids.filter((c) => c !== id)
        : [...prev.category_ids, id],
    }));
  };

  // MEH-328 Chunk C: handleEmailBlur removed. It called the deleted
  // /auth/email-exists oracle to warn before submit. Duplicate-attempt
  // email (Chunks A+B) now informs the legitimate owner out-of-band;
  // the non-upgrade 409 branch is removed entirely in Chunk D — collisions
  // return an identical 200 ack and step 3 renders the inbox-check UI.

  const handleSubmit = async (/** @type {Element | null} */ host) => {
    setError("");
    setLoading(true);
    try {
      /** @type {Record<string, any>} */
      const body = {
        producer_name: form.producer_name,
        // MEH-532: description is optional on the backend (sanitize_text
        // strips/empty-string normalises); we still send what we have so the
        // story shows up on the producer page immediately after approval.
        // MEH-3656: a business is not asked for these at signup any more (the
        // story step left its path), so a value restored from an older draft
        // must not ride along unseen — a 2-letter tagline would 422 on a
        // field she cannot see. Organizers still fill them on STORY.
        // MEH-297: a business's description comes only from the opener's
        // import, which she saw on the page preview before continuing.
        description: isOrganizer ? form.description : form.import_description || "",
        short_description: isOrganizer ? form.short_description : "",
        phone: form.phone,
        // MEH-853: frame-01 (DETAILS) — sent on both registration + upgrade
        // paths (shared body above the !isUpgrade branch).
        city: form.city,
        // MEH-2460: an organizer has no address step — a stale value typed
        // before she toggled must not 422 on a field she can no longer see
        // (the server drops it for her anyway).
        address: isOrganizer ? null : form.address,
        // MEH-1808: sending these is what makes the "המיקום זוהה" confirmation
        // a true statement rather than a promise the payload breaks.
        lat: isOrganizer ? null : form.lat,
        lng: isOrganizer ? null : form.lng,
        // MEH-2460: kind decides the server's validation branch; an organizer
        // sends no categories (any it had selected before toggling are dropped).
        kind: form.kind,
        category_ids: isOrganizer ? [] : form.category_ids,
        // MEH-530: empty string normalises server-side to "missing" via
        // license_validation._normalize_license — safe to send unconditionally.
        // MEH-2773: an organizer is never asked for a license; a number
        // carried in by a shared business draft must not ride along.
        producer_license_number: isOrganizer ? "" : form.producer_license_number,
        // MEH-2938: optional store / order-form link; empty → null (the
        // server's scheme guard treats "" the same, this keeps the body clean).
        // MEH-3656: the field left DETAILS; the link is added in the dashboard.
        external_order_form: null,
        // MEH-297: the website she imported from, and the Instagram it links.
        // The link is also the record of what the ownership tick covered.
        website: isOrganizer ? null : form.website || null,
        instagram: isOrganizer ? null : form.instagram || null,
        // Sapir 22/11: no licence field at signup. A licence-required category
        // with no number (one can still arrive in a shared draft) registers as
        // pending; the number is added in the dashboard.
        license_pending: licenseRequired && !String(form.producer_license_number || "").trim(),
        // MEH-1471: self-reported attribution, from the STORY-step dropdown.
        // MEH-2183 made it OPTIONAL — an unanswered dropdown sends "" and the
        // backend stores NULL. The free-text answer is sent only when "other"
        // is chosen (empty otherwise → NULL as well).
        // MEH-3697: asked on the last step of both paths (STORY for an
        // organizer, CATEGORY for a business since MEH-3656).
        referral_source: form.referral_source,
        referral_source_other:
          form.referral_source === "other" ? form.referral_source_other : "",
        primary_contact_method: "whatsapp",
        // MEH-759 (ADR-022 gate 2, Chunk C): the binding declaration (+ the
        // grower declaration when an agricultural category is selected) folds
        // into the single declaration_accepted bool the backend stamps. ToS
        // consent (agreedToTerms) is a separate gate enforced at submit.
        declaration_accepted:
          declarationConfirmed && (!farmerDeclarationRequired || farmerConfirmed),
        // MEH-2923: the grower line on its own, so the server can require and
        // record it apart from the licensing declaration.
        farmer_declaration_accepted: farmerDeclarationRequired && farmerConfirmed,
        // MEH-1995: the ToS consent the comment above calls "a separate gate
        // enforced at submit" — it was enforced and then discarded, reaching
        // no column. Sent now so users.terms_accepted_at + terms_version get
        // stamped. Distinct from declaration_accepted directly above: that is
        // the LICENSING declaration, recorded on the producer row.
        terms_accepted: agreedToTerms,
        // MEH-3326: the optional brand-post consent (social_posts).
        social_consent: socialConsent,
        // MEH-1838 chunk B: the delivery axis finally reaches the endpoint.
        // Chunk A (#2959) added all four to ProducerRegister (schemas.py:701-704);
        // until this line they were never sent — and Pydantic drops unknown
        // fields silently, so the form "succeeded" while every business landed
        // on the same default shape. That silence is why this needs a test that
        // reads the POST body, not one that asserts the request returned 200.
        // MEH-2640: computed from the one answer step 2 collects.
        // MEH-2773: an organizer is never asked, so a business answer carried
        // in by a shared draft must not ride along — send the default shape.
        ...fulfilmentBooleans(isOrganizer ? "" : form.fulfilment),
      };
      // MEH-4423: the «דוכן בשוק» rows, only with the box ticked (the server
      // drops stands sent without it, and an unticked box posts none).
      if (body.sells_at_markets) body.market_stands = marketStandsForPayload(form.market_stands);
      // MEH-4467: the store names, only with their box ticked.
      if (!isOrganizer && fulfilmentHasAxis(form.fulfilment, "stores")) body.partner_stores = form.partner_stores;
      // MEH-3457: the ownership box, when she imported (also with no products).
      Object.assign(body, importConsentFields(form.import_consent));
      // Sent only when non-empty: a physical-only registration posts no empty
      // array (the card's own acceptance criterion) and the server default is
      // `[]` regardless. The router folds a non-empty list into delivery_areas
      // ROWS (auth.py:586-588) — the only store the consumer filter reads
      // (producer_listing.py:258). It never writes the legacy flat column of the
      // same name (auth.py:550).
      // MEH-2640: delivery_cities is no longer collected at registration —
      // the dashboard owns it. ProducerRegister defaults it to []
      // (schemas.py:960), so omitting it posts the same shape a
      // physical-only registration always did.
      // MEH-143: logged-in users upgrade; account fields not needed.
      if (!isUpgrade) {
        body.email = form.email;
        body.name = form.name;
        body.password = form.password;
      }
      // MEH-3026 (F11): the outreach link's token, so the lead it came from is
      // marked «נרשמה». The server ignores an unknown or expired one.
      if (prefillToken) body.prefill_token = prefillToken;
      // MEH-4467: a signed-in person is not asked; the server asks new accounts only.
      const robotCheck = isUpgrade ? [] : await humanCheck("business_signup", host);
      const res = await api.post("/auth/register/producer", body, ...robotCheck);
      // MEH-328 Chunk D: branch on response shape rather than the frontend
      // `isUpgrade` flag — guards against a token expiring between mount
      // and submit (frontend would think upgrade, backend would have taken
      // the non-upgrade path).
      const isUpgradeResult = "access_token" in (res.data || {});
      setDidUpgrade(isUpgradeResult);
      // Before the draft is cleared: the products wait for this account only.
      claimPendingImport(isUpgrade ? user?.email : form.email, form.import_consent);
      // MEH-1814: claim the render BEFORE the role can flip. Must stay above
      // the refreshUser() await below — moving it after reintroduces the
      // window where the gate outranks the success screen.
      setSubmitted(true);
      if (isUpgradeResult) {
        // MEH-1815: the draft is dropped ONLY here, where a token proves the
        // server actually persisted the business. The non-upgrade ack is
        // anti-enumeration output (MEH-328): identical bytes whether the
        // email was free or already taken, so a 200 on that path does NOT
        // mean the Producer was written — on a collision the backend
        // discards it entirely. Clearing on every 200 is what silently ate
        // a full wizard fill. The draft now waits in localStorage and the
        // existing banner offers it back; "לא" still drops it (dismissDraft).
        localStorage.removeItem(DRAFT_KEY);
        clearContact();
        // UPGRADE PATH (UNCHANGED post-MEH-328): store token, refresh
        // auth context, surface whatsapp_sent on step 3.
        localStorage.setItem("token", res.data.access_token);
        // MEH-287: default true for older servers that don't return the flag.
        setWhatsappSent(res.data.whatsapp_sent ?? true);
        // Refresh auth context so user.role reflects the upgrade immediately.
        await refreshUser({ roleChanged: true });
      }
      // MEH-435: successful submit — the funnel conversion event.
      trackEvent("producer_register_submitted");
      // Non-upgrade: no token, no refreshUser. Step 3 renders the
      // inbox-check UI keyed on didUpgrade === false.
      setStep(STEP.CONFIRM);
    } catch (err) {
      // MEH-435: submit failure — {step} is STORY at submit time (the wizard
      // step the error surfaced on).
      trackEvent("producer_register_error", { step: STEP_NAME[step] });
      const { atPassword, text } = submitRefusal(err, { isUpgrade, t, tPassword });
      if (atPassword) {
        requestFocus("producer-account-password");
        goToStep(STEP.ACCOUNT);
        setStepError(text);
      } else {
        setError(text);
      }
    } finally {
      setLoading(false);
    }
  };

  // Don't render the wizard until auth resolves. MEH-1489 broadened
  // the old `&& step === STEP.ACCOUNT` guard to all authLoading: a token-holder's
  // step initializes to DETAILS (line 88), so that guard didn't cover them and a
  // logged-in producer/admin briefly saw the join pitch before the gate. Showing
  // the existing loading text for every authLoading tick closes that flash;
  // guests are unaffected (they start at ACCOUNT, resolve immediately).
  if (authLoading) {
    return <BrandLoader label={t("auth.register.producer.loading")} className="max-w-2xl mx-auto px-4 py-12" />;
  }

  // MEH-1489: early auth-state gate. A logged-in producer already owns a page
  // (backend 409 already_has_producer at submit) and an admin must use a separate
  // account (backend 403, auth.py:~477) — both dead-end a 10-minute wizard. Show a
  // terminal screen up-front instead. Guests + logged-in consumers (MEH-143 upgrade
  // path, role !== producer/admin) fall through unchanged. Sits ABOVE the
  // showPreflight return so the wizard tree below stays byte-identical (MEH-132).
  //
  // MEH-1814: both gates are `!submitted`-guarded. MEH-1489 added them ABOVE
  // the wizard return without excluding the post-submit state, so on the
  // upgrade path refreshUser() (:593) flipped user.role to "producer" and this
  // early return then outranked the STEP.CONFIRM success screen (:1658) on
  // every subsequent render — a seller who had just finished the 10-minute
  // wizard was told "כבר יש לך עמוד עסק". Not a timing race: the gate sits
  // above the wizard return, so once the role flips there is no interleaving
  // in which the success screen renders at all.
  // The gates themselves are unchanged — a genuine mount-time visit by an
  // existing producer/admin still short-circuits before any form interaction,
  // because `submitted` is false until a submit has actually succeeded.
  // Signed in, but who she is could not be read: going on would register her as
  // a guest. What she filled in stays, and «try again» comes back to it.
  if (!submitted && !user && authUnreachable) return <AuthUnreachableState />;
  if (!submitted && user?.role === "producer") {
    return (
      <StatusPage
        icon="seed"
        title={t("auth.register.producer.gate.producer_heading")}
        body={t("auth.register.producer.gate.producer_body")}
        // The same words as the button on both sign-up «done» screens.
        primary={{ href: "/producer/dashboard", label: t("auth.register.producer.success.cta") }}
        testid="register-producer-gate"
      />
    );
  }
  if (!submitted && user?.role === "admin") {
    // No dashboard CTA — an admin's daily-work account has no producer page to
    // manage; the message points them at creating a separate business account.
    return (
      <StatusPage
        icon="seed"
        title={t("auth.register.producer.gate.admin_heading")}
        body={t("auth.register.producer.gate.admin_body")}
        testid="register-producer-gate-admin"
      />
    );
  }

  if (importScreen !== "form" && !submitted) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="md:bg-surface md:rounded-md md:p-8">
          <ImportOpener screen={importScreen} goTo={goToImport}
            typed={importTyped} setTyped={setImportTyped} read={importRead} setRead={setImportRead}
            onApply={applyImport} onSkip={closeOpener} />
        </div>
      </div>
    );
  }

  // MEH-2565: below md the form sits on the page, not in a white card — the
  // card's padding plus the inner boxes cost ~60px of a 375px screen.
  // MEH-4467: the answer after sending sits on the page too, like every other one.
  return (
    <div className="max-w-2xl mx-auto px-4 py-12">
      <div className={step < STEP.CONFIRM ? "md:bg-surface md:rounded-md md:p-8" : ""}>
        {/* MEH-960: hero pitch is wizard chrome — hide on CONFIRM so it doesn't
            double up with the success-screen heading. Mirrors the
            step < STEP.CONFIRM guard on the banners + stepper. */}
        {step < STEP.CONFIRM && (
          <>
            {/* MEH-2773: the organizer route has its own heading and line
                (copy approved by Sapir 06/11); the subtitle reuses the
                already-approved organizer_hint sentence. */}
            <PageTitle kind="page" data-testid="register-hero-heading" className="mb-2 text-center">
              {t(routeIsOrganizer ? "auth.register.producer.organizer_heading" : "auth.register.producer.heading")}
            </PageTitle>
            <p className="text-fg-muted text-center mb-4">
              {t(routeIsOrganizer ? "auth.register.producer.fields.organizer_hint" : "auth.register.producer.subtitle")}
            </p>
          </>
        )}

        {/* MEH-143: which account the business joins. A personal link's notice
            joins this box, so the two never stand one under the other (MEH-4467). */}
        {isUpgrade && step < STEP.CONFIRM && (
          <AccountNotice user={user} filledIn={prefillFilled} />
        )}

        {showDraftBanner && step < STEP.CONFIRM && (
          <div data-testid="register-draft-banner" className="bg-green-50 border border-primary/20 rounded-md px-4 py-3 mb-4 flex items-center justify-between text-sm">
            <span className="text-text">{t("auth.register.producer.draft.prompt")}</span>
            <div className="flex gap-3">
              <Pressable data-testid="register-draft-continue" onClick={restoreDraft} className="min-h-touch min-w-touch md:min-h-0 md:min-w-0 text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">{t("auth.register.producer.draft.continue")}</Pressable>
              <Pressable data-testid="register-draft-dismiss" onClick={dismissDraft} className="min-h-touch min-w-touch md:min-h-0 md:min-w-0 text-fg-muted hover:text-text">{t("auth.register.producer.draft.dismiss")}</Pressable>
            </div>
          </div>
        )}

        {/* MEH-register-a11y (F5): each numeral now carries a text caption so the
            step is meaningful to screen readers and sighted users alike (a bare
            "01".."04" conveys nothing). aria-current + the color state move to the
            wrapper so the active step is announced together with its caption.
            Stepper is gated on !isUpgrade — upgrade users start at DETAILS and
            never see it, so there is no separate 3-step variant to render. */}
        {step < STEP.CONFIRM && !isUpgrade && (
          <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 mb-5">
            {[
              { s: STEP.ACCOUNT, caption: t("auth.register.producer.step_captions.account") },
              { s: STEP.DETAILS, caption: t(isOrganizer ? "auth.register.producer.step_captions.details_organizer" : "auth.register.producer.step_captions.details") },
              { s: STEP.CATEGORY, caption: t("auth.register.producer.step_captions.category") },
              { s: STEP.STORY, caption: t("auth.register.producer.step_captions.story") },
            ]
              // MEH-2460: an organizer never visits CATEGORY, so it is not a step.
              // MEH-3656: a business never visits STORY. visibleSteps owns both.
              .filter(({ s }) => visibleSteps.includes(s))
              .map(({ s, caption }) => (
              <div
                key={s}
                aria-current={s === step ? "step" : undefined}
                className={`flex items-baseline gap-1.5 border-b-2 pb-1.5 ${s === step ? "border-accent text-accent" : "border-transparent text-fg-muted"}`}
              >
                <span dir="ltr" className="numeric text-base font-semibold leading-none">
                  {/* MEH-0000: the VISIBLE position, not the enum value. The
                      `s <= step` and `aria-current` comparisons above stay on
                      the enum — only the printed digit is derived. */}
                  {stepNumber(s)}
                </span>
                <span className={`text-xs leading-none ${s === step ? "font-bold" : "font-medium"}`}>{caption}</span>
              </div>
            ))}
          </div>
        )}

        {/* MEH-1807: the bounce explanation (GOV.UK error summary). It sits at
            the TOP of the wizard card, not next to "הצטרפו" as MEH-1807's AC
            worded it, because the same click that raises it also leaves the
            STORY frame — a notice rendered beside that button can never be on
            screen when it matters, and an unreachable branch is the defect class
            .claude/rules/testing.md documents ("passed identically on the broken
            and the fixed page"). Top-of-form is also GOV.UK's own position for
            the summary the AC cites. Shown only after a SUBMIT bounce: a
            per-step block moves nobody, so "הועברתם לשדה" would be false there.
            Derived from fieldErrors, so it clears itself as the fields are fixed. */}
        {bounceShown && (
          <div
            role="alert"
            data-testid="register-submit-gate-notice"
            className="border border-error/30 rounded-md px-4 py-3 mb-4 text-sm text-error text-start"
          >
            {crossStepErrors.length === 1 ? (
              <p>{t("auth.register.producer.validation.cross_step_notice")}</p>
            ) : (
              <>
                <p>{t("auth.register.producer.validation.cross_step_summary")}</p>
                <ul className="list-disc ms-5 mt-1">
                  {crossStepErrors.map(([field, message]) => (
                    <li key={field}>{message}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}

        {/* MEH-3026 (F10): the notice is about the form; once it is sent there is no form. */}
        {prefillFilled && !submitted && !isUpgrade && (
          <Notice icon={Info} className="mb-4" data-testid="register-prefill-notice">{t("auth.register.producer.prefill_notice")}</Notice>
        )}

        {/* MEH-297: the way into the import opener, on the first step she sees */}
        {!routeIsOrganizer && !prefillToken && !imported && !submitted
          && (step === STEP.ACCOUNT || (isUpgrade && step === STEP.DETAILS)) && (
          <ImportEntry onOpen={() => { goToImport("choose"); window.scrollTo({ top: 0, behavior: "instant" }); }} />
        )}

        {/* Step 1: Account */}
        {step === STEP.ACCOUNT && (
          <AccountStep
            form={form}
            numberedTitle={numberedTitle}
            refreshUser={refreshUser}
            requestFocus={requestFocus}
            routePath={routePath}
            router={router}
            set={set}
            setStep={goToStep}
            setStepError={setStepError}
            stepError={stepError}
            t={t}
          />
        )}

        {/* MEH-3816 (design sweep #59): on a phone the header «כניסה» is
            hidden and BottomNav is off on register routes, so an owner who
            already has an account had no way to sign in from here. Same
            words and destination as /register (RegisterClient.jsx). */}
        {step === STEP.ACCOUNT && !submitted && !isUpgrade && (
          <p className="mt-6 text-center text-sm text-fg-muted" data-testid="register-producer-login">
            {t("auth.register.consumer.have_account")}{" "}
            <Link
              href={`/login?redirect=${encodeURIComponent(routePath)}`}
              data-testid="register-producer-login-link"
              className="inline-flex items-center min-h-touch md:min-h-8 text-primary underline underline-offset-4 hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {t("auth.register.consumer.login_link")}
            </Link>
          </p>
        )}

        {/* MEH-3656: the organizer door that sat on the removed pre-flight
            screen (MEH-2917). A link — the ROUTE decides the kind (MEH-2773). */}
        {step === STEP.ACCOUNT && !routeIsOrganizer && !submitted && (
          <p className="mt-2 text-center text-sm" data-testid="register-organizer-door">
            <Link
              href="/register/organizer"
              data-testid="register-preflight-organizer-link"
              className="tap-area text-primary underline underline-offset-4 hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {t("auth.register.producer.preflight.organizer_link")}
            </Link>
          </p>
        )}

        {/* Step 2: Business basics */}
        {step === STEP.DETAILS && (
          <DetailsStep
            // MEH-4096: who «בקשת גישה» names to the owner (an upgrade has no account step).
            accountRequester={{ name: form.name || user?.name || "", email: form.email || user?.email || "" }}
            detailsAttempted={detailsAttempted}
            fieldErrors={fieldErrors}
            form={form}
            fulfilment={fulfilment}
            handleCityKnownChange={handleCityKnownChange}
            isOrganizer={isOrganizer}
            isUpgrade={isUpgrade}
            numberedTitle={numberedTitle}
            phoneErrorMessage={phoneErrorMessage}
            requestFocus={requestFocus}
            runRequiredGate={runRequiredGate}
            set={set}
            setAndSave={setAndSave}
            setError={setError}
            setDetailsAttempted={setDetailsAttempted}
            setStep={goToStep}
            setStepError={setStepError}
            bounceShown={bounceShown}
            t={t}
          />
        )}

        {step === STEP.CATEGORY && (
          <CategoryStep
            categories={categories}
            categoriesFailed={categoriesFailed}
            fieldErrors={fieldErrors}
            form={form}
            loadCategories={loadCategories}
            numberedTitle={numberedTitle}
            runRequiredGate={runRequiredGate}
            set={set}
            setAndSave={setAndSave}
            setError={setError}
            setShowCategoryModal={setShowCategoryModal}
            setStep={goToStep}
            setStepError={setStepError}
            t={t}
            toggleCategory={toggleCategory}
            agreedToTerms={agreedToTerms}
            declarationConfirmed={declarationConfirmed}
            error={error}
            farmerConfirmed={farmerConfirmed}
            farmerDeclarationRequired={farmerDeclarationRequired}
            handleSubmit={handleSubmit}
            loading={loading}
            setAgreedToTerms={setAgreedToTerms}
            setDeclarationConfirmed={setDeclarationConfirmed}
            setFarmerConfirmed={setFarmerConfirmed}
            socialConsentBox={socialConsentBox}
          />
        )}

        {step === STEP.STORY && (
          <StoryStep
            agreedToTerms={agreedToTerms}
            declarationConfirmed={declarationConfirmed}
            descriptionBeforeDisableRef={descriptionBeforeDisableRef}
            descriptionDisabled={descriptionDisabled}
            descriptionPlaceholder={descriptionPlaceholder}
            error={error}
            farmerConfirmed={farmerConfirmed}
            farmerDeclarationRequired={farmerDeclarationRequired}
            form={form}
            handleSubmit={handleSubmit}
            isOrganizer={isOrganizer}
            loading={loading}
            numberedTitle={numberedTitle}
            runRequiredGate={runRequiredGate}
            set={set}
            setAgreedToTerms={setAgreedToTerms}
            setAndSave={setAndSave}
            setDeclarationConfirmed={setDeclarationConfirmed}
            setDescriptionDisabled={setDescriptionDisabled}
            setError={setError}
            setFarmerConfirmed={setFarmerConfirmed}
            socialConsentBox={socialConsentBox}
            setStep={goToStep}
            setStepError={setStepError}
            t={t}
          />
        )}

      <CategoryRequestModal
        open={showCategoryModal}
        onClose={() => setShowCategoryModal(false)}
        producerId={null}
      />

        {/* Step 3: Confirmation */}
        {/* MEH-328 Chunk D: step 3 splits on didUpgrade. Upgrade path
            (authenticated user added producer to account) keeps the
            existing "הצטרפת!" success UI with token-backed dashboard CTA.
            Non-upgrade path renders the OWASP-aligned inbox-check screen
            — identical body across new-email / collision branches. */}
        {step === STEP.CONFIRM && didUpgrade && (
          <ConfirmUpgradedStep
            isOrganizer={isOrganizer}
            router={router}
            shareRegisterInvite={shareRegisterInvite}
            t={t}
            whatsappSent={whatsappSent}
          />
        )}
        {step === STEP.CONFIRM && !didUpgrade && (
          <ConfirmInboxStep
            email={form.email}
            router={router}
            t={t}
          />
        )}
      </div>
    </div>
  );
}
