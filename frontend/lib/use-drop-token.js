// @ts-check
"use client";

/**
 * Module:   use-drop-token
 * Purpose:  Takes `?token=` out of the address bar once the page has read it,
 *           so it does not stay in history, a shared screenshot or a copied
 *           address. The path, the language and the rest of the query stay.
 * Does NOT: read or send the token (each landing page does).
 * Related:  hooks/useEmailLinkAction.js, components/EmailLinkConfirm.jsx,
 *           components/EmailLinkUnsubscribe.jsx (the callers).
 * History:  MEH-3079 (the rule), MEH-4467 (one copy of three).
 */

import { useEffect } from "react";

export function useDropToken() {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("token")) return;
    url.searchParams.delete("token");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);
}
