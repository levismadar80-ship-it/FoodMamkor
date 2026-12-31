// @ts-check
"use client";

/**
 * Module:   StaffInviteClient
 * Purpose:  What someone a business invited to its order team opens from the
 *           email (MEH-3526): sign in with the invited address, tap once,
 *           land on the business's orders tab.
 * Touches:  POST /staff-invites/preview and /staff-invites/accept
 *           (lib/staff.js). sessionStorage via lib/claim-token.js.
 * Does NOT: check the address or the link — the server does, and its Hebrew
 *           reason is shown as is. Does not create accounts (/login and
 *           /register do, and send her back here).
 * Related:  app/[locale]/claim/ClaimClient.jsx (same token swap and the same
 *           token-less redirect) · components/dashboard/staff/StaffCard.jsx.
 * History:  MEH-3526 (creation); MEH-4137 (the page names the business and the
 *           masked invited address, read before the first paint of the text).
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { LinkBreak, UsersThree } from "@phosphor-icons/react";
import { getPathname, useRouter } from "@/i18n/navigation";
import { useAuth } from "@/lib/auth-context";
import { formErrorMessage } from "@/lib/errors";
import EmailAddress from "@/components/ui/EmailAddress";
import { isolate } from "@/lib/bidi";
import { acceptStaffInvite, previewStaffInvite } from "@/lib/staff";
import { clearStaffInviteToken, readStaffInviteToken, stashStaffInviteToken } from "@/lib/claim-token";
import StatusPage from "@/components/StatusPage";
import BrandLoader from "@/components/BrandLoader";
import InlineMessage from "@/components/ui/InlineMessage";
import AuthUnreachableState from "@/components/AuthUnreachableState";

const ORDERS = "/producer/dashboard/orders";

const noSubscription = () => () => {};
const NOT_FOUND = 404;
const FORBIDDEN = 403;
// Design sweep 21/12: a token cut short (a link broken across lines in a mail
// app) fails the server's length check with 422 and showed the join screen.
// A token the server cannot even read is as dead as one it does not know.
const UNREADABLE = 422;
// Keeps the address left-to-right inside the Hebrew sentence.

/**
 * MEH-4137: whose team and which (masked) address, before the text renders, so
 * the body does not change under her. "gone" = the server says the link is
 * dead; "unknown" = the read failed some other way, and today's text stands.
 * @param {string | null | undefined} token
 */
function useInvitePreview(token) {
  const [state, setState] = useState(
    /** @type {{ token: string | null, status: "ok" | "gone" | "unknown", data?: { business_name: string, invited_email: string } } | null} */ (null),
  );
  useEffect(() => {
    if (!token) return;
    let live = true;
    previewStaffInvite(token).then(
      // An empty field would print «» in the sentence: keep the old text instead.
      (data) => live && setState({ token, status: data.business_name && data.invited_email ? "ok" : "unknown", data }),
      (err) => live && setState({ token, status: [NOT_FOUND, UNREADABLE].includes(err?.response?.status) ? "gone" : "unknown" }),
    );
    return () => {
      live = false;
    };
  }, [token]);
  return state && state.token === token ? state : null;
}

/**
 * The token: moved out of the address on first load, then read from the tab.
 * `undefined` on the server (nothing to read yet). If storage refused it, the
 * one in the path is used — signing in on the way then loses it, so that case
 * only works for someone already signed in.
 */
function useInviteToken(tokenFromPath) {
  const router = useRouter();
  const routerRef = useRef(router);
  const token = useSyncExternalStore(
    noSubscription,
    () => readStaffInviteToken() ?? tokenFromPath ?? null,
    () => undefined,
  );
  useEffect(() => {
    if (tokenFromPath && stashStaffInviteToken(tokenFromPath)) routerRef.current.replace("/staff-invite");
  }, [tokenFromPath]);
  return token;
}

