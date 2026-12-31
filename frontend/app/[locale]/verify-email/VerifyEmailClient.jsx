// @ts-check
"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle, LinkBreak } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { detailToMessage } from "@/lib/errors";
import StatusPage from "@/components/StatusPage";
import { clearReturnPath, peekReturnPath } from "@/lib/post-auth-return";
import { takeClaimLanding } from "@/lib/claim-return";
import { landingPath } from "@/lib/safe-redirect";
import { routing } from "@/i18n/routing";
import { useResendVerification } from "@/lib/use-resend-verification";
import BrandLoader from "@/components/BrandLoader";
import InlineMessage from "@/components/ui/InlineMessage";
import MarkedText from "@/components/ui/MarkedText";

// MEH-2492: registration never logs the owner in (MEH-328 anti-enumeration),
// and the link is often opened in another browser or the mail app.
// MEH-3087: when the link is opened in the browser that registered, the API
// answers with a session, and this page keeps it and moves on. Every other
// browser gets no session and sees «כניסה להמשך», as before.
const REDIRECT_DELAY_MS = 1500;
const LOGIN_PATH = "/login";

// The server's verdict on the link itself: unknown, used up, cut short, or
// (409, a change of address) someone else holds that address by now.
// Anything else (no connection, 429, 5xx) may pass on another try, so the page
// must not call a good link dead.
const DEAD_LINK_STATUSES = new Set([404, 409, 410, 422]);

// MEH-3975: where an owner who signed up from the claim page goes once she is
// signed in. Set once per page load from the link's `claim` parameter
// (lib/claim-return.js), before the verify call; null for everyone else.
let claimLanding = null;

// Where a verified, already-logged-in user goes next. MEH-3661: a customer
// goes back to the page she signed up from (stored by /register), else "/".
function landingAfterVerify(user) {
  if (user?.producer_id) return "/producer/dashboard";
  return claimLanding || peekReturnPath() || "/";
}

// MEH-3661: leave for `landing`, forgetting the stored page first so a later
// verification (an email change) does not reuse it.
function leaveFor(landing) {
  clearReturnPath();
  window.location.assign(landingPath(landing)); // MEH-4467: on /en, the English page
}

