// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { WarningCircle } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formErrorMessage } from "@/lib/errors";
import { firstFailureMessage } from "@/lib/password-messages";
import { OwnerInvitePublicSchema } from "@/lib/api-responses";
import { optimizeCloudinary, isStoredPhoto, IMAGE_RATIOS } from "@/lib/cloudinary";
import {
  clearOwnerInviteToken,
  readOwnerInviteCodeSent,
  readOwnerInviteToken,
  stashOwnerInviteCodeSent,
  stashOwnerInviteToken,
} from "@/lib/claim-token";
import { useStoredValue } from "@/lib/use-client-store";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import useFreshGoogleCredential from "./useFreshGoogleCredential";
import { env } from "@/lib/env";
import PasswordInput from "@/components/PasswordInput";
import StatusPage from "@/components/StatusPage";
import BrandLoader from "@/components/BrandLoader";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import EmailField from "@/components/ui/EmailField";
import OneTimeCodeInput from "@/components/ui/OneTimeCodeInput";
import InlineMessage from "@/components/ui/InlineMessage";
import { loginHrefBackHere } from "@/lib/safe-redirect";
import SocialConsentCheckbox from "@/components/SocialConsentCheckbox";
import DeadOwnerLink from "../claim/DeadOwnerLink";
import OwnerInviteConsents from "./OwnerInviteConsents";
import OwnerInviteExistingAccount from "./OwnerInviteExistingAccount";
import PageTitle from "@/components/ui/PageTitle";
import AuthUnreachableState from "@/components/AuthUnreachableState";
import { useCityLabel } from "@/lib/place-names-context";
import { hebrewLang } from "@/lib/hebrew-lang";

/**
 * Module:   OwnerInviteClient
 * Purpose:  What a business owner opens from the link we send, of either kind
 *           (/owner-invite/, and since MEH-4821 /c/ through ../claim/OwnerLinkClient): she
 *           SEES the page we built for her, proves an address with a 6-digit
 *           code, chooses a password, accepts the terms and signs the
 *           licensing declaration. If the page was still hidden, her approval
 *           is what puts it in front of anyone. She then lands in her
 *           dashboard, signed in.
 * Touches:  POST /auth/owner-invite/open · POST /auth/owner-invite/email-code
 *           · POST /auth/owner-invite/accept
 *           (backend/app/routers/producer_owner_invite.py). sessionStorage via
 *           lib/claim-token.js.
 * Does NOT: ask her to sign in first (there is no account until she accepts —
 *           that is the whole difference from /claim), or let
 *           her EDIT the page from here — the preview is read-only and the
 *           note under it points at the dashboard.
 * Related:  app/[locale]/claim/ClaimClient.jsx (the DRAFT sibling) ·
 *           app/[locale]/register/producer/RegisterProducerClient.jsx (the
 *           declaration copy, reused by KEY so there is no second wording) ·
 *           components/admin/OwnerInvitePanel.jsx (where the link is minted).
 * History:  MEH-2974 (v2: a read-only address, no preview, no code —
 *           superseded by the card's v3 revision of 12/11). MEH-3662: one
 *           step at a time (address → code → password and consent), and
 *           «המשך עם Google» above the form. Google only signs her in: the
 *           page then renders OwnerInviteExistingAccount, whose code step is
 *           unchanged, so no server check is skipped.
 *
 * Why the address is editable and then PROVED, rather than simply trusted:
 * most businesses reach us on Instagram or WhatsApp and we hold no address
 * for them, so the link travels with none on it. A typed address that is
 * never checked is two bugs waiting — a typo locks her out of the account she
 * just created, and a stranger's address chosen on purpose hands the page to
 * someone else. The code is what turns a typed string into a proven one, and
 * `email_verified=true` on the new account rests on it.
 *
 * Token flow, copied from /claim (MEH-2324) because the reasoning carries
 * over and the token here is strictly more powerful: /owner-invite/<token>
 * stashes the token in this tab and replaces the address with /owner-invite,
 * so nothing after the first request carries it — not Speed Insights, not
 * Clarity, not a Sentry breadcrumb. `lib/claim-token.js` also scrubs what was
 * recorded BEFORE the swap.
 */

