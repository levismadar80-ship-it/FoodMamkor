// @ts-check
"use client";

/**
 * Module:   OAuthAuthorizeClient
 * Purpose:  The consent page of the MCP servers: Claude or ChatGPT sends a
 *           business owner here to connect to her page, or a customer to
 *           connect to her own orders (audience from the server's check);
 *           she signs in and approves or cancels, and goes back to the app.
 * Touches:  POST /oauth/authorize/check · /approve · /deny
 *           (backend/app/routers/oauth.py).
 * Does NOT: validate the request (the server does, on check AND again on
 *           approve), build any redirect itself (every redirect URL comes from
 *           the server, which checked the client's redirect_uri first), or
 *           sign in (the /login page does, and returns here).
 * Related:  backend/app/services/oauth_server.py · docs/MCP.md «The owner server»
 *           and «The customer server».
 * History:  owner MCP chunk A (03/12/2026, refs MEH-2109) · customer
 *           variant, MEH-2109 step 4 (08/12/2026) · admin variant (admin MCP,
 *           10/12/2026: the server also demands the admin role and a passkey).
 */

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle, LinkBreak, PlugsConnected } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { errorMessage, isRefusal } from "@/lib/errors";
import { loginHrefBackHere } from "@/lib/safe-redirect";
import { getPasskeyAssertion, passkeysSupported } from "@/lib/webauthn";
import { OAuthCheckSchema, OAuthDecisionSchema } from "@/lib/api-responses";
import LoadFailedPage from "@/components/LoadFailedPage";
import StatusPage from "@/components/StatusPage";
import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import Link from "@/components/ui/Link";
import BrandLoader from "@/components/BrandLoader";
import AuthUnreachableState from "@/components/AuthUnreachableState";
import { uiNames } from "@/components/ui/UiNames";

const OAUTH_KEYS = [
  "response_type",
  "client_id",
  "redirect_uri",
  "state",
  "code_challenge",
  "code_challenge_method",
  "scope",
  "resource",
];

// Words per permission. A scope with no words here is shown with the broadest
// wording of its audience: a consent never undersells what it grants.
const SCOPE_KEYS = new Map([
  ["business:read", "scope_read"],
  ["business:write", "scope_write"],
  ["orders:read", "customer_scope_read"],
  ["orders:write", "customer_scope_write"],
  ["signups:write", "customer_scope_signups"],
  ["admin:read", "admin_scope_read"],
  ["admin:write", "admin_scope_write"],
]);

// Per audience: the title, the sign-in line, and the broadest scope wording.
const AUDIENCE_KEYS = {
  owner: { title: "title", login: "login_body", broadest: "scope_write" },
  customer: { title: "customer_title", login: "customer_login_body", broadest: "customer_scope_write" },
  // MEH-2109 chunk 3a: the write tools exist (leads and drafts, preview first).
  admin: { title: "admin_title", login: "admin_login_body", broadest: "admin_scope_write" },
};

/** @param {any} check */
function audienceKeys(check) {
  return AUDIENCE_KEYS[check.audience] || AUDIENCE_KEYS.owner;
}

/** An owner connection (her business page); a check with no audience is one. */
function isOwner(check) {
  return (check.audience || "owner") === "owner";
}

/** @param {string} scope @param {any} check */
function scopeKey(scope, check) {
  return SCOPE_KEYS.get(scope) || audienceKeys(check).broadest;
}

/** The check's audience: "customer" (her orders) or the owner's page. */
function isCustomer(check) {
  return check.audience === "customer";
}

function readParams(search) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const key of OAUTH_KEYS) {
    const value = search.get(key);
    if (value !== null) out[key] = value;
  }
  return out;
}