/** @param {{ tokenFromPath?: string | null }} props */
export default function StaffInviteClient({ tokenFromPath = null }) {
  const t = useTranslations("staff_invite");
  const tError = useTranslations("error");
  const tA11y = useTranslations("a11y");
  const tNav = useTranslations("nav");
  const locale = useLocale();
  const router = useRouter();
  const { user, loading, authUnreachable, refreshUser, logout } = useAuth();
  const token = useInviteToken(tokenFromPath);
  const preview = useInvitePreview(token);
  const [busy, setBusy] = useState(false);
  const [linkDied, setLinkDied] = useState(false);
  const [otherAccount, setOtherAccount] = useState("");
  const [error, setError] = useState(/** @type {string | null} */ (null));

  if (token === undefined || loading || (token && !preview)) {
    return <BrandLoader label={tA11y("loading")} testId="staff-invite-loading" />;
  }
  if (!token || linkDied || preview?.status === "gone") {
    return (
      <StatusPage
        testid="staff-invite-invalid"
        icon={LinkBreak}
        title={t("invalid_title")}
        body={t("invalid_body")}
        primary={{ href: "/", label: t("home") }}
      />
    );
  }

  // MEH-4467: who invites is the heading; which address to use is a line of
  // its own. Without the preview (a failed read) the general words stay.
  const invite = preview?.status === "ok" && preview.data ? preview.data : null;
  const title = invite ? t("title_named", { business: isolate(invite.business_name) }) : t("title");
  const intro = invite ? t("intro_named") : t("intro");
  const email = invite && <EmailAddress email={invite.invited_email} className="inline-block" />;

  // Back to the token-less address after signing in (ClaimClient.jsx:145-149).
  const backHere = encodeURIComponent(getPathname({ href: "/staff-invite", locale }));
  // MEH-4467: a session the server could not confirm is not a guest.
  if (!user && authUnreachable) return <AuthUnreachableState />;
  if (!user) {
    return (
      <StatusPage
        testid="staff-invite-guest"
        icon={UsersThree}
        title={title}
        body={intro}
        primary={{ label: tNav("login"), href: `/login?redirect=${backHere}`, testid: "staff-invite-login" }}
        secondary={{ label: t("register"), href: `/register?redirect=${backHere}`, testid: "staff-invite-register" }}
      >
        <p className="mt-3 text-text break-words">{email ? t.rich("guest_to", { email: () => email }) : t("guest")}</p>
      </StatusPage>
    );
  }

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await acceptStaffInvite(token);
      clearStaffInviteToken();
      await refreshUser({ roleChanged: true });
      router.replace(ORDERS);
    } catch (err) {
      const status = /** @type {any} */ (err)?.response?.status;
      // The link died while the page was open (used, withdrawn, expired).
      if (status === NOT_FOUND) return setLinkDied(true);
      const message = formErrorMessage(err, tError, t("error"));
      setBusy(false);
      if (status === FORBIDDEN) return setOtherAccount(message);
      setError(message);
    }
  };

  // The invite belongs to one address: say which account is open now and offer
  // the way to the other one, as /claim does. The token stays in this tab.
  const switchAccount = async () => {
    await logout();
    router.replace(`/login?redirect=${backHere}`);
  };

  const join = { label: t("accept"), onClick: busy ? undefined : accept, testid: "staff-invite-accept" };
  const change = { label: t("switch_account"), onClick: busy ? undefined : switchAccount, testid: "staff-invite-switch" };

  return <SignedInInvite accountEmail={user.email} otherAccount={otherAccount} title={title} intro={intro} email={email} join={join} change={change} error={error} />;
}

/**
 * Signed in: join, or sign in with the address the invite was sent to.
 * @param {{ accountEmail?: string, otherAccount: string, title: string, intro: string, email: any, join: any, change: any, error: string | null }} props
 */
function SignedInInvite({ accountEmail, otherAccount, title, intro, email, join, change, error }) {
  const t = useTranslations("staff_invite");
  // Joining from the wrong account fails every time, so the way out takes the
  // place of the button that failed, and the reason takes the place of the intro.
  return (
    <StatusPage
      testid={otherAccount ? "staff-invite-other-account" : "staff-invite-signed-in"}
      icon={UsersThree}
      title={title}
      body={otherAccount || intro}
      bodyRole={otherAccount ? "alert" : undefined}
      primary={otherAccount ? change : join}
      secondary={otherAccount ? { href: "/", label: t("home"), quiet: true } : { ...change, quiet: true }}
    >
      {email && (
        <p className="mt-3 text-text break-words">{t.rich("sent_to", { email: () => email })}</p>
      )}
      {accountEmail && (
        <p className="mt-4 text-sm text-fg-muted break-words" data-testid="staff-invite-account">
          {t.rich("signed_in_as", {
            email: accountEmail,
            addr: (chunks) => <bdi dir="ltr" className="font-medium text-text">{chunks}</bdi>,
          })}
        </p>
      )}
      {error && (
        <div className="mt-4" data-testid="staff-invite-error">
          <InlineMessage tone="error">{error}</InlineMessage>
        </div>
      )}
    </StatusPage>
  );
}
