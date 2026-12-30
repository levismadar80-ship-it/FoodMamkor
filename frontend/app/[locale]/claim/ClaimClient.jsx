// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { LinkBreak, Storefront, WarningCircle } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { Link, getPathname, useRouter } from "@/i18n/navigation";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formErrorMessage, isUnverifiedEmailError } from "@/lib/errors";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import { ProducerClaimPreviewSchema, ProducerClaimResultSchema } from "@/lib/api-responses";
import { requiresFarmerDeclaration } from "@/lib/farmer-declaration";
import { clearClaimToken, readClaimToken, stashClaimToken } from "@/lib/claim-token";
import { useStoredValue } from "@/lib/use-client-store";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import StatusPage from "@/components/StatusPage";
import BrandLoader from "@/components/BrandLoader";
import ActionRow from "@/components/ui/ActionRow";
import Button, { buttonLook } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import InlineMessage from "@/components/ui/InlineMessage";
import UnverifiedEmailNotice from "@/components/UnverifiedEmailNotice";
// MEH-3662: one consent box on every handover page, one component for it.
import OwnerInviteConsents from "../owner-invite/OwnerInviteConsents";
import SocialConsentCheckbox from "@/components/SocialConsentCheckbox";
// MEH-4370: a /v/ preview code claims only with the WhatsApp code.
import ClaimPhoneCode, { CLAIM_PHONE_CODE_LENGTH, ContactUs } from "./ClaimPhoneCode";
import PageTitle from "@/components/ui/PageTitle";
import Pressable from "@/components/ui/Pressable";
import AuthUnreachableState from "@/components/AuthUnreachableState";
import { useCityLabel } from "@/lib/place-names-context";
import { hebrewLang } from "@/lib/hebrew-lang";

/**
 * Module:   ClaimClient
 * Purpose:  The page a business owner opens from the claim link (MEH-2321
 *           chunk B): see the draft we prepared, sign in with her OWN account,
 *           tick the same declarations as registration, and take the page.
 * Touches:  POST /producer-claim/preview {token} · POST /producer-claim
 *           (backend/app/routers/producer_claim.py). sessionStorage via
 *           lib/claim-token.js.
 * Does NOT: create accounts (GoogleAuthButton, /register and /login do), send
 *           analytics events (the token is a credential), or publish anything —
 *           the draft stays a draft until she sends it for review. The one
 *           exception: a page the admin published with consent while the link
 *           was out stays live (MEH-3945), and the explainer says so
 *           (`is_live`, MEH-3947).
 * Related:  app/[locale]/register/producer/RegisterProducerClient.jsx (the
 *           declaration boxes and their strings, reused verbatim) ·
 *           components/admin/ClaimLinkPanel.jsx (where the link is minted).
 * History:  MEH-4370: a /v/ preview code adds the WhatsApp-code step
 *           (ClaimPhoneCode). MEH-2324. MEH-3662: the terms and declaration boxes became one
 *           (OwnerInviteConsents, shared with /owner-invite). MEH-3122:
 *           «שלחו לי קישור חדש» on a link that is no longer active (POST /producer-claim/new-link-request — the admin
 *           is told and sends the link; nothing is shown or sent from here).
 *
 * Token flow: /claim/<token> stashes the token in this tab and replaces the
 * address with /claim, so nothing after the first request carries it — not
 * the login/register `redirect`, not Speed Insights, not Clarity.
 */

const VIEW = {
  LOADING: "loading",
  INVALID: "invalid",
  CLAIMED: "claimed",
  LOAD_ERROR: "load_error",
  READY: "ready",
};

/** @param {any} user */
const hasAnyBusiness = (user) => Boolean(user && (user.producer_id || user.is_producer));

/** @param {unknown} user @param {boolean} unreachable @param {string} view */
const isClaimSessionUnknown = (user, unreachable, view) =>
  !user && unreachable && [VIEW.CLAIMED, VIEW.READY].includes(view);

/**
 * MEH-4467: whether a code is needed depends on who asks (an account that
 * already proved this number needs none), so the preview waits for the sign-in
 * state and is read again when she signs in on this page. Waiting also means
 * an expired session is refreshed or dropped first, never answered with a 401.
 * @param {{ token: string | null, authLoading: boolean, user: any, attempt: number }} read
 */
const previewKeyOf = ({ token, authLoading, user, attempt }) =>
  token && !authLoading ? `${attempt}|${user?.id ?? "guest"}|${token}` : null;

