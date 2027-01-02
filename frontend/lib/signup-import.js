// @ts-check
/**
 * Module:   signup-import
 * Purpose:  The signup opener's import (MEH-297 + MEH-3457) in the browser:
 *           maps what the website scan read onto the registration form, and
 *           keeps the product rows in this browser until the new owner
 *           reviews and publishes them on her dashboard's products card.
 * Touches:  localStorage key `mehamakor.signup_import` (product rows, the
 *           link they came from, when the owner ticked the ownership box, and
 *           a number standing for the account that signed up, never its email).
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
import { hash } from "@/lib/brand-seeds";
import SHARED from "@/lib/server-constants.json";
import FORM_SHARED from "@/lib/server-form-constants.json";
import { notifyClientStore, useStoredValue } from "@/lib/use-client-store";

export const PENDING_KEY = "mehamakor.signup_import";
// A signup waits for an email link; two weeks is the /v/ link's life too.
const KEEP_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_ROWS = SHARED.menu_rows_max;
// backend ProducerRegister.website max_length: a longer link (tracking
// parameters) would refuse the whole signup over a field no step shows.
const MAX_WEBSITE = FORM_SHARED.field_max.ProducerRegister.website;
const MAX_NAME = FORM_SHARED.field_max.ProducerRegister.producer_name;

/** @param {any} v  stored by an older or tampered page: only booleans and a count pass */
const readInfoFrom = (v) =>
  v && typeof v === "object"
    ? { merged: Number.isInteger(v.merged) ? v.merged : 0, failed: v.failed === true, capped: v.capped === true, ...(v.rowsCapped === true ? { rowsCapped: true } : {}) }
    : null;

/** @param {string} email */
const accountTag = (email) => hash(email.trim().toLowerCase());

/**
 * @param {{ rows: any[], sourceUrl?: string | null, consentedAt: string, source?: "wolt" | null,
 *   readInfo?: { merged: number, failed: boolean, capped: boolean, rowsCapped?: boolean } | null,
 *   sheetUrl?: string | null }} pending  `sheetUrl` stays in this browser: it opens her sheet (MEH-4821)
 * @param {number} [now]
 */
export function savePendingImport({ rows, sourceUrl = null, consentedAt, source = null, readInfo = null, sheetUrl = null }, now = Date.now()) {
  // A new import replaces the one before it, also when it has no products.
  if (!Array.isArray(rows) || rows.length === 0) { clearPendingImport(); return; }
  try {
    localStorage.setItem(
      PENDING_KEY,
      // MEH-4590: `source` ("wolt") and how the read went, so the dashboard
      // review shows the Wolt notes and a partial read.
      JSON.stringify({ rows: rows.slice(0, MAX_ROWS), sourceUrl, consentedAt, source, readInfo, sheetUrl, savedAt: now }),
    );
  } catch {
    // storage full or off: the rows are lost, the signup itself is not
  }
}

/**
 * The signup went through: the rows now belong to the account that sent it,
 * so another owner who signs in on this browser never sees them.
 * MEH-4467: only the signup that made the import takes its rows. They wait two
 * weeks, so a second person who signed up on this browser got the first one's.
 * @param {string | null | undefined} email
 * @param {{ consentedAt?: string } | null | undefined} consent  this signup's own import record
 */
export function claimPendingImport(email, consent) {
  const pending = readPendingImport();
  if (!pending || !email) return;
  if (!pending.consentedAt || pending.consentedAt !== consent?.consentedAt) return;
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ ...pending, account: accountTag(email) }));
  } catch { /* full quota: the imported rows are not tied to her account and she fills them in by hand */ }
  notifyClientStore();
}

/**
 * The rows waiting for review, or null (none, too old, or unreadable).
 * @param {number} [now]
 * @returns {{ rows: any[], sourceUrl: string | null, consentedAt: string, source: "wolt" | null, readInfo: { merged: number, failed: boolean, capped: boolean, rowsCapped?: boolean } | null, sheetUrl: string | null, savedAt: number, account: number | null } | null}
 */
