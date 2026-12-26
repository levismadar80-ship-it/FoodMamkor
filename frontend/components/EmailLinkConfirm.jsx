// @ts-check
"use client";

/**
 * Module:   EmailLinkConfirm
 * Purpose:  The one landing for a «confirm» link in an email: the newsletter
 *           double opt-in and a business's order destination. The POST is sent
 *           from a button CLICK, never on mount: mail scanners and link
 *           prefetchers open the URL, and an open must not confirm anything.
 * Touches:  POST <endpoint> { token }.
 * Does NOT: unsubscribe (components/EmailLinkUnsubscribe.jsx posts on mount),
 *           or know what it confirms: each page passes its own copy.
 * Related:  app/[locale]/newsletter/confirm/ConfirmClient.jsx ·
 *           app/[locale]/order-destinations/verify/VerifyClient.jsx
 * History:  MEH-3300 (newsletter, the first copy) · MEH-4432 (one component,
 *           the rule of two)
 *
 * States: idle (button) · sending · success · invalid (no token, or the
 * backend's 400/422 — the link itself is bad) · retry (429, 5xx, network).
 * The token is dropped from the address bar once read.
 */
import { useEffect, useState } from "react";
import { LinkBreak } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import StatusPage from "@/components/StatusPage";
import api from "@/lib/api";

// The backend's verdict that the TOKEN is bad (400 = refused, used or
// expired, 422 = malformed): retrying cannot help.
const INVALID_LINK_STATUSES = new Set([400, 422]);

/**
 * @param {{
 *   token: string,
 *   endpoint: string,
 *   copy: { title: string, body?: import("react").ReactNode, button: string, successTitle: string,
 *     successBody: string, errorTitle: string, errorBody: string, home: string },
 *   testid: string,
 *   parse?: (data: unknown) => unknown,
 * }} props
 */
export default function EmailLinkConfirm({ token, endpoint, copy, testid, parse }) {
  const tErr = useTranslations("error");
  const [status, setStatus] = useState(token ? "idle" : "invalid");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("token")) return;
    url.searchParams.delete("token");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);

  const confirm = () => {
    setStatus("sending");
    api
      .post(endpoint, { token })
      // Rule 19: a caller with a response schema parses before success.
      .then((r) => {
        if (parse) parse(r.data);
        setStatus("success");
      })
      .catch((/** @type {any} */ error) => {
        setStatus(INVALID_LINK_STATUSES.has(error?.response?.status) ? "invalid" : "retry");
      });
  };

  const home = { href: "/", label: copy.home };
  if (status === "success") {
    return (
      <StatusPage
        icon="seed"
        title={copy.successTitle}
        body={copy.successBody}
        primary={home}
        testid={`${testid}-success`}
      />
    );
  }
  if (status === "invalid") {
    return (
      <StatusPage
        icon={LinkBreak}
        title={copy.errorTitle}
        body={copy.errorBody}
        primary={home}
        secondary={{ href: "/contact", label: tErr("contact") }}
        testid={`${testid}-invalid`}
      />
    );
  }
  if (status === "retry") {
    return (
      <StatusPage
        icon={LinkBreak}
        title={tErr("generic")}
        primary={{ label: tErr("retry"), onClick: confirm, testid: `${testid}-retry` }}
        secondary={home}
        testid={`${testid}-retry-page`}
      />
    );
  }
  return (
    <StatusPage
      icon="seed"
      title={copy.title}
      body={copy.body}
      primary={{
        label: copy.button,
        // A double tap while the request is in flight sends nothing more.
        onClick: status === "sending" ? () => {} : confirm,
        testid: `${testid}-button`,
      }}
      testid={testid}
    />
  );
}