// The server's verdict on the request: "loading" | "invalid" | "failed" (no
// verdict: the check itself did not go through) | the check body.
function useCheck(params) {
  const [check, setCheck] = useState(/** @type {any} */ ("loading"));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    api
      .post("/oauth/authorize/check", params)
      .then((res) => {
        const parsed = OAuthCheckSchema.safeParse(res.data);
        if (!live) return;
        if (parsed.success && parsed.data.redirect_to) window.location.assign(parsed.data.redirect_to);
        else setCheck(parsed.success && parsed.data.ok ? parsed.data : "invalid");
      })
      .catch((error) => live && setCheck(isRefusal(error) ? "invalid" : "failed"));
    return () => {
      live = false;
    };
  }, [params, attempt]);
  const retry = () => {
    setCheck("loading");
    setAttempt((n) => n + 1);
  };
  return { check, retry };
}

/**
 * An admin approves with a fresh passkey assertion: the server refuses the
 * session alone (admin MCP, 10/12/2026). Its own ceremony route, which also
 * answers oauth_not_admin / oauth_admin_needs_passkey before any prompt.
 */
async function adminPasskeyProof() {
  const { data } = await api.post("/oauth/authorize/passkey-options");
  return { ticket: data.ticket, credential: await getPasskeyAssertion(data.options) };
}

/** The passkey card, carrying this request so she can come back to it. */
function passkeySettingsHref() {
  const { pathname, search } = window.location;
  return `/admin/settings?return=${encodeURIComponent(pathname + search)}#passkeys`;
}

/** @param {Record<string, any>} params @param {boolean} admin */
function useDecision(params, admin) {
  const t = useTranslations("oauth_authorize");
  const tErr = useTranslations("error");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // MEH-4804: the way on when this device has no passkey of the account.
  const [needsPasskey, setNeedsPasskey] = useState(false);
  const decide = async (path) => {
    setBusy(true);
    setError("");
    setNeedsPasskey(false);
    const approving = path === "/oauth/authorize/approve";
    if (admin && approving && !passkeysSupported()) {
      setError(t("passkey_unsupported"));
      setBusy(false);
      return;
    }
    try {
      const body = admin && approving ? { ...params, passkey: await adminPasskeyProof() } : params;
      const res = await api.post(path, body);
      const parsed = OAuthDecisionSchema.safeParse(res.data);
      if (!parsed.success) throw new Error("bad answer");
      window.location.assign(parsed.data.redirect_to);
    } catch (err) {
      // The device's own refusal: no passkey here, or the prompt was closed.
      const refused = err?.name === "NotAllowedError";
      setError(refused ? t("passkey_elsewhere") : errorMessage(err, tErr) || t("error_generic"));
      setNeedsPasskey(refused || err?.response?.data?.detail?.code === "oauth_admin_needs_passkey");
      setBusy(false);
    }
  };
  return { busy, error, needsPasskey, decide };
}