// MEH-4467: the button's Link adds the page's language by itself, and a page
// stored on the English site already carries its «/en»: once is enough.
function linkHref(landing) {
  const locale = routing.locales.find((code) => landing.split(/[/?#]/)[1] === code);
  return locale ? landing.slice(locale.length + 1).replace(/^(?!\/)/, "/") : landing;
}

// MEH-3661: «כניסה להמשך» from another browser has no stored page; from the
// same browser without a session it carries the page on to /login.
function loginAfterVerifyHref() {
  const back = claimLanding || peekReturnPath();
  return back ? `${LOGIN_PATH}?redirect=${encodeURIComponent(back)}` : LOGIN_PATH;
}

// MEH-3087: keep the session the link returned and say where to go. A full
// page load follows, so AuthProvider starts from the stored token. If the
// profile read fails, the token is dropped and the cookies are cleared — the
// API only issues a session to a browser that had none, or in place of one that
// a change of address has just ended, so nothing is lost.
async function signInFromLink(accessToken) {
  if (!accessToken) return null;
  try {
    localStorage.setItem("token", accessToken);
    const me = await api.get("/auth/me");
    return landingAfterVerify(me.data);
  } catch {
    try {
      localStorage.removeItem("token");
    } catch { /* cannot remove: the logout call below ends the session on the server anyway */ }
    await api.post("/auth/logout").catch(() => { /* this browser already dropped the token; a failed logout leaves only a server row that expires */ });
    return null;
  }
}

function useRedirectWhenLoggedIn(verifyState) {
  const { user, loading } = useAuth();
  useEffect(() => {
    if (verifyState !== "success" || loading || !user) return undefined;
    // Full page load so AuthProvider re-fetches /auth/me and picks up
    // email_verified: true (dismisses the banner).
    const timer = setTimeout(() => {
      leaveFor(landingAfterVerify(user));
    }, REDIRECT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [verifyState, loading, user]);
  return { user, loading };
}

function VerifyEmailContent() {
  const t = useTranslations();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  // MEH-3975: read once. takeClaimLanding strips `claim` from the address,
  // and Next syncs replaceState into useSearchParams; a dependency on the
  // live value would re-run the effect and spend the verify token twice.
  const claimParam = useRef(searchParams.get("claim"));
  const claimTaken = useRef(false);
  const [verifyState, setVerifyState] = useState("loading"); // loading | success | error | retry
  const [attempt, setAttempt] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [linkLanding, setLinkLanding] = useState(null); // MEH-3087
  const asked = useRef(-1); // the attempt already sent: a link works once
  const { user, loading: authLoading } = useRedirectWhenLoggedIn(verifyState);

  useEffect(() => {
    // A change of address ends every session and hands this browser a new one.
    // A refresh still under way with the old cookie would undo that, so the
    // link waits until the page knows who is signed in.
    if (authLoading || asked.current === attempt) return;
    asked.current = attempt;
    if (!claimTaken.current) {
      claimTaken.current = true;
      claimLanding = takeClaimLanding(claimParam.current);
    }
    if (!token) return; // answered in the render below: nothing to ask
    api
      .post("/auth/verify-email", { token })
      .then(async (res) => {
        const landing = await signInFromLink(res?.data?.access_token);
        setLinkLanding(landing);
        setVerifyState("success");
        if (landing) leaveFor(landing);
      })
      .catch((err) => {
        if (!DEAD_LINK_STATUSES.has(err?.response?.status)) {
          setVerifyState("retry");
          return;
        }
        setVerifyState("error");
        setErrorMsg(
          detailToMessage(err.response?.data?.detail) || t("auth.verifyEmail.errors.invalid_or_expired")
        );
      });
  }, [token, t, attempt, authLoading]);

  // Known before any request, so said at once and not after a loader.
  if (!token) {
    return <VerifyError t={t} message={t("auth.verifyEmail.errors.invalid_link")} user={user} authLoading={authLoading} />;
  }

  // MEH-2567: both answers use the shared StatusPage layout (line icon,
  // no card); the red filled X and the amber envelope are gone. Copy unchanged.
  if (verifyState === "loading") {
    return (
      <BrandLoader
        label={`${t("auth.verifyEmail.loading_title")} ${t("auth.verifyEmail.loading_subtitle")}`}
        className="min-h-[calc(100svh-200px)]"
      />
    );
  }

  if (verifyState === "success") {
    return <VerifySuccess t={t} user={user} authLoading={authLoading} linkLanding={linkLanding} />;
  }

  if (verifyState === "retry") {
    const retry = () => {
      setVerifyState("loading");
      setAttempt((n) => n + 1);
    };
    return (
      <StatusPage
        testid="verify-email-retry-page"
        icon={LinkBreak}
        title={t("error.generic")}
        primary={{ label: t("error.retry"), onClick: retry, testid: "verify-email-retry" }}
        secondary={{ href: "/", label: t("auth.verifyEmail.error_cta"), quiet: true }}
      />
    );
  }

  return <VerifyError t={t} message={errorMsg} user={user} authLoading={authLoading} />;
}

// A dead link must still lead somewhere: signed in and unverified gets a new
// link from here; signed out is sent to sign in, where the banner offers it.
function VerifyError({ t, message, user, authLoading }) {
  const { resendSent, resendError, handleResend } = useResendVerification();
  const canResend = !authLoading && Boolean(user) && !user.email_verified;
  const signedOut = !authLoading && !user;
  const back = { href: linkHref(claimLanding || "/"), label: t("auth.verifyEmail.error_cta") }; // MEH-3975
  const action = canResend
    ? resendSent
      ? null
      : { onClick: handleResend, label: t("auth.verify.resend"), testid: "verify-email-resend" }
    : signedOut
      ? { href: loginAfterVerifyHref(), label: t("auth.verifyEmail.success_login_cta"), testid: "verify-email-login" }
      : null;
  return (
    <StatusPage
      icon={LinkBreak}
      title={t("auth.verifyEmail.error_title")}
      body={message}
      // No button until we know who is reading, so it never changes under a
      // finger (MEH-2492, as on success).
      primary={authLoading ? undefined : action || back}
      secondary={authLoading || !action ? undefined : { ...back, quiet: true }}
    >
      {signedOut && <p className="mt-2 text-fg-muted">{t("auth.verifyEmail.error_login_hint")}</p>}
      {canResend && resendSent && (
        <p role="status" className="mt-2 text-fg-muted"><MarkedText mark="done">{t("auth.verify.sent")}</MarkedText></p>
      )}
      {canResend && resendError && (
        <InlineMessage size="inherit" className="mt-2">{resendError}</InlineMessage>
      )}
    </StatusPage>
  );
}

// MEH-2492: three cases. Auth still resolving → title only (no CTA yet, so a
// logged-in user never sees «כניסה להמשך» flash). Logged in → "redirecting" +
// a CTA to the same landing. Logged out → the next step, and no auto-redirect.
// MEH-3087: a session from the link counts as logged in, with its own landing
// — the auth context has not caught up yet, the page load that follows does.
function VerifySuccess({ t, user, authLoading, linkLanding }) {
  const loggedIn = Boolean(linkLanding) || (!authLoading && Boolean(user));
  const loggedOut = !loggedIn && !authLoading && !user;
  const landing = linkLanding || landingAfterVerify(user);
  return (
    <StatusPage
      testid="verify-email-success"
      icon={CheckCircle}
      title={t("auth.verifyEmail.success_title")}
      body={
        loggedIn
          ? t("auth.verifyEmail.success_subtitle")
          : loggedOut
            ? t("auth.verifyEmail.success_login_subtitle")
            : null
      }
      primary={
        loggedIn
          ? { href: linkHref(landing), label: t("auth.verifyEmail.success_cta"), testid: "verify-email-continue" }
          : loggedOut
            ? { href: loginAfterVerifyHref(), label: t("auth.verifyEmail.success_login_cta"), testid: "verify-email-login" }
            : null
      }
    />
  );
}

export default function VerifyEmailClient() {
  const t = useTranslations();
  return (
    <Suspense
      fallback={
        <BrandLoader label={t("auth.verifyEmail.fallback_loading")} className="min-h-[calc(100svh-200px)]" />
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
