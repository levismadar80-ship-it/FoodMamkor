// @ts-check
/**
 * Module:   signup-import
 * Purpose:  The signup opener's import (MEH-297 + MEH-3457) in the browser:
 *           maps what the website scan read onto the registration form, and
 *           keeps the product rows in this browser until the new owner
 *           reviews and publishes them on her dashboard's products card.
 * Touches:  localStorage key `mehamakor.signup_import` (product rows, the
 *           link they came from, whether they were read from Wolt
 *           screenshots (MEH-4590), when the owner ticked the ownership box).
 * Does NOT: call the server (steps/ImportOpener.jsx does), publish anything
 *           (components/MenuImport.jsx publishes after her review), or keep
 *           contact details: name, phone and address go into the form and
 *           follow the form's own storage rules.
 * Related:  backend/app/routers/signup_import.py ·
 *           app/[locale]/register/producer/steps/ImportOpener.jsx ·
 *           components/ProductsSection.jsx (hands the rows to MenuImport).
 * History:  MEH-297 + MEH-3457 (creation, 21/12/2026).
 */

import { useMemo } from "react";
import { notifyClientStore, useStoredValue } from "@/lib/use-client-store";

export const PENDING_KEY = "mehamakor.signup_import";
// A signup waits for an email link; two weeks is the /v/ link's life too.
const KEEP_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_ROWS = 100;

/**
 * @param {{ rows: any[], sourceUrl?: string | null, consentedAt: string, source?: "wolt" | null }} pending
 * @param {number} [now]
 */
export function savePendingImport({ rows, sourceUrl = null, consentedAt, source = null }, now = Date.now()) {
  if (!Array.isArray(rows) || rows.length === 0) return;
  try {
    localStorage.setItem(
      PENDING_KEY,
      JSON.stringify({ rows: rows.slice(0, MAX_ROWS), sourceUrl, consentedAt, source, savedAt: now }),
    );
  } catch {
    // storage full or off: the rows are lost, the signup itself is not
  }
}

/**
 * The rows waiting for review, or null (none, too old, or unreadable).
 * @param {number} [now]
 * @returns {{ rows: any[], sourceUrl: string | null, consentedAt: string, source: "wolt" | null } | null}
 */
export function readPendingImport(now = Date.now()) {
  let raw = null;
  try {
    // eslint-disable-next-line no-restricted-syntax -- rows the visitor imported on this browser at signup; shown only on her own dashboard
    raw = localStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    const fresh = typeof data?.savedAt === "number" && now - data.savedAt < KEEP_MS;
    if (!fresh || !Array.isArray(data.rows) || data.rows.length === 0) {
      clearPendingImport();
      return null;
    }
    return {
      rows: data.rows,
      sourceUrl: data.sourceUrl ?? null,
      consentedAt: String(data.consentedAt ?? ""),
      source: data.source === "wolt" ? "wolt" : null,
    };
  } catch {
    clearPendingImport();
    return null;
  }
}

export function clearPendingImport() {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {}
  notifyClientStore();
}

// eslint-disable-next-line no-restricted-syntax -- rows the visitor imported on this browser at signup; shown only on her own dashboard
const readPendingRaw = () => localStorage.getItem(PENDING_KEY);

/**
 * The rows imported at signup on this browser, for the dashboard's menu
 * review, and whether they were read from Wolt screenshots (MEH-4590); null
 * on the server, while hydrating, and when there are none.
 * @returns {{ rows: any[], source: "wolt" | null } | null}
 */
export function usePendingImport() {
  const raw = useStoredValue(readPendingRaw, null);
  return useMemo(() => {
    const pending = raw ? readPendingImport() : null;
    return pending ? { rows: pending.rows, source: pending.source } : null;
  }, [raw]);
}

/**
 * The form fields a scan fills. A field the site did not state keeps what
 * the form already had; nothing she typed is replaced by an empty value.
 * @param {Record<string, any>} prev  the registration form
 * @param {Record<string, any>} scan  SignupScanOut
 */
export function formFromScan(prev, scan) {
  const pick = (/** @type {any} */ value, /** @type {any} */ current) =>
    typeof value === "string" && value.trim() ? value.trim() : current;
  const city = pick(scan.city, prev.city);
  return {
    ...prev,
    producer_name: pick(scan.name, prev.producer_name),
    phone: pick(scan.phone, prev.phone),
    city,
    // CitySearch re-checks a town it did not pick itself.
    city_known: city === prev.city ? prev.city_known : false,
    address: pick(scan.address, prev.address),
    website: pick(scan.url, prev.website ?? ""),
    instagram: pick(scan.instagram, prev.instagram ?? ""),
    import_description: pick(scan.description, prev.import_description ?? ""),
  };
}

/** True when a scan read anything worth showing. @param {Record<string, any> | null} scan */
export function scanFoundSomething(scan) {
  if (!scan?.ok) return false;
  return Boolean(scan.name || scan.phone || scan.city || scan.description || (scan.products?.length ?? 0) > 0);
}