export function readPendingImport(now = Date.now()) {
  let raw = null;
  try {
    // eslint-disable-next-line no-restricted-syntax -- rows the visitor imported on this browser at signup; shown only on her own dashboard
    raw = localStorage.getItem(PENDING_KEY);
  } catch {
    // cannot read: no imported rows to show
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
    return { rows: data.rows, sourceUrl: data.sourceUrl ?? null, consentedAt: String(data.consentedAt ?? ""), source: data.source === "wolt" ? "wolt" : null, readInfo: readInfoFrom(data.readInfo), sheetUrl: typeof data.sheetUrl === "string" ? data.sheetUrl : null, savedAt: data.savedAt, account: data.account ?? null };
  } catch {
    clearPendingImport();
    return null;
  }
}

/**
 * MEH-3457: the ownership record the signup request carries, when she
 * imported (Sapir 21/12: kept on the business, not only in this browser).
 * It travels in the form draft next to the details the import filled, so a
 * reload keeps both, and a signup that imported nothing sends no record.
 * @param {{ consentedAt?: string, sourceUrl?: string | null } | null} [consent]
 * @returns {{ import_consented_at?: string, import_source_url?: string }}
 */
export function importConsentFields(consent = null) {
  if (!consent?.consentedAt) return {};
  /** @type {{ import_consented_at: string, import_source_url?: string }} */
  const fields = { import_consented_at: consent.consentedAt };
  if (consent.sourceUrl) fields.import_source_url = consent.sourceUrl;
  return fields;
}

export function clearPendingImport() {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch { /* cannot remove: the rows expire after 14 days and show only to the account they name */ }
  notifyClientStore();
}

// eslint-disable-next-line no-restricted-syntax -- rows the visitor imported on this browser at signup; shown only on her own dashboard
const readPendingRaw = () => localStorage.getItem(PENDING_KEY);

/**
 * The rows imported at signup on this browser, for the dashboard's menu
 * review; null on the server, while hydrating, when there are none, and when
 * another account signed up with them.
 * @param {string | null | undefined} email  the signed-in owner's
 * @returns {{ rows: any[], source: "wolt" | null, readInfo: { merged: number, failed: boolean, capped: boolean, rowsCapped?: boolean } | null, sheetUrl: string | null } | null}  MEH-4590: with where they came from
 */
export function usePendingImport(email) {
  const raw = useStoredValue(readPendingRaw, null);
  return useMemo(() => {
    // eslint-disable-next-line clock/no-clock-in-render -- `raw` is null on the server, so this never runs there; useNow() would hand the review a new list every minute
    const pending = raw && email ? readPendingImport() : null;
    return pending && pending.account === accountTag(email ?? "")
      ? { rows: pending.rows, source: pending.source, readInfo: pending.readInfo, sheetUrl: pending.sheetUrl }
      : null;
  }, [raw, email]);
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
  const url = pick(scan.url, prev.website ?? "");
  // A site's title («name | what we sell | where») can be longer than a name may
  // be. Cutting it would invent a name, so the field waits for her.
  const name = pick(scan.name, prev.producer_name);
  return {
    ...prev,
    producer_name: Array.from(name ?? "").length > MAX_NAME ? prev.producer_name : name,
    phone: pick(scan.phone, prev.phone),
    city,
    // CitySearch re-checks a town it did not pick itself.
    city_known: city === prev.city ? prev.city_known : false, // guard-ok: did she change the typed text
    address: pick(scan.address, prev.address),
    website: url.length > MAX_WEBSITE ? url.split(/[?#]/)[0].slice(0, MAX_WEBSITE) : url,
    instagram: pick(scan.instagram, prev.instagram ?? ""),
    import_description: pick(scan.description, prev.import_description ?? ""),
  };
}

/** True when a scan read anything worth showing. @param {Record<string, any> | null} scan */
export function scanFoundSomething(scan) {
  if (!scan?.ok) return false;
  return Boolean(scan.name || scan.phone || scan.city || scan.description || (scan.products?.length ?? 0) > 0);
}
