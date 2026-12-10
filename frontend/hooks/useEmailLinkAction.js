// @ts-check
"use client";

/**
 * Module:   useEmailLinkAction
 * Purpose:  The shared half of a page an owner reaches from a link in an
 *           email (MEH-4568): drop the token from the address bar once read,
 *           and post it only when she presses the button — never on mount,
 *           because some mail scanners render pages with JavaScript.
 *           States: ask · sending · done · dead (no token, 404/422) ·
 *           refused (409: the server could not do it, retrying will not
 *           help) · retry. `result` is the answer's body once done.
 * Does NOT: render anything; each page keeps its own words and buttons.
 * Related:  app/[locale]/freshness/confirm/ConfirmClient.jsx,
 *           app/[locale]/holiday-hours/confirm/HolidayHoursConfirmClient.jsx.
 */

import { useEffect, useState } from "react";

/** @typedef {"ask" | "sending" | "done" | "dead" | "refused" | "retry"} Status */

// The backend's verdict that the link is dead (404) or malformed (422):
// retrying cannot help. Anything else (429, 5xx, network) may pass on retry.
const DEAD_LINK_STATUSES = new Set([404, 422]);
const REFUSED = 409;

/**
 * @param {() => Promise<unknown>} request  the page's own `api.post(...)` call,
 *   written at the call site so the route's caller stays visible
 *   (scripts/check_api_contract.py reads literal api.<verb>("/path") calls)
 * @param {boolean} hasToken  false = a dead link from the start
 * @returns {{ status: Status, send: () => void, result: any }}
 */
export default function useEmailLinkAction(request, hasToken) {
  const [status, setStatus] = useState(/** @type {Status} */ (hasToken ? "ask" : "dead"));
  const [result, setResult] = useState(/** @type {any} */ (null));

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
      .then((/** @type {any} */ res) => {
        setResult(res?.data ?? null);
        setStatus("done");
      })
      .catch((/** @type {any} */ error) => {
        const code = error?.response?.status;
        setStatus(DEAD_LINK_STATUSES.has(code) ? "dead" : code === REFUSED ? "refused" : "retry");
      });
  };

  return { status, send, result };
}