const VIEW = {
  LOADING: "loading",
  INVALID: "invalid",
  LOAD_ERROR: "load_error",
  READY: "ready",
};

/** @param {unknown} user @param {boolean} unreachable */
const isSessionUnknown = (user, unreachable) => !user && unreachable;

/** @param {string} view @param {boolean} authLoading */
const isWaiting = (view, authLoading) =>
  view === VIEW.LOADING || (view === VIEW.READY && authLoading);

// Where an invite link keeps its token, and the address that replaces it.
/** @type {Readonly<{ address: string, read: () => string, stash: (token: string) => boolean, clear: () => void }>} */
const INVITE_LINK = Object.freeze({
  address: "/owner-invite",
  read: readOwnerInviteToken,
  stash: stashOwnerInviteToken,
  clear: clearOwnerInviteToken,
});

/** An account the server refuses. /claim explains both cases; on an invite the
 * server's own reason is shown (OwnerInviteExistingAccount). @param {any} user */
const mayNotTake = (user) =>
  Boolean(user && (user.role === "admin" || user.producer_id || user.is_producer));

/** A dead link, or a session that may not use a live one. */
const isRefused = (view, authLoading, user) =>
  view === VIEW.INVALID || (view === VIEW.READY && !authLoading && mayNotTake(user));

const sendCodeKey = (sending, sentTo) => {
  if (sending) return "sending_code";
  return sentTo ? "existing.resend" : "continue_with_email";
};

/**
 * `link` and `otherwise` are the claim link's (../claim/OwnerLinkClient.jsx):
 * its storage and address, and what to show for a link this page does not take.
 * @param {{
 *   tokenFromPath?: string | null,
 *   link?: typeof INVITE_LINK,
 *   otherwise?: import("react").ReactNode,
 * }} props
 */
