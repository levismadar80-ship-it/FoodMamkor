// @ts-check
"use client";

import { Suspense, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Link } from "@/i18n/navigation";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { EnvelopeSimple } from "@phosphor-icons/react";
import { useAuth } from "@/lib/auth-context";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import AppleAuthButton from "@/components/AppleAuthButton";
import { oauthTermsKey } from "@/lib/oauth-terms-key";
import ButtonSpinner from "@/components/ButtonSpinner";
import PasswordInput from "@/components/PasswordInput";
import Input from "@/components/ui/Input";
import { firstFailureMessage } from "@/lib/password-messages";
import { PASSWORD_MIN_LENGTH, validateEmail } from "@/lib/validators";
import { isReturnablePath, safeInternalRedirect } from "@/lib/safe-redirect";
import { env } from "@/lib/env";
import { optimizeCloudinary } from "@/lib/cloudinary";
import InlineMessage from "@/components/ui/InlineMessage";
import EmailTypoHint from "@/components/EmailTypoHint";
import { rememberReturnPath } from "@/lib/post-auth-return";
import { claimCodeForSignup } from "@/lib/claim-return";
import { OAuthTermsLine, OrDivider } from "@/components/OAuthTermsLine";
import { trackEvent } from "@/lib/analytics";
import SeedMark from "@/components/brand/SeedMark";
import Checkbox from "@/components/ui/Checkbox";

// MEH-3676: display-scale size (DESIGN.md Icons), same as /login.
const HERO_MARK_PX = 40;

/**
 * Module:   RegisterClient
 * Purpose:  /register surface — consumer signup form, MEH-788 split-editorial
 *           shell (image pane + form pane, mirroring /login). Visual shell
 *           only; signup flow (OWASP ack, password policy, OAuth) is
 *           untouched.
 * Does NOT: own SEO/metadata (page.js server wrapper) or the password
 *           checklist UX (PasswordInput.jsx, MEH-306). Producer signup is
 *           register/producer/.
 * Related:  frontend/messages/he.json → auth.register.consumer.* (copy
 *           locked); overlay reuses auth.login.hero_overlay (same locked
 *           string as /login — single owner, no duplicate key).
 * Touches:  Cloudinary (register/hero-box-produce, via optimizeCloudinary).
 * History:  MEH-306 (password policy); MEH-328 (OWASP ack flow); MEH-49
 *           (referral); MEH-788 (split-editorial image pane; headline-lg
 *           parity + value-prop strip removal, mirrors MEH-131); MEH-837
 *           (OAuth success honors clamped ?redirect= — Suspense boundary
 *           added for useSearchParams, mirrors LoginClient).
 *           MEH-839 (de-box container + filled-green CTA → /login parity;
 *           OAuth render order FROZEN form-first, MEH-132 #3 untouched);
 *           MEH-1919 (success-affordance noise, two steps: name success
 *           removed, then the email's border tint removed too — NEITHER
 *           field carries a success state now, and re-adding one would
 *           reintroduce the WCAG 1.4.1 colour-only failure).
 */

export default function RegisterClient() {
  return (
    <Suspense fallback={<RegisterPageFallback />}>
      <RegisterPageBody />
    </Suspense>
  );
}

function RegisterPageFallback() {
  return (
    <div className="min-h-[calc(100svh-200px)] flex items-center justify-center px-4 py-16">
      <ButtonSpinner />
    </div>
  );
}

