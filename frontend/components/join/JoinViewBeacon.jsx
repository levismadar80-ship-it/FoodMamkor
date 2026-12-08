"use client";
// @ts-check
/**
 * Module:   JoinViewBeacon
 * Purpose:  The top of the /join funnel (MEH-4406 item 4): one `join_viewed`
 *           per page load, with the same two coarse fields the business page
 *           sends (MEH-4094): the site's own `?from=` tag and where the visit
 *           came from (internal / external / none). Renders nothing.
 * Does NOT: send a URL, a referrer string or anything typed (consent and the
 *           PostHog key are checked inside trackEvent).
 * Related:  lib/contact-tracking.js (fromTag, entrySource);
 *           components/BusinessCtaLink.jsx (`join_cta_clicked`);
 *           register/producer (`producer_register_step_viewed`, `_submitted`).
 * History:  MEH-4406 item 4 (creation, 2026-12-08).
 */
import { useEffect } from "react";
import { trackEvent } from "@/lib/analytics";
import { entrySource, fromTag } from "@/lib/contact-tracking";

export default function JoinViewBeacon() {
  useEffect(() => {
    let from = null;
    try {
      from = new URLSearchParams(globalThis.location.search).get("from");
    } catch {
      from = null;
    }
    trackEvent("join_viewed", { from: fromTag(from), entry: entrySource() });
  }, []);
  return null;
}
