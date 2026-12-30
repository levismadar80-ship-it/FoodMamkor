// @ts-check
"use client";

import { Suspense, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { Link as LocaleLink } from "@/i18n/navigation";
import AuthHeroPane from "@/components/auth/AuthHeroPane";
import BlockedAccountMessage from "@/components/auth/BlockedAccountMessage";
import { ArrowRight, EnvelopeSimple, Eye, EyeSlash, Lock } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { PasskeyStepRequired, useAuth } from "@/lib/auth-context";
import PasskeyRecoveryPanel from "@/components/PasskeyRecoveryPanel"; // MEH-3305
import GoogleAuthButton from "@/components/GoogleAuthButton";
import AppleAuthButton from "@/components/AppleAuthButton";
import PasskeyLoginButton from "@/components/PasskeyLoginButton"; // MEH-4467
import { oauthTermsKey } from "@/lib/oauth-terms-key";
import ButtonSpinner from "@/components/ButtonSpinner";
import { validateEmail } from "@/lib/validators";
import { carryEmail } from "@/lib/carried-email";
import { landingPath, safeInternalRedirect } from "@/lib/safe-redirect";
import { onAdminHost } from "@/lib/admin-host";
import { formErrorMessage, isBlockedAccountError } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { env } from "@/lib/env";
import { optimizeCloudinary } from "@/lib/cloudinary";
import InlineMessage from "@/components/ui/InlineMessage";
import PageTitle from "@/components/ui/PageTitle";
import Pressable from "@/components/ui/Pressable";
import Button from "@/components/ui/Button";
import BrandLoader from "@/components/BrandLoader";
import { usePlaceholderShown } from "@/lib/use-placeholder-shown";

/** What the browser shows in the field, an autofill React has not seen included. @param {string} id */
const fieldValue = (id) => /** @type {HTMLInputElement | null} */ (document.getElementById(id))?.value ?? "";

/**
 * Module:   LoginClient
 * Purpose:  /login surface — S9 "Two Doors" (Direction C) editorial port.
 *           Visual/structural restyle only; auth flow (JWT, Google/Apple
 *           OAuth, validation, error handling) is untouched.
 * Does NOT: own SEO/metadata (see page.js) or OAuth widget styling
 *           (GoogleAuthButton.jsx / AppleAuthButton.jsx — vendor primitives).
 * Related:  frontend/messages/he.json → auth.login.* / auth.oauth.* (copy
 *           locked MEH-751/MEH-752); S9 design mock (design-reference/, deleted MEH-3614).
 * History:  MEH-211 (S9 design); MEH-131 (S9 port — social-first order, open
 *           fields on cream, no white card; supersedes the old form-first
 *           FEEDBACK_FIXES fix 2, re-synced by S9 2026-06-05); MEH-788
 *           (split-screen — Cloudinary hero pane + brand overlay; register
 *           de-boxed to an editorial text link).
 * Touches:  Cloudinary (login/hero-produce-crate, via optimizeCloudinary).
 *
 * Layout: desktop = two panes (form START/right · image END/left); mobile =
 * image top band → form below. Form pane (top→bottom): one headline
 * → social-first auth (Google → Apple) → "או" →
 * email + password (eye toggle + adjacent forgot link) → green submit →
 * understated register text link. Brand mood lives in the image overlay.
 */
export default function LoginClient() {
  return (
    <Suspense fallback={<LoginPageFallback />}>
      <LoginPageBody />
    </Suspense>
  );
}

function LoginPageFallback() {
  const t = useTranslations("auth.login");
  return <BrandLoader label={t("loading")} className="min-h-[calc(100svh-180px)]" />;
}

// MEH-2233: useSearchParams on a static page renders everything inside its
// Suspense boundary on the client only. When the whole body read it, the
// server HTML held just «loading» and the form waited for the JS bundle (LCP
// 5.5s on a phone). Only this reader suspends now; the form is in the HTML.
/** @param {{ onRead: (p: URLSearchParams) => void }} props */
function QueryReader({ onRead }) {
  // Keyed on the string: a mocked or re-created params object must not loop.
  const qs = useSearchParams().toString();
  useEffect(() => {
    onRead(new URLSearchParams(qs));
  }, [qs, onRead]);
  return null;
}

const NO_QUERY = new URLSearchParams();
const noSubscribe = () => () => {};

/** A blocked account cannot get past this form: say who to write to. @param {{ blocked: boolean, text: string }} props */
function LoginErrorText({ blocked, text }) {
  return blocked ? <BlockedAccountMessage /> : text;
}

function LoginPageBody() {
  const t = useTranslations("auth.login");
  // MEH-848: shared generic error copy (collapsed from auth.login.generic_error).
  const tError = useTranslations("error");
  const router = useRouter();
  // null until QueryReader has read the URL (one effect after mount).
  const [query, setQuery] = useState(/** @type {URLSearchParams | null} */ (null));
  const params = query ?? NO_QUERY;
  // MEH-1428 chunk 2: hand a valid ?redirect= on to /register, which honours
  // it too (RegisterClient.jsx:74) — a first-time customer arriving from an
  // owner's review link must land back on the form after signing up. Only a
  // clamped, explicitly-passed value travels; otherwise the link stays bare.
  const passedRedirect = safeInternalRedirect(params.get("redirect"), null);
  // MEH-3120: arriving from «מועדפים» (FavoritesClient pushes
  // /login?redirect=/<locale>/favorites) — say why a sign-in is asked for.
  // Only the clamped internal path is read, so an outside URL shows nothing.
  const fromFavorites = /(^|\/)favorites\/?$/.test((passedRedirect || "").split(/[?#]/)[0]);
  const registerHref = passedRedirect
    ? `/register?redirect=${encodeURIComponent(passedRedirect)}`
    : "/register";
  const { user, loading: authLoading, login, passkeyTicket } = useAuth();
  // MEH-2481: a business owner who signs in without an explicit ?redirect=
  // lands in her dashboard, not on the homepage — measured on staging 28/10,
  // a fresh owner was dropped on "/" with no path to the three required
  // items. An explicit, clamped ?redirect= still wins (review links,
  // MEH-1428), and consumers keep the MEH-810 default.
  // MEH-2233: called only from effects and handlers. If the URL has not been
  // read yet (a submit right after hydration), it reads it here, so an early
  // submit still honours ?redirect= (clamped by safeInternalRedirect).
  const landingFor = (me) => {
    const q = query ?? new URLSearchParams(window.location.search);
    const passed = safeInternalRedirect(q.get("redirect"), null);
    // MEH-4467: the admin address has one place to land.
    if (passed === null && onAdminHost()) return landingPath("/admin");
    return landingPath(passed, me?.producer_id ? "/producer/dashboard" : "/");
  };
  // MEH-2233: false in the server HTML and the first client render. Until it
  // flips, the page carries data-prehydration, which app/globals.css makes
  // non-interactive: a tap on a control React does not own yet would be lost.
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  // A blocked account cannot get past this form: say who to write to.
  const [blocked, setBlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  // MEH-2623: true after the first submit attempt — an empty email then shows
  // its inline message too (before that, an untouched empty field stays quiet).
  const [submitAttempted, setSubmitAttempted] = useState(false);
  // Eye-icon toggle for password visibility
  const [showPassword, setShowPassword] = useState(false);

  // Once the URL is read: ?email= prefills an untouched field, ?reset=1 toasts.
  // Stable on purpose: QueryReader re-runs on a new identity, and a second run
  // would toast twice.
  const onQuery = useCallback((/** @type {URLSearchParams} */ q) => {
    setQuery(q);
    const prefill = q.get("email");
    if (prefill) setEmail((current) => current || prefill);
    if (q.get("reset") === "1") {
      showToast.success(t("reset_success"));
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // MEH-1489 chunk C: an already-authenticated visitor never needs the login
  // form — bounce to the clamped ?redirect= target (falls back to "/" via the
  // MEH-810 helper). replace() so /login doesn't sit in history. Guests keep
  // the form + the ?reset=1 toast above; the register inbox screen has no token
  // so user stays null there (no redirect). Post-login/OAuth push() lands on
  // the same target, so this is idempotent, not a second navigation elsewhere.
  useEffect(() => {
    // The target needs ?redirect=, so wait until the URL is read.
    if (query && !authLoading && user) router.replace(landingFor(user));
  }, [query, authLoading, user, router]); // eslint-disable-line react-hooks/exhaustive-deps

  // MEH-2623: the submit button is never disabled for invalid input — a grey
  // button gives no reason, and Chrome hides autofilled values from JS until a
  // user gesture, so the first tap on a disabled button was lost. Validation
  // runs here instead: every field is marked touched (the inline messages
  // below appear), focus moves to the first bad field, and nothing is sent.
  // Values are read from the form too, so an autofill React has not seen yet
  // still counts.
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setBlocked(false);
    const fd = new FormData(e.currentTarget);
    const emailValue = email || String(fd.get("email") ?? "");
    const passwordValue = password || String(fd.get("password") ?? "");
    if (emailValue !== email) setEmail(emailValue);
    if (passwordValue !== password) setPassword(passwordValue);
    setSubmitAttempted(true);
    setEmailTouched(true);
    setPasswordTouched(true);
    if (!validateEmail(emailValue)) {
      document.getElementById("login-email")?.focus();
      return;
    }
    if (passwordValue.length < 1) {
      document.getElementById("login-password")?.focus();
      return;
    }
    setLoading(true);
    try {
      const me = await login(emailValue, passwordValue);
      router.push(landingFor(me));
    } catch (err) {
      // MEH-3305: the recovery-code panel takes over; nothing to show here.
      if (err instanceof PasskeyStepRequired) return;
      setError(formErrorMessage(err, tError, tError("generic")));
      setBlocked(isBlockedAccountError(err));
    } finally {
      setLoading(false);
    }
  };

  /** @param {string} message @param {unknown} [err] */
  const oauthFailed = (message, err) => {
    setError(message);
    setBlocked(isBlockedAccountError(err));
  };

  const googleConfigured = !!env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  const appleConfigured = !!env.NEXT_PUBLIC_APPLE_CLIENT_ID;
  const oauthAvailable = googleConfigured || appleConfigured;

  // MEH-788: split-screen hero image. f_auto,q_auto via the helper; object-cover
  // crops to each pane (tall on desktop, top band on mobile) — no baked ar so the
  // single asset serves both layouts without distortion.
  // REUSES: components/HomeProductCard.jsx:26 (optimizeCloudinary + next/image fill)
  const heroSrc = optimizeCloudinary(
    "https://res.cloudinary.com/dfzpscjks/image/upload/v1781201314/login/hero-produce-crate.jpg"
  );

  // Inline field-level validation.
  // onBlur flips the `*Touched` state; error / valid states below only
  // activate after the user has interacted with the field, so the form
  // doesn't show a sea of red borders before the user types anything.
  // MEH-2623: the submit handler (not a disabled button) stops a round-trip
  // the server would 4xx anyway.
  const emailInvalid =
    (emailTouched && email.length > 0 && !validateEmail(email)) ||
    (submitAttempted && !validateEmail(email));
  const emailValid = emailTouched && validateEmail(email);
  // MEH-418: drop the 8-char floor (post-MEH-306 there is no specific
  // minimum on /login — login validates against the stored hash, which
  // may be any length for legacy accounts). Keep a >= 1 defensive gate
  // so an empty password is stopped in handleSubmit (MEH-2623).
  // MEH-2256: the floor removal left `length > 0 && length < 1`, which no
  // integer satisfies — so «הזינו סיסמה» and the field's aria-invalid were
  // unreachable in every state a user can produce (measured in
  // e2e/flows/manual/auth.spec.ts). The intended predicate is "touched and
  // still empty": a screen reader now gets aria-invalid + the message on a
  // blurred empty password, mirroring the name field on /register.
  const passwordInvalid = passwordTouched && password.length === 0;
  const passwordValidLength = passwordTouched && password.length >= 1;

  // MEH-1489 chunk C: once a user is present the redirect above is in flight,
  // so the form is not shown. MEH-2233: while auth is still resolving the form
  // IS rendered (it is the page's first paint for every guest), marked
  // data-auth-pending; a visitor with a stored session never sees it, because
  // app/globals.css hides it under html[data-has-token]
  // (lib/prehydration-flags-inline.js) until auth has decided.
  // The redirect target comes from ?redirect=, so the reader renders in both
  // branches: the URL must be read even when the form never shows.
  // The mark a stored session saw during the sign-in check: the next one
  // replaces it, so it does not wait again.
  const markShown = usePlaceholderShown(authLoading);
  const queryReader = (
    <Suspense fallback={null}>
      <QueryReader onRead={onQuery} />
    </Suspense>
  );
  if (user) {
    // MEH-3809: signed in, on the way to the redirect target. Its own key, so
    // React does not reuse the form screen's root div for it (that reuse
    // counted as the whole page moving: CLS 0.30 on /login?redirect=, CI
    // 25/11), and the form screen's height, so the footer stays where it was.
    return (
      <div key="signed-in" className="min-h-[calc(100svh-180px)]">
        {queryReader}
        <BrandLoader label={t("loading")} className={markShown ? "loader-instant" : ""} />
      </div>
    );
  }

  return (
    <div
      key="form"
      className="min-h-[calc(100svh-180px)] flex flex-col bg-background lg:grid lg:grid-cols-2"
      data-auth-pending={authLoading ? "" : undefined}
      data-prehydration={mounted ? undefined : ""}
    >
      {/* Shown only to a stored session while auth decides (the form above is
          hidden for her then): app/globals.css, html[data-has-token]. */}
      {authLoading && (
        <div data-auth-pending-note className="hidden lg:col-span-2">
          <BrandLoader label={t("loading")} />
        </div>
      )}
      {queryReader}

      {/* Form pane — START (right) on desktop */}
      <div className="flex items-center justify-center px-4 py-12 md:py-16">
        {/* S9 "Two Doors": open fields on cream — no floating white auth card. */}
        <div className="w-full max-w-[416px] mx-auto grid gap-6">

        {/* Head — one headline that names the page (MEH-4467: no eyebrow above it) */}
        <div className="grid gap-3 text-start">
          {/* MEH-131: utility-login scale, not /about hero — headline-lg token (32px/900) */}
          <PageTitle kind="page">
            {t("title")}
          </PageTitle>
          {fromFavorites && (
            <p data-testid="login-reason" className="text-base text-fg-muted">
              {t("reason_favorites")}
            </p>
          )}
        </div>

        {/* MEH-3305: an admin whose passkey did not answer finishes here. */}
        {passkeyTicket && <PasskeyRecoveryPanel onSignedIn={(me) => router.push(landingFor(me))} />}

        {/* Only where a business owner added this device; first, because it
            is the quickest way in for her. */}
        {!passkeyTicket && (
          <PasskeyLoginButton onSuccess={(me) => router.push(landingFor(me))} onStart={() => oauthFailed("")} />
        )}

        {/* Social-first auth (S9 locked order): Google → Apple, then "או". */}
        {!passkeyTicket && oauthAvailable && (
          <>
            <div className="grid gap-2.5">
              {/* MEH-2080: Google/Apple can create an account from here, so
                  the buttons carry the consent the notice below states
                  (sign-in wrap). The backend stamps terms_accepted_at +
                  terms_version, as for /register. */}
              {googleConfigured && (
                <GoogleAuthButton
                  termsAccepted
                  onSuccess={(_credential, me) => router.push(landingFor(me))}
                  onError={oauthFailed}
                />
              )}
              {appleConfigured && (
                <AppleAuthButton
                  termsAccepted
                  onSuccess={(_credential, me) => router.push(landingFor(me))}
                  onError={oauthFailed}
                />
              )}
              {/* Directly under the buttons it describes, before any other
                  control: a consent notice must sit next to the button that
                  gives it. Locale-aware links, as on /register. */}
              <p
                data-testid="login-oauth-terms"
                className="text-sm leading-relaxed text-fg-muted text-start"
              >
                {t.rich(oauthTermsKey(googleConfigured, appleConfigured), {
                  tos: (chunks) => (
                    <LocaleLink href="/terms" target="_blank" className="text-primary underline">
                      {chunks}
                    </LocaleLink>
                  ),
                  privacy: (chunks) => (
                    <LocaleLink href="/privacy" target="_blank" className="text-primary underline">
                      {chunks}
                    </LocaleLink>
                  ),
                })}
              </p>
            </div>
            <div className="relative">
              <div className="absolute inset-0 flex items-center" aria-hidden="true">
                <div className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="px-3 bg-background text-fg-muted">{t("or")}</span>
              </div>
            </div>
          </>
        )}

        {/* Email + password — labels above, 54px field rhythm */}
        {/* MEH-2623: noValidate — our inline Hebrew messages replace the
            browser's own bubble; `required` stays on the inputs for a11y.
            MEH-2233: the form is in the server HTML now. method="post" and
            data-no-native-submit (stopped by lib/prehydration-flags-inline.js)
            keep a submit before hydration from sending the fields as a GET
            query string, i.e. the password in the URL. */}
        {!passkeyTicket && (
        <form onSubmit={handleSubmit} noValidate method="post" data-no-native-submit className="grid gap-4">
          <div className="grid gap-2 text-start">
            <label htmlFor="login-email" className="text-sm font-semibold text-text">
              {t("email_label")}
            </label>
            {/* dir=ltr wrapper → logical start/end resolve to left/right for the
                LTR email value, so adornment + padding stay aligned. */}
            <div dir="ltr" className="relative">
              <span className="absolute start-3 top-1/2 -translate-y-1/2 text-primary pointer-events-none" aria-hidden="true">
                <EnvelopeSimple size={18} weight="regular" />
              </span>
              <input
                id="login-email"
                // MEH-1599: locators for the ?redirect= round-trip spec
                // (25-role-reachability), per docs/E2E-LOCATORS.md.
                data-testid="login-email"
                name="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => setEmailTouched(true)}
                required
                autoComplete="username"
                // MEH-991 (LOGIN-04): S9 email field shows a format example.
                // MEH-1617: value moved to auth.login.email_placeholder.
                placeholder={t("email_placeholder")}
                aria-invalid={emailInvalid || undefined}
                // MEH-3191: point the field at its error so a screen reader reads it.
                aria-describedby={emailInvalid ? "login-email-error" : undefined}
                className={`w-full min-h-touch rounded-sm ps-11 pe-4 py-2 bg-surface-card text-text outline-none transition focus-visible:ring-2 focus-visible:ring-primary ${
                  emailInvalid
                    ? "border border-danger-400"
                    : emailValid
                      ? "border border-primary"
                      : "border border-control focus:border-primary"
                }`}
              />
            </div>
            {/* Keeps its height while empty, as the password line below. */}
            <div className="-mb-3 min-h-5 md:min-h-4">
            {emailInvalid && (
              <InlineMessage id="login-email-error" size="xs" className="text-start">{t("email_invalid")}</InlineMessage>
            )}
            {/* MEH-3816: no green tick next to a refused login — it read as «the password is right». */}
            {emailValid && !error && (
              <p className="text-xs text-primary text-start">{t("valid")}</p>
            )}
            </div>
          </div>

          <div className="grid gap-2 text-start">
            {/* label-row: field label at inline-start, forgot link at inline-end */}
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor="login-password" className="text-sm font-semibold text-text">
                {t("password_label")}
              </label>
              {/* MEH-215 journey C: locator for the login → forgot-password
                  hand-off spec (30-login-journey-c), per docs/E2E-LOCATORS.md. */}
              <Link
                href="/forgot-password"
                onClick={() => carryEmail(email || fieldValue("login-email"))}
                data-testid="login-forgot-link"
                className="tap-area text-xs font-medium text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
              >
                {t("forgot_password")}
              </Link>
            </div>
            <div dir="ltr" className="relative">
              <span className="absolute start-3 top-1/2 -translate-y-1/2 text-primary pointer-events-none" aria-hidden="true">
                <Lock size={18} weight="regular" />
              </span>
              <input
                id="login-password"
                data-testid="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onBlur={() => setPasswordTouched(true)}
                required
                autoComplete="current-password"
                // MEH-835: DO NOT add a minLength floor — login validates the
                // stored hash only (OWASP), so legacy <8-char accounts must be
                // able to sign in. Empty-submit is still blocked in handleSubmit
                // (MEH-2623). Regression of MEH-418.
                aria-invalid={passwordInvalid || undefined}
                aria-describedby={passwordInvalid ? "login-password-error" : undefined}
                className={`w-full min-h-touch rounded-sm ps-11 pe-12 py-2 bg-surface-card text-text outline-none transition focus-visible:ring-2 focus-visible:ring-primary ${
                  passwordInvalid
                    ? "border border-danger-400"
                    : passwordValidLength
                      ? "border border-primary"
                      : "border border-control focus:border-primary"
                }`}
              />
              {/* rtl-ok: eye toggle pinned to the inline-end of a dir="ltr" field (logical end-, documented exception) */}
              <Pressable
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute end-2 top-1/2 -translate-y-1/2 grid place-items-center w-11 h-11 rounded-full text-fg-muted hover:text-primary transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={showPassword ? t("password_hide") : t("password_show")}
                aria-pressed={showPassword}
              >
                {showPassword ? (
                  <EyeSlash size={20} weight="regular" aria-hidden="true" />
                ) : (
                  <Eye size={20} weight="regular" aria-hidden="true" />
                )}
              </Pressable>
            </div>
            {/* The line keeps its height while empty. The message appears on
                leaving the field, and that is the press on «כניסה»: a button
                that moved under the finger missed the press (MEH-4467). */}
            <div className="-mb-2 min-h-5 md:min-h-4">
            {passwordInvalid && (
              <InlineMessage id="login-password-error" size="xs" className="text-start">{t("password_required")}</InlineMessage>
            )}
            {passwordValidLength && !error && (
              <p className="text-xs text-primary text-start" data-testid="login-password-valid">{t("valid")}</p>
            )}
            </div>
          </div>

          {error && (
            /* MEH-215 journey C: the FORM-level error, distinct from the two
               field-level role="alert" nodes above it. A bare getByRole("alert")
               is ambiguous here (strict-mode violation, measured), so the spec
               targets this id. */
            <InlineMessage className="text-start" data-testid="login-error">
              <LoginErrorText blocked={blocked} text={error} />
            </InlineMessage>
          )}

          {/* Submit — S9 green pill + reading-forward arrow (Refs MEH-1033).
              Overrides the prior site-standard-rounded ("NOT green pill") constraint. */}
          <Button
            type="submit"
            size="lg"
            data-testid="login-submit"
            disabled={loading}
            className="w-full"
          >
            {loading ? (
              <span className="inline-flex items-center justify-center gap-2">
                <ButtonSpinner />
                {t("submitting")}
              </span>
            ) : (
              <span className="inline-flex items-center justify-center">
                {t("submit")}
                <ArrowRight size={18} weight="bold" aria-hidden="true" className="ms-1 rtl:rotate-180" />
              </span>
            )}
          </Button>
        </form>
        )}

        {/* Register — understated editorial text link (no box, no icon) */}
        <p className="text-center text-sm text-fg-muted">
          {t("no_account")}{" "}
          <Link
            href={registerHref}
            data-testid="login-register-link"
            className="font-medium text-accent underline underline-offset-4 decoration-accent/50 hover:decoration-accent transition"
          >
            {t("register_cta")}
          </Link>
        </p>
        </div>
      </div>

      {/* Image pane — END (left) on desktop only (MEH-788). After the form
          in the DOM: AuthHeroPane says why (MEH-4417). */}
      <AuthHeroPane src={heroSrc} sizes="(min-width: 1024px) 50vw" mark />
    </div>
  );
}