/** @param {{ check: any, params: Record<string, string> }} props */
function Consent({ check, params }) {
  const t = useTranslations("oauth_authorize");
  const { user } = useAuth();
  // Off until she ticks it: customers' details are theirs, so sharing them is
  // a separate yes from connecting (refs MEH-2109).
  const [details, setDetails] = useState(false);
  const { busy, error, needsPasskey, decide } = useDecision(
    details ? { ...params, customer_details: true } : params,
    check.audience === "admin",
  );
  const customer = isCustomer(check);
  return (
    <StatusPage
      icon={PlugsConnected}
      title={t(audienceKeys(check).title, { app: check.client_name })}
      testid="oauth-consent"
      stickyActions
      primary={{
        label: t("approve"),
        onClick: () => decide("/oauth/authorize/approve"),
        busy,
        testid: "oauth-approve",
      }}
      secondary={{ label: t("cancel"), onClick: () => decide("/oauth/authorize/deny"), busy, testid: "oauth-deny" }}
    >
      <div className="mt-6 text-start">
        <p className="font-semibold text-text mb-2">{t("can_heading")}</p>
        <ul className="space-y-2" data-testid="oauth-scopes">
          {check.scopes.map((scope) => (
            <li key={scope} className="flex gap-2 text-fg-muted">
              <CheckCircle size={20} className="shrink-0 text-primary mt-0.5" aria-hidden="true" />
              {/* Same words, one sentence to a line: as one block it was not read. */}
              <span>
                {t(scopeKey(scope, check))
                  .split(/(?<=\.)\s+/)
                  .map((sentence, i) => (
                    <span key={sentence} className={i ? "mt-1.5 block" : "block"}>
                      {sentence}
                    </span>
                  ))}
              </span>
            </li>
          ))}
        </ul>
        {isOwner(check) && (
          <div className="mt-4">
            <Checkbox
              className="items-start text-text"
              checked={details}
              onChange={(e) => setDetails(e.target.checked)}
              aria-describedby="oauth-customer-details-hint"
              data-testid="oauth-customer-details"
            >
              {t("customer_details")}
            </Checkbox>
            <p id="oauth-customer-details-hint" className="mt-1 ps-7 text-sm text-fg-muted">
              {uiNames(t("customer_details_hint"))}
            </p>
          </div>
        )}
        {customer && <p className="mt-4 text-sm text-fg-muted">{t("customer_business_note")}</p>}
        <p className="mt-4 text-sm text-fg-muted">{t("ends_note")}</p>
        <p className="mt-1 text-sm text-fg-muted">{t("account_note", { email: user?.email || "" })}</p>
        <p className="mt-1 text-sm text-fg-muted">{t("return_note", { host: check.client_host })}</p>
        {error && (
          <InlineMessage tone="error" variant="box" className="mt-4 rounded-md px-4 py-3">
            {uiNames(error)}
          </InlineMessage>
        )}
        {needsPasskey && (
          <Link
            href={passkeySettingsHref()}
            className="mt-2 inline-flex min-h-touch items-center"
            data-testid="oauth-add-passkey"
          >
            {t("passkey_add_link")}
          </Link>
        )}
      </div>
    </StatusPage>
  );
}

function SignInFirst({ check }) {
  const t = useTranslations("oauth_authorize");
  // Only the owner's sign-in names the business account; the others use
  // the site's shared «כניסה לחשבון».
  const tSignIn = useTranslations("auth.register.consumer");
  const owner = isOwner(check);
  return (
    <StatusPage
      icon={PlugsConnected}
      title={t(audienceKeys(check).title, { app: check.client_name })}
      body={t(audienceKeys(check).login)}
      testid="oauth-login"
      primary={{
        label: owner ? t("login_cta") : tSignIn("login_link"),
        onClick: () => window.location.assign(loginHrefBackHere()),
      }}
    />
  );
}

function NotOwner() {
  const t = useTranslations("oauth_authorize");
  const { user, logout } = useAuth();
  const switchAccount = async () => {
    await logout();
    window.location.assign(loginHrefBackHere());
  };
  return (
    <StatusPage
      icon={LinkBreak}
      title={t("not_owner_title")}
      body={t("not_owner_body", { email: user?.email || "" })}
      testid="oauth-not-owner"
      primary={{ label: t("switch_account"), onClick: switchAccount }}
    />
  );
}

function AuthorizeBody() {
  const t = useTranslations("oauth_authorize");
  const search = useSearchParams();
  const [params] = useState(() => readParams(search));
  const { check, retry } = useCheck(params);
  const { user, loading, authUnreachable } = useAuth();
  if (check === "loading" || loading) return <BrandLoader label={t("loading")} className="min-h-[calc(100svh-200px)]" />;
  if (check === "failed") return <LoadFailedPage testid="oauth-load-failed" onRetry={retry} />;
  if (check === "invalid") {
    return <StatusPage icon={LinkBreak} title={t("invalid_title")} body={t("invalid_body")} primary={{ href: "/", label: t("home") }} testid="oauth-invalid" />;
  }
  // MEH-4467: a session the server could not confirm is not a guest.
  if (!user && authUnreachable) return <AuthUnreachableState />;
  if (!user) return <SignInFirst check={check} />;
  // Only an owner connection needs a business; the server checks every
  // audience again (an admin connection: the role and a passkey).
  if (!user.producer_id && isOwner(check)) return <NotOwner />;
  return <Consent check={check} params={params} />;
}

export default function OAuthAuthorizeClient() {
  return (
    <Suspense fallback={null}>
      <AuthorizeBody />
    </Suspense>
  );
}