export default function OwnerInviteClient({ tokenFromPath = null, link = INVITE_LINK, otherwise = null }) {
  const t = useTranslations("owner_invite");
  const tClaim = useTranslations("claim");
  // `otherwise` is a new element on every render; only its presence counts.
  const hasOtherwise = Boolean(otherwise);
  const tReg = useTranslations("auth.register.producer");
  const tErr = useTranslations("error");
  const tMissing = useTranslations("forms.missing");
  const tOauth = useTranslations("auth.oauth");
  // MEH-628's scoped translator for password-policy failure copy — the same
  // one ResetPasswordClient hands to `firstFailureMessage`. Separate from
  // `tReg` because the strings live in a different namespace, and reusing the
  // existing keys is what keeps this page from inventing a second wording for
  // "that password has appeared in a breach".
  const tPasswordValidation = useTranslations("auth.passwordValidation");
  const router = useRouter();
  // The token effect must run once per token, not once per router identity.
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  });
  const { user, loading: authLoading, authUnreachable, refreshUser } = useAuth();
  // MEH-3675: the Google credential from a sign-in on THIS page. The
  // existing-account form sends it instead of an email code; the server
  // takes it only while it is a few minutes old.
  const [googleCredential, setGoogleCredential] = useFreshGoogleCredential(user?.id);

  // MEH-4467: the token is read where it lives, not copied into state by an
  // effect. The tab's stored token: null when there is none, undefined on the
  // server and while hydrating (not read yet).
  const storedToken = useStoredValue(link.read, undefined);
  // This tab refused to store the path's token (see the effect below).
  const [stashRefused, setStashRefused] = useState(false);
  let liveToken = null;
  if (tokenFromPath) liveToken = stashRefused ? tokenFromPath : null;
  else liveToken = storedToken ?? null;
  // The token this page works on, pinned once known: dropping the stored token
  // after a 404 must not change which link the page speaks for.
  const [token, setToken] = useState(/** @type {string | null} */ (null));
  if (liveToken && liveToken !== token) setToken(liveToken);
  const [invite, setInvite] = useState(null);
  const [attempt, setAttempt] = useState(0);
  // The invite read's outcome, with the {attempt, token} it answered: a newer
  // attempt shows the loader until its own answer arrives.
  const [loaded, setLoaded] = useState(/** @type {{ key: string, view: string } | null} */ (null));
  // A view an action decided (the link died on send or accept). It wins over
  // the read's outcome.
  const [forcedView, setView] = useState(/** @type {string | null} */ (null));

  // v3. `email` is seeded from the invite when it carries one and is hers to
  // change until a code has been sent; `codeSentTo` is the address the live
  // code belongs to, so changing the address after a send retracts the code
  // rather than letting her submit one address with another's code (the server
  // refuses that too — this is the UI half, so she is not told «הקוד לא תואם»
  // for something she can see is wrong).
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSentTo, setCodeSentTo] = useState(null);
  const [sendingCode, setSendingCode] = useState(false);
  const [socialConsent, setSocialConsent] = useState(false);
  const [password, setPassword] = useState("");
  // MEH-3662: one box carries both the terms and the declaration.
  const [consented, setConsented] = useState(false);
  const [farmerConfirmed, setFarmerConfirmed] = useState(false);
  const [validation, setValidation] = useState(null);
  const [submitError, setSubmitError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Move the token out of the address bar before anything else happens.
  useEffect(() => {
    if (tokenFromPath) {
      if (link.stash(tokenFromPath)) {
        routerRef.current.replace(link.address);
        return;
      }
      // Storage refused (some private modes): keep it in memory for this
      // render tree only. The address keeps the token and the flow still
      // works — this page needs no navigation away and back, unlike /claim,
      // because there is no sign-in step in the middle.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the outcome of this effect's own write to sessionStorage; nothing in render can know it before the write
      setStashRefused(true);
    }
  }, [tokenFromPath, link]);

  const readKey = token ? `${attempt}|${token}` : null;
  useEffect(() => {
    if (!readKey) return undefined;
    let cancelled = false;
    const settle = (next) => setLoaded({ key: readKey, view: next });
    // In the body, not the address: a /c/ code is the whole credential.
    api.post("/auth/owner-invite/open", { token })
      .then((response) => {
        if (cancelled) return;
        // Rule 19: a malformed payload is not an invite to accept.
        const parsed = OwnerInvitePublicSchema.safeParse(response.data);
        if (parsed.success) {
          setInvite(parsed.data);
          // `?? ""` and not `|| ""`: both land on an empty field here, but
          // the nullish form says what the API means — null is "no address was
          // ever entered", which is a different fact from an empty string.
          setEmail(parsed.data.email ?? "");
          // MEH-3025: a code was already sent from this link before a reload.
          // Put her address back and treat that code as live, so she can type
          // it instead of being left with a disabled button and no reason.
          const sentTo = readOwnerInviteCodeSent(token);
          if (sentTo) {
            setEmail(sentTo);
            setCodeSentTo(sentTo.trim().toLowerCase());
          }
          settle(VIEW.READY);
        } else {
          settle(VIEW.LOAD_ERROR);
        }
      })
      .catch((error) => {
        if (cancelled) return;
        // The server answers ONE 404 for every dead link — expired, used,
        // replaced, cancelled, never existed — so there is one view for it.
        // Anything else is a fault on our side and keeps its own retry.
        if (error?.response?.status === 404) {
          // `otherwise` reads the same stored link and clears it itself.
          if (!hasOtherwise) link.clear();
          settle(VIEW.INVALID);
        } else {
          settle(VIEW.LOAD_ERROR);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [readKey, token, link, hasOtherwise]);

  let view = VIEW.LOADING;
  if (forcedView) view = forcedView;
  else if (token) view = loaded?.key === readKey ? loaded.view : VIEW.LOADING;
  // No token yet: the path's is on its way to storage, or storage is not read
  // yet (server, hydration). Otherwise there is no link to speak for.
  else if (!tokenFromPath && storedToken !== undefined) view = VIEW.INVALID;

  const farmerRequired = Boolean(invite?.requires_farmer_declaration);
  const trimmedEmail = email.trim();
  // Two different promises, so two different strings: a hidden page goes live
  // when she presses the button, an already-live one does not. Both strings
  // are approved copy (<hebrew_copy> v3).
  const submitLabel = invite?.will_publish ? t("submit_publish") : tClaim("eligible.submit");
  const codeIsLive = Boolean(codeSentTo) && codeSentTo === trimmedEmail.toLowerCase();
  // MEH-3662: the rest of the form waits for a full code. Not a check that
  // the code is RIGHT — only the server knows that — just that she has one.
  const codeComplete = codeIsLive && /^\d{6}$/.test(code.trim());

  // The form's one line says what is missing, and the focus goes to that field.
  /** @param {string} id @param {string} line */
  const askFor = (id, line) => {
    setValidation(line);
    document.getElementById(id)?.focus();
  };

  const linkDied = () => {
    if (!hasOtherwise) link.clear();
    setView(VIEW.INVALID);
  };

  // Hold the loading view until the dashboard opens: refreshUser returns her as
  // an owner, and any intermediate view would flash in between. Written as this
  // read's outcome, not a forced view: a page kept alive and shown again
  // re-reads, and that answer must replace the loader.
  const accepted = () => {
    setLoaded({ key: readKey, view: VIEW.LOADING });
    link.clear();
  };

  const sendCode = async () => {
    setSubmitError(null);
    setValidation(null);
    if (!trimmedEmail) return askFor("owner-invite-email", t("email_required"));
    setSendingCode(true);
    try {
      await api.post("/auth/owner-invite/email-code", {
        token,
        email: trimmedEmail,
      });
      // The server's answer is deliberately the same for an address that is
      // free, one that already has an account, and one whose send failed — it
      // takes an arbitrary address from whoever holds the link, so a different
      // answer would be an account-existence oracle. So this branch cannot and
      // must not tell her which happened; it says a code is on its way and
      // where to look if it is not.
      setCodeSentTo(trimmedEmail.toLowerCase());
      stashOwnerInviteCodeSent(token, trimmedEmail);
      setCode("");
    } catch (error) {
      if (error?.response?.status === 404) return linkDied();
      setSubmitError(formErrorMessage(error, tErr, tErr("generic")));
    } finally {
      setSendingCode(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    // MEH-3662: on the first step the form has no submit button, so Enter in
    // the address field lands here. Treat it as «שליחת קוד אימות».
    if (!codeIsLive) return sendCode();
    setSubmitError(null);
    if (!trimmedEmail) return askFor("owner-invite-email", t("email_required"));
    if (!code.trim()) return askFor("owner-invite-code", tErr("api.owner_invite_code_required"));
    if (!password) return askFor("pw-password", tMissing("password"));
    if (!consented) return setValidation(tReg("validation.terms_required"));
    if (farmerRequired && !farmerConfirmed) return setValidation(tReg("validation.farmer_required"));
    setValidation(null);
    setSubmitting(true);
    try {
      const res = await api.post("/auth/owner-invite/accept", {
        token,
        email: trimmedEmail,
        code: code.trim(),
        password,
        // Same fold as registration and /claim: the grower line is part of the
        // ONE licensing declaration the server stamps (MEH-759 Chunk C).
        declaration_accepted: consented && (!farmerRequired || farmerConfirmed),
        terms_accepted: consented,
        // MEH-3137: and on its own, so the server records it apart.
        ...(farmerRequired && { farmer_declaration_accepted: farmerConfirmed }),
        social_consent: socialConsent,
      });
      accepted();
      // The accept answers with her access token. Without storing it she is
      // not signed in: refreshUser returns early on an empty token and the
      // dashboard guard sends her to /login — or, in a browser where another
      // account is signed in, opens the dashboard as that account. Same line
      // as RegisterProducerClient's upgrade path.
      localStorage.setItem("token", res.data.access_token);
      await refreshUser({ roleChanged: true });
      router.push("/producer/dashboard");
    } catch (error) {
      const status = error?.response?.status;
      const detail = error?.response?.data?.detail;
      if (status === 404) {
        // The link died between load and submit (a resend, a cancel, or the
        // expiry passing while the form was open).
        return linkDied();
      }
      if (status === 422 && detail && typeof detail === "object" && Array.isArray(detail.failures)) {
        // The server-only half of the password policy (deny-list, HIBP) — the
        // live checklist in PasswordInput cannot know these.
        setSubmitError(firstFailureMessage(detail.failures, tPasswordValidation));
        return;
      }
      setSubmitError(formErrorMessage(error, tErr, t("submit_error")));
    } finally {
      setSubmitting(false);
    }
  };

  if (hasOtherwise && isRefused(view, authLoading, user)) return otherwise;

  // MEH-3256 (D8): wait for the session before choosing a form, or a
  // signed-in owner sees the new-account form flash first.
  if (isWaiting(view, authLoading)) {
    return (
      <Shell>
        <BrandLoader label={tClaim("loading")} testId="owner-invite-loading" className="min-h-0 py-8" />
      </Shell>
    );
  }

  if (view === VIEW.INVALID) {
    return <DeadOwnerLink token={token} testid="owner-invite-invalid" />;
  }

  if (view === VIEW.LOAD_ERROR) {
    return (
      <StatusPage
        testid="owner-invite-load-error"
        icon={WarningCircle}
        body={tErr("generic")}
        bodyRole="alert"
        primary={{
          label: tErr("retry"),
          onClick: () => setAttempt((n) => n + 1),
          testid: "owner-invite-retry",
        }}
      />
    );
  }

  // MEH-4467: signed in, but the server could not confirm it: a retry, not the
  // new-account form.
  if (isSessionUnknown(user, authUnreachable)) return <AuthUnreachableState />;

  return (
    <Shell
      testid="owner-invite-ready"
      reserve={
        user
          ? null
          : reserveBelowCard({
              codeIsLive,
              codeComplete,
              hasPassword: password.length > 0,
              farmerRequired,
              hasMessage: Boolean(validation || submitError),
            })
      }
    >
      <OwnerLinkIntro invite={invite} />

      {user ? (
        // MEH-3256 (D8): a signed-in account accepts as itself. The server
        // refuses an admin account or one that already has a business.
        <OwnerInviteExistingAccount
          token={token}
          invite={invite}
          accountEmail={user.email || ""}
          submitLabel={submitLabel}
          onInvalid={linkDied}
          onAccepted={accepted}
          googleCredential={googleCredential}
          onGoogleExpired={() => setGoogleCredential(null)}
        />
      ) : (
      <>
      <p className="text-text mb-3" data-testid="owner-invite-account-why">{tClaim("logged_out.body")}</p>
      {/* The link only when the token has left the address bar: the login
          page carries this address in ?redirect=, and the token must not. */}
      {!tokenFromPath && (
        <p className="text-sm text-fg-muted mb-4" data-testid="owner-invite-has-account">
          {t("existing.has_account")}{" "}
          {/* eslint-disable-next-line design-system/no-html-anchor -- loginHrefBackHere() already carries the /en prefix; ui/Link would add a second one */}
          <a href={loginHrefBackHere()} className="text-primary text-link" data-testid="owner-invite-login-link">
            {t("existing.login_link")}
          </a>
        </p>
      )}
      {/* MEH-3662: Google signs her in, and the signed-in branch above takes
          over. A new Google account is a consumer account until she accepts. */}
      {/* Without a client id GoogleAuthButton renders nothing, and «או»
          would sit under an empty space. */}
      {env.NEXT_PUBLIC_GOOGLE_CLIENT_ID && (
        <div className="mb-4" data-testid="owner-invite-google">
          <GoogleAuthButton onSuccess={setGoogleCredential} onError={(msg) => setSubmitError(msg)} />
          <div className="flex items-center gap-3 my-4 text-sm text-fg-muted">
            <span className="flex-1 border-t border-border" />
            <span>{tOauth("or")}</span>
            <span className="flex-1 border-t border-border" />
          </div>
        </div>
      )}
      <form onSubmit={submit} noValidate data-testid="owner-invite-form" className="space-y-4">
        <div>
          <EmailField
            id="owner-invite-email"
            aria-required="true"
            data-testid="owner-invite-email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              // Editing the address after a send retracts the code: the one
              // she holds belongs to the address she just left.
              setCodeSentTo(null);
            }}
          />
        </div>

        {/* The code step. Rendered as its own block rather than folded into
            the address field, because it is a separate round trip she has to
            wait for — and because the confirmation sentence has to sit where
            she is looking when it arrives. */}
        <div>
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={sendCode}
            disabled={sendingCode}
            data-testid="owner-invite-send-code"
            className="w-full"
          >
            {t(sendCodeKey(sendingCode, codeSentTo))}
          </Button>
          {codeSentTo && (
            <p
              className="text-sm text-fg-muted mt-2"
              role="status"
              data-testid="owner-invite-code-sent"
            >
              {t("code_sent")}
            </p>
          )}
        </div>

        {codeIsLive && (
          <div>
            <OneTimeCodeInput
              label={t("code_label")}
              id="owner-invite-code"
              data-testid="owner-invite-code"
              value={code}
              onChange={setCode}
              className="tracking-[0.3em]"
            />
          </div>
        )}

        {codeComplete && (
          <>
          <PasswordInput
            name="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t("password_placeholder")}
            ariaLabel={t("password_label")}
            testId="owner-invite-password"
          />

          <OwnerInviteConsents
            consent={consented}
            onConsent={setConsented}
            farmerRequired={farmerRequired}
            farmer={farmerConfirmed}
            onFarmer={setFarmerConfirmed}
          />
          <SocialConsentCheckbox checked={socialConsent} onChange={setSocialConsent} testId="owner-invite-social-consent" />
          </>
        )}

        {(validation || submitError) && (
          <InlineMessage data-testid="owner-invite-error">
            {validation || submitError}
          </InlineMessage>
        )}

        {codeComplete && (
          <Button
            type="submit"
            data-testid="owner-invite-submit"
            disabled={submitting}
            variant="primary"
            size="lg"
            className="w-full"
          >
            {submitting ? t("submitting") : submitLabel}
          </Button>
        )}
      </form>
      </>
      )}
    </Shell>
  );
}

// What the line under the preview says, by what accepting does to the page.
const NOTE_BY_STATE = Object.freeze({
  draft: { from: "claim", key: "explainer" },
  hidden: { from: "owner_invite", key: "preview_note" },
  live: { from: "claim", key: "explainer_live" },
});

/** The top of the page: who is writing, what is ready, and what it looks like.
 * @param {{ invite: any }} props */
function OwnerLinkIntro({ invite }) {
  const t = useTranslations();
  const note = NOTE_BY_STATE[invite.state];
  return (
    <>
      <p className="text-sm font-medium text-primary mb-2" data-testid="owner-invite-kicker">
        {t("claim.kicker")}
      </p>
      <PageTitle kind="page" data-testid="owner-invite-title">
        {t("owner_invite.title", { business: invite.producer_name })}
      </PageTitle>
      <p className="text-fg-muted mt-2 mb-6" data-testid="owner-invite-subtitle">
        {t(invite.state === "live" ? "owner_invite.subtitle_live" : "owner_invite.subtitle")}
      </p>

      {invite.preview && <Preview preview={invite.preview} />}
      {invite.preview && (
        <p className="text-sm text-fg-muted mb-6" data-testid="owner-invite-preview-note">
          {t(`${note.from}.${note.key}`)}
        </p>
      )}
    </>
  );
}

/**
 * The preview, so she approves something she has SEEN.
 *
 * A near-twin of `ClaimClient`'s `Preview`, not shared: there the business name
 * is the page's heading, here the `h1` already says it. The parts worth sharing,
 * the Cloudinary host guard and the ratio, come from `lib/cloudinary.js`.
 */
function Preview({ preview }) {
  const cityLabel = useCityLabel();
  // next/image throws on a host next.config does not allow, so an image from
  // anywhere else is left out rather than breaking the page.
  const src = isStoredPhoto(preview.image)
    ? optimizeCloudinary(preview.image, { aspectRatio: IMAGE_RATIOS.banner, width: 640 })
    : null;
  return (
    // FRAMED, and the frame is the point. The 390 capture showed the preview
    // as loose text directly under the `h1`, where the business name reads as
    // the heading repeating itself rather than as «this is what the page will
    // look like» — the subtitle says so in words, and nothing on screen
    // agreed. A card is the cheapest thing that makes the block legible as a
    // rendering of something else.
    <div
      className="mb-4 rounded-md border border-border bg-background p-4"
      data-testid="owner-invite-preview"
    >
      {src && (
        <div className="relative w-full aspect-video overflow-hidden rounded-md bg-background mb-4">
          <Image
            src={src}
            alt={preview.name}
            fill
            sizes="(max-width: 640px) 100vw, 560px"
            className="object-cover"
          />
        </div>
      )}
      <p className="font-headline-lg text-xl font-bold text-text" data-testid="owner-invite-preview-name">
        {preview.name}
      </p>
      {preview.city && <p className="text-fg-muted mt-1">{cityLabel(preview.city)}</p>}
      {preview.short_description && (
        <p className="text-text mt-3" lang={hebrewLang(preview.short_description)}>{preview.short_description}</p>
      )}
    </div>
  );
}

/**
 * MEH-4624: the room the steps still to come will take, held empty below the
 * card. The form opens in three steps (address → code → password and consent)
 * and each one arrives only after something the visitor waits for: the answer
 * to the send, or the render that follows the last digit. On a slow runner or
 * a bad connection that is well past the 500 ms the browser excuses after
 * input, so the footer jumped by the step's height (CLS 0.130 on CI, the
 * footer leaving the screen). The band is as tall as what is still to come, so
 * the card grows into it and the footer stays; each step removes the part it
 * fills. Measured 01/01/2027 with the real copy, the publishing consent
 * included (MEH-4821): the code step adds 114 px, password + consents + button
 * 307 px at 393 px wide and 266 px from 768 (+61 px with the grower line), the
 * password's checklist 52 px on a phone and 44 px on a wide card, an error line
 * 36 px. Each band is the sum of what is still to come, within 24 px at every
 * width from 360 up (at 320 px the footer still moves 63 px on the third step).
 * One class per case, written out in full so Tailwind sees each of them.
 * The empty band is held on purpose: a fixed height, not the min-height that
 * 72-no-empty-hold.spec.ts reads («the hold ends where the content ends»).
 * The trade is a visible gap under a short card against a footer that jumps
 * while the visitor types; the gap shrinks as each step arrives.
 */
const RESERVE_BELOW_CARD = Object.freeze({
  address: "h-[32rem] sm:h-[29.5rem]",
  addressFarmer: "h-[35.8rem] sm:h-[33.3rem]",
  code: "h-[24.9rem] sm:h-[22.4rem]",
  codeFarmer: "h-[28.75rem] sm:h-[26.25rem]",
  checklist: "h-[5.5rem] sm:h-20",
  answer: "h-9",
});

/**
 * @param {{ codeIsLive: boolean, codeComplete: boolean, hasPassword: boolean, farmerRequired: boolean, hasMessage: boolean }} stage
 * @returns {string | null} the band's class, or null when nothing is left to come
 */
function reserveBelowCard({ codeIsLive, codeComplete, hasPassword, farmerRequired, hasMessage }) {
  if (!codeIsLive) return farmerRequired ? RESERVE_BELOW_CARD.addressFarmer : RESERVE_BELOW_CARD.address;
  if (!codeComplete) return farmerRequired ? RESERVE_BELOW_CARD.codeFarmer : RESERVE_BELOW_CARD.code;
  if (hasMessage) return null;
  return hasPassword ? RESERVE_BELOW_CARD.answer : RESERVE_BELOW_CARD.checklist;
}

/** @param {{ children: import("react").ReactNode, testid?: string, reserve?: string | null }} props */
function Shell({ children, testid, reserve = null }) {
  return (
    <div className="max-w-xl mx-auto px-4 py-10" data-testid={testid}>
      <Card padding="xl">{children}</Card>
      {reserve && <div aria-hidden="true" className={reserve} data-testid="owner-invite-reserve" />}
    </div>
  );
}
