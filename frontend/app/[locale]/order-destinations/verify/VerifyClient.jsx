// @ts-check
"use client";

// MEH-4432: the email address a business added confirms it wants the
// business's new orders (ADR-045 §2), by a button click, never on open.

import { useEffect, useState } from "react";
import { LinkBreak } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import StatusPage from "@/components/StatusPage";
import api from "@/lib/api";

// The backend's verdict that the TOKEN is bad (400 = refused, used or
// expired, 422 = malformed): retrying cannot help.
const INVALID_LINK_STATUSES = new Set([400, 422]);

/**
 * Module:   VerifyClient (order-destinations/verify)
 * Purpose:  The person on an email address a business added confirms that
 *           the business's new orders may reach it (MEH-4432, ADR-045 §2).
 * Touches:  POST /order-destinations/verify { token }.
 * Does NOT: confirm on mount. Mail scanners and link prefetchers open the
 *           URL, and an open must not start sending orders to an inbox; the
 *           POST is sent from a button CLICK only.
 * Related:  app/[locale]/newsletter/confirm/ConfirmClient.jsx (same states)
 * History:  MEH-4432 (creation)
 *
 * States: idle (button) · sending · success · invalid · retry.
 *
 * @param {{ token: string }} props
 */
export default function VerifyClient({ token }) {
  const t = useTranslations("order_destination_verify");
  const tu = useTranslations("newsletter_unsubscribe");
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
      .post("/order-destinations/verify", { token })
      // The body is not read: the status code is the whole answer.
      .then(() => setStatus("success"))
      .catch((/** @type {any} */ error) => {
        setStatus(INVALID_LINK_STATUSES.has(error?.response?.status) ? "invalid" : "retry");
      });
  };

  const home = { href: "/", label: tu("cta_home") };
  if (status === "success") {
    return (
      <StatusPage
        icon="seed"
        title={t("success_title")}
        body={t("success_body")}
        primary={home}
        testid="order-destination-verify-success"
      />
    );
  }
  if (status === "invalid") {
    return (
      <StatusPage
        icon={LinkBreak}
        title={tu("error_title")}
        body={tu("error_body")}
        primary={home}
        testid="order-destination-verify-invalid"
      />
    );
  }
  if (status === "retry") {
    return (
      <StatusPage
        icon={LinkBreak}
        title={tErr("generic")}
        primary={{ label: tErr("retry"), onClick: confirm, testid: "order-destination-verify-retry" }}
        secondary={home}
      />
    );
  }
  return (
    <StatusPage
      icon="seed"
      title={t("title")}
      body={t("body")}
      primary={{
        label: t("button"),
        // A double tap while the request is in flight sends nothing more.
        onClick: status === "sending" ? () => {} : confirm,
        testid: "order-destination-verify-button",
      }}
      testid="order-destination-verify"
    />
  );
}
