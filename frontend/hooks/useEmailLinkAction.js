// @ts-check
"use client";

/**
 * Module:   useEmailLinkAction
 * Purpose:  The shared half of a page an owner reaches from a link in an
 *           email (MEH-4568): drop the token from the address bar once read,
 *           and post it only when she presses the button — never on mount,
 *           because some mail scanners render pages with JavaScript.
 *           States: ask · sending · done · dead (no token, 404/422) · retry.
 * Does NOT: render anything; each page keeps its own words and buttons.
 * Related:  app/[locale]/freshness/confirm/ConfirmClient.jsx,
 *           app/[locale]/holiday-hours/confirm/HolidayHoursConfirmClient.jsx.
 */

import { useEffect, useState } from "react";

// The backend's verdict that the link is dead (404) or malformed (422):
// retrying cannot help. Anything else (429, 5xx, network) may pass on retry.
const DEAD_LINK_STATUSES = new Set([404, 422]);

/**
 * @param {() => Promise<unknown>} request  the page's own `api.post(...)` call,
 *   written at the call site so the route's caller stays visible
 *   (scripts/check_api_contract.py reads literal api.<verb>("/path") calls)
 * @param {boolean} hasToken  false = a dead link from the start
 * @returns {{ status: "ask" | "sending" | "done" | "dead" | "retry", send: () => void }}
 */
export default function useEmailLinkAction(request, hasToken) {
  const [status, setStatus] = useState(
    /** @type {"ask" | "sending" | "done" | "dead" | "retry"} */ (hasToken ? "ask" : "dead"),
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("token")) return;
    url.searchParams.delete("token");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);

  const send = () => {
    setStatus("sending");
    request()
      .then(() => setStatus("done"))
      .catch((/** @type {any} */ error) => {
        setStatus(DEAD_LINK_STATUSES.has(error?.response?.status) ? "dead" : "retry");
      });
  };

  return { status, send };
}