export default function ClaimClient({ tokenFromPath = null }) {
  const t = useTranslations("claim");
  const tReg = useTranslations("auth.register.producer");
  const tErr = useTranslations("error");
  const locale = useLocale();
  const router = useRouter();
  // The token effect must run once per token, not once per router identity:
  // re-running it after a 404/409 has dropped the stored token would turn
  // "already claimed" into "invalid link".
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  });
  const { user, loading: authLoading, authUnreachable, logout, refreshUser } = useAuth();

  // MEH-4467: the token is read where it lives, not copied into state by an
  // effect. The tab's stored token: null when there is none, undefined on the
  // server and while hydrating (not read yet).
  const storedToken = useStoredValue(readClaimToken, undefined);
  // This tab refused to store the path's token (see the effect below).
  const [stashRefused, setStashRefused] = useState(false);
  let liveToken = null;
  if (tokenFromPath) liveToken = stashRefused ? tokenFromPath : null;
  else liveToken = storedToken ?? null;
  // The token this page works on, pinned once known: dropping the stored token
  // after a 404/409 must not turn "already claimed" into "invalid link".
  const [token, setToken] = useState(/** @type {string | null} */ (null));
  if (liveToken && liveToken !== token) setToken(liveToken);
  const [preview, setPreview] = useState(null);
  const [attempt, setAttempt] = useState(0);
  // The preview's outcome, with the {attempt, token, account} it answered: a newer
  // attempt shows the loader until its own answer arrives.
  const [loaded, setLoaded] = useState(/** @type {{ key: string, view: string } | null} */ (null));
  // MEH-3122: the link the server refused. Kept in memory only (storage is
  // cleared as before), so the owner can ask for a new one for THAT business.
  const [deadToken, setDeadToken] = useState(null);
  const [newLink, setNewLink] = useState("idle"); // idle | sending | sent | failed

  // MEH-3662: one box carries both the terms and the declaration.
  const [consented, setConsented] = useState(false);
  const [farmerConfirmed, setFarmerConfirmed] = useState(false);
  // MEH-3326: optional brand-post consent; unticked keeps any consent given
  // earlier (e.g. on WhatsApp), the server never clears it on a claim.
  const [socialConsent, setSocialConsent] = useState(false);
  const [phoneCode, setPhoneCode] = useState("");
  // The code field turns red with the error line, until she types again.
  const [codeRefused, setCodeRefused] = useState(false);
  const [validation, setValidation] = useState(null);
  const [submitError, setSubmitError] = useState(null);
  // MEH-4106: the claim needs a verified email; a 403 shows the resend notice.
  const [unverifiedHits, setUnverifiedHits] = useState(0);
  // Sign-in errors are the guest view's only; the form never shows them.
  const [authError, setAuthError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Move the token out of the address bar before anything else happens.
  useEffect(() => {
    if (tokenFromPath) {
      if (stashClaimToken(tokenFromPath)) {
        routerRef.current.replace("/claim");
        return;
      }
      // Storage refused (some private modes): keep it in memory for this
      // render tree only. The address keeps the token, and the claim works for
      // an owner already signed in. A guest who signs in from here lands on a
      // token-less /claim and sees "link not active"; reopening the emailed
      // link then works. Accepted as rare; a dedicated message needs new copy.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the outcome of this effect's own write to sessionStorage; nothing in render can know it before the write
      setStashRefused(true);
    }
  }, [tokenFromPath]);

  const previewKey = previewKeyOf({ token, authLoading, user, attempt });
  useEffect(() => {
    if (!previewKey) return undefined;
    let cancelled = false;
    const settle = (next) => setLoaded({ key: previewKey, view: next });
    api
      .post("/producer-claim/preview", { token })
      .then((response) => {
        if (cancelled) return;
        // Rule 19: a malformed payload is not a page to claim.
        const parsed = ProducerClaimPreviewSchema.safeParse(response.data);
        if (parsed.success) {
          setPreview(parsed.data);
          settle(VIEW.READY);
        } else {
          settle(VIEW.LOAD_ERROR);
        }
      })
      .catch((error) => {
        if (cancelled) return;
        const status = error?.response?.status;
        if (status === 404) {
          setDeadToken(token);
          clearClaimToken();
          settle(VIEW.INVALID);
        } else if (status === 409) {
          clearClaimToken();
          settle(VIEW.CLAIMED);
        } else {
          settle(VIEW.LOAD_ERROR);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [previewKey, token]);

  let view = VIEW.LOADING;
  if (token) view = loaded?.key === previewKey ? loaded.view : VIEW.LOADING;
  // No token yet: the path's is on its way to storage, or storage is not read
  // yet (server, hydration). Otherwise there is no link to speak for.
  else if (!tokenFromPath && storedToken !== undefined) view = VIEW.INVALID;

  // Where /login and /register send her back to: the token-less address, with
  // this locale's prefix (their redirect is a plain path, not locale-aware).
  const backHere = getPathname({ href: "/claim", locale });
  const loginHref = `/login?redirect=${encodeURIComponent(backHere)}`;
  const registerHref = `/register?redirect=${encodeURIComponent(backHere)}`;

  const farmerRequired = requiresFarmerDeclaration(preview?.category_names);
  const phoneRequired = Boolean(preview?.phone_code_required);

  const submit = async (e) => {
    e.preventDefault();
    setSubmitError(null);
    if (!consented) return setValidation(tReg("validation.terms_required"));
    if (farmerRequired && !farmerConfirmed) return setValidation(tReg("validation.farmer_required"));
    if (phoneRequired && phoneCode.length !== CLAIM_PHONE_CODE_LENGTH) {
      setCodeRefused(true);
      return setValidation(tErr("api.claim_phone_code_needed"));
    }
    setValidation(null);
    setSubmitting(true);
    try {
      const response = await api.post("/producer-claim", {
        token,
        // Same fold as registration: the grower line is part of the one
        // licensing declaration the server stamps (MEH-759 Chunk C).
        declaration_accepted: consented && (!farmerRequired || farmerConfirmed),
        terms_accepted: consented,
        social_consent: socialConsent,
        // MEH-3137: and on its own, so the server records it apart.
        ...(farmerRequired && { farmer_declaration_accepted: farmerConfirmed }),
        ...(phoneRequired && { phone_code: phoneCode }),
      });
      // Any 2xx means the draft is already hers. An unexpected body is logged,
      // not shown: calling it a failure would send her into a retry that the
      // server answers with "already claimed".
      if (!ProducerClaimResultSchema.safeParse(response.data).success) {
        console.warn("[claim] unexpected claim response shape");
      }
      // Hold the loading view until the dashboard opens: refreshUser returns
      // her as an owner, and the has-business view would flash in between.
      // Written as this read's outcome, not a latch: a page kept alive and
      // shown again re-reads, and that answer (409) must replace the loader.
      setLoaded({ key: previewKey, view: VIEW.LOADING });
      clearClaimToken();
      await refreshUser();
      router.push("/producer/dashboard");
    } catch (error) {
      if (isUnverifiedEmailError(error)) setUnverifiedHits((hits) => hits + 1);
      else setSubmitError(formErrorMessage(error, tErr, t("submit_error")));
      const refusal = error?.response?.data?.detail?.code;
      if (phoneRequired && PHONE_CODE_REFUSALS.has(refusal)) setCodeRefused(true);
      // Another account proved the number since the page was read (MEH-4467):
      // read it again, so the code step she now needs is there.
      if (refusal === "claim_phone_code_needed" && !phoneRequired) setAttempt((n) => n + 1);
    } finally {
      setSubmitting(false);
    }
  };

  if (view === VIEW.LOADING || (view === VIEW.READY && authLoading)) {
    return (
      <Shell>
        <BrandLoader label={t("loading")} testId="claim-loading" className="min-h-0 py-8" />
      </Shell>
    );
  }

  // MEH-2567: the three dead-end states share StatusPage (line icon, no
  // card, centred) with the 404 and the email pages. Copy unchanged.
  if (view === VIEW.INVALID) {
    const contact = { href: "/contact?topic=business", label: t("invalid.contact") };
    // MEH-3122: only when there is a link to speak for (not on a bare /claim),
    // and only until the request went out.
    const canAsk = Boolean(deadToken) && newLink !== "sent";
    const askForNewLink = async () => {
      if (newLink === "sending") return;
      setNewLink("sending");
      try {
        await api.post("/producer-claim/new-link-request", { token: deadToken });
        setNewLink("sent");
      } catch {
        setNewLink("failed");
      }
    };
    return (
      <StatusPage
        testid="claim-invalid"
        icon={LinkBreak}
        title={t("invalid.title")}
        body={t("invalid.body")}
        primary={
          canAsk
            ? { label: t("invalid.new_link"), onClick: askForNewLink, testid: "claim-new-link" }
            : contact
        }
        secondary={canAsk ? contact : null}
      >
        {newLink === "sent" && (
          <p className="mt-4 text-lg font-medium text-text" role="status" data-testid="claim-new-link-sent">
            {t("invalid.new_link_sent")}
          </p>
        )}
        {newLink === "failed" && (
          <div className="mt-4">
            <InlineMessage data-testid="claim-new-link-error">{tErr("generic")}</InlineMessage>
          </div>
        )}
      </StatusPage>
    );
  }

  // One predicate for both the claimed view and the signed-in form below.
  const hasBusiness = hasAnyBusiness(user);

  // MEH-4467: signed in, but the server could not confirm it: a retry, not the
  // guest's «sign in» or «open an account».
  if (isClaimSessionUnknown(user, authUnreachable, view)) {
    return <AuthUnreachableState />;
  }

  // MEH-4467: signed in, but the server could not confirm it: a retry, not the
  // guest's «sign in» or «open an account».
  const sessionUnknown = !user && authUnreachable;
  if (sessionUnknown && (view === VIEW.CLAIMED || view === VIEW.READY)) {
    return <AuthUnreachableState />;
  }

  if (view === VIEW.CLAIMED) {
    const contact = { href: "/contact?topic=business", label: t("claimed.contact") };
    // MEH-4103: the body tells the owner to find the page in the dashboard, so
    // a signed-in owner gets that door first. Usually she is reopening her own
    // link (1/12, «טעם של בית»); for anyone else it opens their own business.
    const dashboard = { href: "/producer/dashboard", label: t("has_business.dashboard") };
    let primary = { href: "/login", label: t("claimed.login") };
    if (hasBusiness) primary = dashboard;
    else if (user) primary = contact;
    return (
      <StatusPage
        testid="claim-claimed"
        icon={Storefront}
        title={t("claimed.title")}
        body={t("claimed.body")}
        primary={primary}
        secondary={user && !hasBusiness ? null : contact}
      />
    );
  }

  if (view === VIEW.LOAD_ERROR) {
    return (
      <StatusPage
        testid="claim-load-error"
        icon={WarningCircle}
        body={tErr("generic")}
        bodyRole="alert"
        primary={{ label: tErr("retry"), onClick: () => setAttempt((n) => n + 1), testid: "claim-retry" }}
      />
    );
  }

  const isAdmin = user?.role === "admin";

  return (
    <Shell testid="claim-ready">
      <Preview preview={preview} kicker={t("kicker")} />
      {/* An account that already has a business can't take this one, so what
          happens after taking it is not said there. */}
      {(isAdmin || !hasBusiness) && (
        <p className="text-fg-muted mb-6" data-testid="claim-explainer">
          {/* MEH-3947: a link that outlived publish-with-consent opens a live page. */}
          {t(preview.is_live ? "explainer_live" : "explainer")}
        </p>
      )}

      {!user && (
        <div data-testid="claim-logged-out" className="space-y-4">
          <p className="text-text">{t("logged_out.body")}</p>
          <GoogleAuthButton onError={(msg) => setAuthError(msg)} />
          <PrimaryLink href={registerHref} testid="claim-email-signup" className="w-full">
            {t("logged_out.email_signup")}
          </PrimaryLink>
          <p className="text-sm text-fg-muted">{t("logged_out.email_note")}</p>
          <p className="text-sm text-fg-muted">
            {t("logged_out.have_account")}{" "}
            <Link href={loginHref} data-testid="claim-login" className="text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">
              {t("logged_out.login")}
            </Link>
          </p>
          {authError && (
            <InlineMessage data-testid="claim-auth-error">
              {authError}
            </InlineMessage>
          )}
        </div>
      )}

      {user && isAdmin && (
        <div data-testid="claim-admin" className="space-y-4">
          <p className="text-text">{t("admin.body")}</p>
          <SwitchAccount onClick={logout}>{t("admin.switch_account")}</SwitchAccount>
        </div>
      )}

      {user && !isAdmin && hasBusiness && (
        <div data-testid="claim-has-business" className="space-y-4">
          <p className="text-text">
            {t.rich("has_business.body", {
              contact: (chunks) => <ContactUs label={chunks} testid="claim-has-business-contact" />,
            })}
          </p>
          <ActionRow className="gap-3">
            <PrimaryLink href="/producer/dashboard">{t("has_business.dashboard")}</PrimaryLink>
            <SwitchAccount onClick={logout}>{t("has_business.switch_account")}</SwitchAccount>
          </ActionRow>
        </div>
      )}

      {user && !isAdmin && !hasBusiness && (
        <form onSubmit={submit} noValidate data-testid="claim-form" className="space-y-4">
          <p className="text-sm text-fg-muted">
            {/* The address is LTR inside an RTL sentence: isolate it, or the
                trailing dot jumps to its other side. */}
            {t.rich("eligible.signed_in_as", {
              email: user.email,
              addr: (chunks) => <bdi dir="ltr">{chunks}</bdi>,
            })}{" "}
            {t("eligible.not_you")}{" "}
            <Pressable
              type="button"
              onClick={logout}
              data-testid="claim-switch-account"
              className="tap-area text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
            >
              {t("eligible.switch_account")}
            </Pressable>
          </p>

          <OwnerInviteConsents
            testIdPrefix="claim"
            consent={consented}
            onConsent={setConsented}
            farmerRequired={farmerRequired}
            farmer={farmerConfirmed}
            onFarmer={setFarmerConfirmed}
          />

          <SocialConsentCheckbox
            checked={socialConsent}
            onChange={setSocialConsent}
            testId="claim-social-consent"
          />

          {phoneRequired && (
            <ClaimPhoneCode
              token={token}
              hint={preview.phone_hint ?? null}
              code={phoneCode}
              codeRefused={codeRefused}
              onCode={(next) => {
                setPhoneCode(next);
                setCodeRefused(false);
              }}
              onSent={() => {
                setPhoneCode("");
                setCodeRefused(false);
                setValidation(null);
                setSubmitError(null);
              }}
              onUnverified={() => setUnverifiedHits((hits) => hits + 1)}
            />
          )}

          {unverifiedHits > 0 && !validation && (
            <UnverifiedEmailNotice key={unverifiedHits} focusOnMount text={t("verify_gate")} />
          )}
          {(validation || submitError) && (
            <InlineMessage data-testid="claim-error">
              {validation || submitError}
            </InlineMessage>
          )}

          <Button
            type="submit"
            data-testid="claim-submit"
            disabled={submitting || (phoneRequired && !preview.phone_hint)}
            variant="primary" size="lg" className="w-full"
          >
            {submitting ? t("eligible.submitting") : t("eligible.submit")}
          </Button>
        </form>
      )}
    </Shell>
  );
}

// The two answers of POST /producer-claim that are about the code itself.
const PHONE_CODE_REFUSALS = new Set(["claim_phone_code_wrong", "claim_phone_code_needed"]);

/** @param {{ children: import("react").ReactNode, testid?: string }} props */
function Shell({ children, testid }) {
  return (
    <div className="max-w-xl mx-auto px-4 py-10" data-testid={testid}>
      <Card padding="xl">{children}</Card>
    </div>
  );
}

function isCloudinaryUrl(value) {
  try {
    return new URL(value).hostname === "res.cloudinary.com";
  } catch {
    return false;
  }
}

function Preview({ preview, kicker }) {
  const cityLabel = useCityLabel();
  // next/image throws on a host next.config does not allow, so an image from
  // anywhere else is left out rather than breaking the page.
  const src = isCloudinaryUrl(preview.image)
    ? optimizeCloudinary(preview.image, { aspectRatio: IMAGE_RATIOS.banner, width: 640 })
    : null;
  return (
    <div className="mb-4" data-testid="claim-preview">
      <p className="text-sm font-medium text-primary mb-2">{kicker}</p>
      {src && (
        <div className="relative w-full aspect-video overflow-hidden rounded-md bg-background mb-4">
          <Image src={src} alt={preview.name} fill sizes="(max-width: 640px) 100vw, 560px" className="object-cover" />
        </div>
      )}
      <PageTitle kind="page" data-testid="claim-name">
        {preview.name}
      </PageTitle>
      {preview.city && <p className="text-fg-muted mt-1">{cityLabel(preview.city)}</p>}
      {preview.short_description && <p className="text-text mt-3" lang={hebrewLang(preview.short_description)}>{preview.short_description}</p>}
    </div>
  );
}

/** @param {{ href: string, children: import("react").ReactNode, testid?: string, className?: string }} props */
function PrimaryLink({ href, children, testid, className = "w-full sm:w-auto" }) {
  return (
    <Link
      href={href}
      data-testid={testid}
      className={`${buttonLook()} ${className}`}
    >
      {children}
    </Link>
  );
}

function SwitchAccount({ onClick, children }) {
  return (
    <Button variant="outlined" size="md"
      type="button"
      onClick={onClick}
      data-testid="claim-switch-account"
      className="w-full sm:w-auto"
    >
      {children}
    </Button>
  );
}
