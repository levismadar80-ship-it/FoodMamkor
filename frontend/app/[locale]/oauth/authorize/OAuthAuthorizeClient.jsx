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
 *           variant, MEH-2109 step 4 (08/12/2026).
 */

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle, LinkBreak, PlugsConnected } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { errorMessage } from "@/lib/errors";
import { loginHrefBackHere } from "@/lib/safe-redirect";
import { OAuthCheckSchema, OAuthDecisionSchema } from "@/lib/api-responses";
import StatusPage from "@/components/StatusPage";
import InlineMessage from "@/components/ui/InlineMessage";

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
]);

/** @param {string} scope @param {boolean} customer */
function scopeKey(scope, customer) {
  return SCOPE_KEYS.get(scope) || (customer ? "customer_scope_write" : "scope_write");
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

// The server's verdict on the request: "loading" | "invalid" | the check body.
function useCheck(params) {
  const [check, setCheck] = useState(/** @type {any} */ ("loading"));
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
      .catch(() => live && setCheck("invalid"));
    return () => {
      live = false;
    };
  }, [params]);
  return check;
}

function useDecision(params) {
  const t = useTranslations("oauth_authorize");
  const tErr = useTranslations("error");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const decide = async (path) => {
    setBusy(true);
    setError("");
    try {
      const res = await api.post(path, params);
      const parsed = OAuthDecisionSchema.safeParse(res.data);
      if (!parsed.success) throw new Error("bad answer");
      window.location.assign(parsed.data.redirect_to);
    } catch (err) {
      setError(errorMessage(err, tErr) || t("error_generic"));
      setBusy(false);
    }
  };
  return { busy, error, decide };
}

/** @param {{ check: any, params: Record<string, string> }} props */
function Consent({ check, params }) {
  const t = useTranslations("oauth_authorize");
  const { user } = useAuth();
  const { busy, error, decide } = useDecision(params);
  const customer = isCustomer(check);
  return (
    <StatusPage
      icon={PlugsConnected}
      title={t(customer ? "customer_title" : "title", { app: check.client_name })}
      testid="oauth-consent"
      primary={{
        label: t("approve"),
        onClick: () => !busy && decide("/oauth/authorize/approve"),
        testid: "oauth-approve",
      }}
      secondary={{ label: t("cancel"), onClick: () => !busy && decide("/oauth/authorize/deny"), testid: "oauth-deny" }}
    >
      <div className="mt-6 text-start">
        <p className="font-semibold text-text mb-2">{t("can_heading")}</p>
        <ul className="space-y-2" data-testid="oauth-scopes">
          {check.scopes.map((scope) => (
            <li key={scope} className="flex gap-2 text-fg-muted">
              <CheckCircle size={20} className="shrink-0 text-primary mt-0.5" aria-hidden="true" />
              <span>{t(scopeKey(scope, customer))}</span>
            </li>
          ))}
        </ul>
        {customer && <p className="mt-4 text-sm text-fg-muted">{t("customer_business_note")}</p>}
        <p className="mt-4 text-sm text-fg-muted">{t("ends_note")}</p>
        <p className="mt-1 text-sm text-fg-muted">{t("account_note", { email: user?.email || "" })}</p>
        <p className="mt-1 text-sm text-fg-muted">{t("return_note", { host: check.client_host })}</p>
        {error && (
          <InlineMessage tone="error" variant="box" className="mt-4">
            {error}
          </InlineMessage>
        )}
      </div>
    </StatusPage>
  );
}

function SignInFirst({ check }) {
  const t = useTranslations("oauth_authorize");
  // The customer's sign-in label is the site's shared «כניסה לחשבון».
  const tSignIn = useTranslations("auth.register.consumer");
  const customer = isCustomer(check);
  return (
    <StatusPage
      icon={PlugsConnected}
      title={t(customer ? "customer_title" : "title", { app: check.client_name })}
      body={t(customer ? "customer_login_body" : "login_body")}
      testid="oauth-login"
      primary={{
        label: customer ? tSignIn("login_link") : t("login_cta"),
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
  const check = useCheck(params);
  const { user, loading } = useAuth();
  if (check === "loading" || loading) return <StatusPage body={t("loading")} bodyRole="status" />;
  if (check === "invalid") {
    return <StatusPage icon={LinkBreak} title={t("invalid_title")} body={t("invalid_body")} testid="oauth-invalid" />;
  }
  if (!user) return <SignInFirst check={check} />;
  // A customer connection needs no business; the server checks it again.
  if (!user.producer_id && !isCustomer(check)) return <NotOwner />;
  return <Consent check={check} params={params} />;
}

export default function OAuthAuthorizeClient() {
  return (
    <Suspense fallback={null}>
      <AuthorizeBody />
    </Suspense>
  );
}