function RegisterPageBody() {
  const t = useTranslations();
  // MEH-628: scoped translator for password-policy failure copy.
  const tValidation = useTranslations("auth.passwordValidation");
  const { user, loading: authLoading, register } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  // MEH-837: honor a post-signup ?redirect= the same way /login does, clamped
  // to an internal path via the MEH-810 helper (open-redirect guard). Missing/
  // empty/external → "/" (preserves prior hardcoded behavior).
  const redirectTo = safeInternalRedirect(params.get("redirect"));
  const [form, setForm] = useState({ email: "", name: "", password: "" });
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [error, setError] = useState("");
  // MEH-2577: Google/Apple sit above the form now, so their failure renders
  // under them, not down by the email form's submit (below the fold on a
  // phone, where it read as an email-form error).
  const [oauthError, setOauthError] = useState("");
  // MEH-328 Chunk D: emailExistsError state removed. Backend returns an
  // identical 200 ack for new-email / password-collision / oauth-collision;
  // the legitimate owner finds out via the duplicate-attempt email.
  const [loading, setLoading] = useState(false);

  // MEH-1489 chunk C: an already-authenticated visitor doesn't need the signup
  // form — bounce to the clamped ?redirect= target (MEH-810 helper -> "/"
  // fallback). The MEH-328 flow leaves user null after register() (no token, no
  // auto-login), so the emailSent inbox screen never triggers this. OAuth
  // success sets user and also push()es redirectTo — same target, idempotent.
  useEffect(() => {
    if (!authLoading && user) router.replace(redirectTo);
  }, [authLoading, user, router, redirectTo]);
  // Per-field touched state for
  // onBlur inline validation. Password eye toggle + live policy
  // feedback now lives in <PasswordInput> (MEH-306 sub-B).
  const [nameTouched, setNameTouched] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  // MEH-328 Chunk D: emailSent toggles the inbox-check success screen.
  // emailExpected state removed — backend no longer carries email_sent,
  // and the OWASP ack copy is unconditional ("if the email is free, …").
  const [emailSent, setEmailSent] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setOauthError(""); // a stale Google/Apple failure must not sit over a new attempt

    // MEH-2623: the submit button is never disabled for invalid input (a
    // grey button gives no reason). This is THE client-side gate: mark the
    // fields touched so their inline messages show, name the first failure,
    // and move focus to it. Nothing is sent until every rule passes.
    setNameTouched(true);
    setEmailTouched(true);
    const fail = (message, selector) => {
      setError(message);
      document.querySelector(selector)?.focus();
    };
    if (!form.name.trim()) {
      fail(t("auth.register.consumer.validation.name_required"), "#register-name");
      return;
    }
    if (!validateEmail(form.email)) {
      fail(t("auth.register.consumer.validation.email_invalid"), "#register-email");
      return;
    }
    // The backend strips whitespace before its 12-char floor; a padded paste
    // must fail here with password_min, not as an unmapped Pydantic 422.
    if (form.password.trim().length < PASSWORD_MIN_LENGTH) {
      // PasswordInput already shows the inline checklist; same Hebrew copy.
      fail(
        t("auth.register.consumer.validation.password_min", { min: PASSWORD_MIN_LENGTH }),
        '[data-testid="register-password"]',
      );
      return;
    }
    if (!agreedToTerms) {
      // The existing producer-signup string (auth.register.producer) — same
      // consent, same wording; no new copy (MEH-2623).
      fail(t("auth.register.producer.validation.terms_required"), '[data-testid="register-terms"]');
      return;
    }
    setLoading(true);
    try {
      // MEH-328: register() returns the OWASP ack ({detail}); no token,
      // no auto-login. Any 200 → render the inbox-check screen.
      // MEH-1995: agreedToTerms lives outside `form` (it is checkbox state,
      // not a text field), so it has to be merged in explicitly — spreading
      // `form` alone is exactly how the consent was being dropped. The
      // backend stamps users.terms_accepted_at + terms_version from this.
      // MEH-3975: from the claim page, the claim code rides on the verify
      // link so the mail brings her back to the claim from any browser.
      const claimCode = claimCodeForSignup(redirectTo);
      await register({
        ...form,
        terms_accepted: agreedToTerms,
        ...(claimCode && { claim_code: claimCode }),
      });
      // MEH-3661: the verification link brings her back here, not to "/".
      rememberReturnPath(redirectTo);
      trackEvent("consumer_signup_submitted", { method: "email", has_redirect: isReturnablePath(redirectTo) });
      setEmailSent(true);
    } catch (err) {
      const status = err.response?.status;
      const detail = err.response?.data?.detail;
      if (
        status === 422 &&
        detail &&
        typeof detail === "object" &&
        Array.isArray(detail.failures)
      ) {
        // MEH-306: backend returns {failures: ["too_short"|"too_common"|...]}
        // on policy rejection. Map the first to the matching Hebrew string.
        setError(firstFailureMessage(detail.failures, tValidation));
      } else {
        setError(typeof detail === "string" ? detail : t("error.generic"));
      }
    } finally {
      setLoading(false);
    }
  };

  // MEH-3661: one place for an OAuth success — measure it, then go back.
  const oauthDone = (method) => {
    trackEvent("consumer_signup_submitted", { method, has_redirect: isReturnablePath(redirectTo) });
    router.push(redirectTo);
  };

  const set = (field) => (e) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
  };

  // Inline field-level validity.
  // *Invalid flags only go true after the field has been touched (i.e.
  // user moved focus away) AND the current value fails validation —
  // this way the form doesn't show a sea of red borders before the
  // user has interacted with anything. *Valid flags similarly gate on
  // touched. MEH-2623: there is no `formIsValid` gate on the button any
  // more — handleSubmit validates and explains.
  const nameTrimmed = form.name.trim();
  const nameInvalid = nameTouched && !nameTrimmed;
  // MEH-1919: neither field carries a success affordance, so there is no
  // nameValid/emailValid derivation. Name and email are simple fields —
  // "you typed a non-empty name", "that parses as an address" is feedback
  // the user already has. They speak only when something is wrong.
  const emailInvalid = emailTouched && form.email.length > 0 && !validateEmail(form.email);
  // MEH-306 / MEH-2623: the breached-password check lives in <PasswordInput>
  // (live, debounced) and in the backend, which re-validates on submit and
  // answers 422 {failures}, mapped to Hebrew in handleSubmit. The client no
  // longer gates the button on it: a pending debounce must not swallow a tap.

  const googleConfigured = !!env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  const appleConfigured = !!env.NEXT_PUBLIC_APPLE_CLIENT_ID;
  const oauthAvailable = googleConfigured || appleConfigured;

  // MEH-788: split-screen hero image (4000×6000 portrait). f_auto,q_auto via
  // the helper; object-cover crops to each pane — no baked ar so the single
  // asset serves the tall desktop pane and the mobile top band undistorted.
  // REUSES: app/[locale]/login/LoginClient.jsx:104 (optimizeCloudinary + next/image fill)
  const heroSrc = optimizeCloudinary(
    "https://res.cloudinary.com/dfzpscjks/image/upload/register/hero-box-produce.jpg"
  );

  // MEH-1489 chunk C: gate the form while auth resolves / redirect is in flight
  // so the signup form never flashes for an authenticated visitor. Placed above
  // the emailSent branch: the register flow keeps user null, so a post-signup
  // inbox screen is never gated by this.
  // MEH-3836: each screen has its own key. Without them React reused this
  // wait screen's box for the form, changed its classes, and the form slid
  // 64px up and 16px sideways a moment after it appeared on a phone (CLS
  // 0.11–0.35, load guard); a new box is drawn in place and is not a shift.
  if (authLoading || user) {
    return (
      <div key="auth-wait" className="min-h-[calc(100svh-200px)] flex items-center justify-center px-4 py-16">
        <ButtonSpinner />
      </div>
    );
  }

  if (emailSent) {
    // MEH-328 Chunk D: unconditional inbox-check screen. Backend returns
    // an identical 200 ack regardless of whether the email was new or
    // already registered — same UI for both, OWASP-compliant.
    return (
      <div className="min-h-[calc(100svh-200px)] flex items-center justify-center px-4 py-16">
        {/* MEH-839: de-boxed to match the main form (RegisterClient.jsx:254) —
            cream-open, no floating white card. text-center kept: this is a
            centered confirmation (login has no equivalent screen); the parity
            fix is the white-card chrome, not the alignment. */}
        <div className="w-full max-w-[416px] mx-auto text-center" data-testid="register-email-sent">
          <div
            className="w-16 h-16 rounded-full bg-background mx-auto mb-4 flex items-center justify-center"
            aria-hidden="true"
          >
            <EnvelopeSimple size={32} className="text-fg-muted" aria-hidden="true" />
          </div>
          <h1 className="font-headline-lg text-3xl font-black text-text mb-2">{t("auth.register.consumer.email_sent.title")}</h1>
          <p className="text-fg-muted text-sm mb-3">{t("auth.register.consumer.email_sent.body")}</p>
          <p className="text-fg-muted text-xs mb-6">{t("auth.register.consumer.email_sent.hint")}</p>
          <Link href="/" data-testid="register-email-sent-home" className="block w-full border-2 border-primary-dark text-primary-dark bg-transparent py-3 rounded-full hover:bg-primary-dark hover:text-white transition font-medium text-center">
            {t("auth.register.consumer.email_sent.back_home")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div key="form" className="min-h-[calc(100svh-200px)] flex flex-col bg-background lg:grid lg:grid-cols-2">

      {/* Form pane — START (right) on desktop */}
      <div data-testid="register-form-pane" className="flex items-center justify-center px-4 py-12 md:py-16">
      {/* MEH-839: de-boxed to match /login (LoginClient.jsx:157) — open form on
          cream, no floating white card. MEH-2577: OAuth now comes BEFORE the
          form, as on /login. */}
      <div className="w-full max-w-[416px] mx-auto">
        {/* MEH-2922: /register is the CUSTOMER signup. A business owner who
            landed here sees the way to business signup first, before the
            heading and the form (it used to sit under the form, out of view).
            Same approved strings and the same /join door as before
            (MEH-2983). Header CTA stays removed (MEH-907). */}
        <p className="mb-6 text-sm text-fg-muted text-start">
          {t("auth.register.consumer.cta_producer")}{" "}
          <Link
            href="/join"
            data-testid="register-producer-choice"
            className="inline-flex items-center min-h-11 text-primary font-medium underline"
          >
            {t("auth.register.consumer.cta_producer_link")}
          </Link>
        </p>
        {/* Brand mark + heading */}
        {/* MEH-909: decorative Leaf badge removed for register↔login parity (MEH-839). */}
        <div className="mb-6 text-start">
          {/* MEH-929: gold eyebrow rule — exact parity with LoginClient's
              eyebrow (LoginClient.jsx:161-164). */}
          <span className="inline-flex items-center gap-3 text-accent text-2xs font-medium mb-3">
            <span className="h-px w-7 bg-accent" aria-hidden="true" />
            {t("auth.register.consumer.eyebrow")}
          </span>
          {/* MEH-788: headline-lg token (32px/900) — utility-page scale, exact
              parity with LoginClient's welcome headline (MEH-131 precedent). */}
          <h1 data-testid="register-heading" className="font-headline-lg font-black text-headline-lg leading-tight text-text mb-1">{t("auth.register.consumer.heading")}</h1>
          <p className="text-fg-muted text-sm">{t("auth.register.consumer.subtitle")}</p>
        </div>

        {/* MEH-788: feature strip removed — mirrors login's MEH-131 strip drop;
            its discover-string also violated the licensed-businesses DNA LOCK.
            The three orphaned keys stay in the JSONs (untouched), same as
            login's retained value_save/rate/publish. */}

        {/* MEH-1056: the MEH-49 referral discount badge is removed — a blanket
            platform promise no business opted into (MEH-1050 ruling).
            MEH-2374 then removed the referral claim itself (no screen ever
            showed a user her link, and the claim 401'd since MEH-328). */}

        {/* MEH-2577: Google/Apple FIRST, as on /login (Sapir, 29/10: "להעביר,
            עם שורת ההסכמה") — one tap instead of four fields, and the two
            account pages now open the same way. This lifts the MEH-132 #3
            form-first order on purpose. The buttons can no longer read the
            terms checkbox (it sits below them), so they carry the consent the
            line under them states — the sign-in wrap /login has used since
            MEH-2080, same locked string (auth.login.oauth_terms, single
            owner). The checkbox still gates the email form. */}
        {oauthAvailable && (
          <>
            <div className="grid gap-2.5">
              {googleConfigured && (
                <GoogleAuthButton
                  termsAccepted
                  onSuccess={() => oauthDone("google")}
                  onError={(msg) => setOauthError(msg)}
                />
              )}
              {appleConfigured && (
                <AppleAuthButton
                  termsAccepted
                  onSuccess={() => oauthDone("apple")}
                  onError={(msg) => setOauthError(msg)}
                />
              )}
              <OAuthTermsLine
                termsKey={oauthTermsKey(googleConfigured, appleConfigured)}
                testId="register-oauth-terms"
                className="text-sm leading-relaxed text-fg-muted text-start"
              />
              {oauthError && (
                <InlineMessage data-testid="register-oauth-error">
                  {oauthError}
                </InlineMessage>
              )}
            </div>
            <OrDivider className="my-5" labelClassName="bg-background" />
          </>
        )}

        {/* MEH-2623: noValidate — the inline Hebrew messages replace the
            browser's bubble; `required` stays on the inputs for a11y. */}
        <form onSubmit={handleSubmit} noValidate data-testid="register-form" className="space-y-4">
          {/* MEH-1128 D2: name + email adopt ui/Input. text-end on the ltr email
              = right (its own end), preserving the old physical text-right.
              MEH-1919: NEITHER field passes ui/Input's D1 success props. Per
              NN/g, success indicators belong on fields whose validity the user
              cannot self-assess — password strength, username availability —
              not on a name or an email. The password field keeps its checklist
              (PasswordInput, MEH-306); these two say nothing unless wrong.
              The first pass kept a border-primary tint on the email. It was
              removed (Sapir, 06/08) because with no successText the primitive
              renders no Check either — ui/Input.jsx:117-125 puts the icon
              INSIDE the successText span — which left the state carried by
              colour alone, a WCAG 1.4.1 failure. Removing it closes that
              rather than working around the primitive, which stays untouched.
              DO NOT re-add success/successText here — that is the decision,
              not an oversight. */}
          <Input
            id="register-name"
            data-testid="register-name"
            autoComplete="name"
            label={t("auth.register.consumer.fields.name")}
            value={form.name}
            onChange={set("name")}
            onBlur={() => setNameTouched(true)}
            required
            error={nameInvalid ? t("auth.register.consumer.validation.name_required") : undefined}
            dir="rtl"
          />
          <Input
            id="register-email"
            data-testid="register-email"
            type="email"
            autoComplete="email"
            label={t("auth.register.consumer.fields.email")}
            value={form.email}
            onChange={set("email")}
            onBlur={() => setEmailTouched(true)}
            required
            error={emailInvalid ? t("auth.register.consumer.validation.email_invalid") : undefined}
            className="text-end"
            dir="ltr"
          />
          <EmailTypoHint fieldId="register-email" value={form.email} onAccept={(email) => set("email")({ target: { value: email } })} />
          <div>
            <label htmlFor="pw-password" className="block text-sm font-medium mb-1">
              {t("auth.register.consumer.fields.password")}{" "}
              <span className="text-error" aria-hidden="true">
                *
              </span>
            </label>
            {/* MEH-306: PasswordInput owns input + eye toggle + live policy
                checklist (length + breach). Form-level error div above
                renders 422-failure messages from the submit handler. */}
            <PasswordInput
              name="password"
              testId="register-password"
              value={form.password}
              onChange={set("password")}
              ariaLabel={t("auth.register.consumer.fields.password_aria")}
            />
          </div>
          <Checkbox
            className="flex items-start gap-2 text-sm"
            boxClassName="mt-0.5"
            data-testid="register-terms"
            checked={agreedToTerms}
            onChange={(e) => setAgreedToTerms(e.target.checked)}
            required
          >
            <span className="leading-relaxed">
              {t("auth.register.consumer.terms.intro")}{" "}
              <Link href="/terms" target="_blank" className="text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">
                {t("auth.register.consumer.terms.tos_link")}
              </Link>{" "}
              {t("auth.register.consumer.terms.and")}
              <Link href="/privacy" target="_blank" className="text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">
                {t("auth.register.consumer.terms.privacy_link")}
              </Link>
            </span>
          </Checkbox>
          {/* MEH-328 Chunk D: "האימייל כבר רשום" inline warning removed.
              Duplicate-attempt email (Chunks A+B) is the only signal. */}
          {error && <InlineMessage data-testid="register-error">{error}</InlineMessage>}
          {/* MEH-839: filled-green primary, mirrors /login's CTA fill
              (LoginClient.jsx:303) — was a ghost/outline. Height stays in
              register's 44px field rhythm (MEH-838), not login's 54px. */}
          <button
            type="submit"
            data-testid="register-submit"
            disabled={loading}
            className="w-full min-h-touch flex items-center justify-center bg-primary text-white py-3 rounded-full font-bold hover:bg-primary-dark transition disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            {loading ? (
              <span className="inline-flex items-center gap-2">
                <ButtonSpinner />
                {t("auth.register.consumer.actions.submitting")}
              </span>
            ) : (
              t("auth.register.consumer.actions.submit")
            )}
          </button>
          <p className="text-center mt-3 text-fg-muted font-body-md text-xs">
            {t("auth.register.consumer.email_hint")}
          </p>
        </form>

        <p className="text-center text-sm text-fg-muted mt-6">
          {t("auth.register.consumer.have_account")}{" "}
          <Link href="/login" data-testid="register-login-link" className="text-primary underline">
            {t("auth.register.consumer.login_link")}
          </Link>
        </p>
      </div>
      </div>

      {/* MEH-4417: the photo pane comes AFTER the form pane in the DOM, so
          the grid places it in the second column by source order. With the
          photo first and `lg:order-*` moving it, a frame painted while the
          HTML was still arriving drew the photo alone in the form's column,
          and it jumped 720 px when the form arrived (CLS 0.400). */}
      {/* Image pane — END (left) on desktop only. MEH-2568: the 30vh top band
          on phones is gone, as on /login since MEH-2397 — it pushed the first
          field below the fold, and the two pages looked like two sites.
          REUSES: app/[locale]/login/LoginClient.jsx (split pane + scrim + overlay) */}
      <div data-testid="register-hero-pane" className="relative hidden lg:block overflow-hidden">
        <Image
          src={heroSrc}
          alt=""
          fill
          priority
          // The pane is display:none below lg, but `priority` still preloads:
          // the 1px fallback makes that preload the smallest variant.
          sizes="(min-width: 1024px) 50vw, 1px"
          className="object-cover"
        />
        {/* scrim — keeps the overlay AA-readable over any part of the photo */}
        <div
          className="absolute inset-0 bg-gradient-to-t from-green-900/90 via-green-900/30 to-transparent"
          aria-hidden="true"
        />
        <div className="absolute inset-x-0 bottom-0 p-6 lg:p-10">
          {/* Same locked string as /login — deliberately reads the auth.login
              key (single owner) instead of duplicating it under auth.register.
              MEH-3676: the same logo as /login closes the line that ends in «מהמקור». */}
          <p className="font-headline-display font-black text-2xl lg:text-4xl leading-tight text-green-50 flex flex-wrap items-center gap-3">
            {t("auth.login.hero_overlay")}
            <SeedMark size={HERO_MARK_PX} variant="dark" className="shrink-0" />
          </p>
        </div>
      </div>
    </div>
  );
}
