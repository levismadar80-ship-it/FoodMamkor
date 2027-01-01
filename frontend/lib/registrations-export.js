// @ts-check
/**
 * Module:   registrations-export
 * Purpose:  The owner's sign-up list for one event / workshop as a CSV she can
 *           open in Excel or Google Sheets (MEH-3576).
 * Touches:  nothing. Pure text; the caller passes the rows it already loaded.
 * Does NOT: fetch, or add a field the list on screen does not show.
 * Related:  components/RegistrationsList.jsx (the button),
 *           lib/admin-billing-export.js (csvCell: quoting + formula guard),
 *           lib/order-customers.js (downloadCsv)
 * History:  MEH-3576 (creation, 22/12/2026)
 */

import { csvCell } from "@/lib/admin-billing-export";
import { localMobile, nationalFor } from "@/lib/phone";
import { MARKET } from "@/lib/site-region";

const BOM = "\uFEFF"; // Excel then reads the Hebrew as UTF-8
const SUBSCRIBER_DIGITS = 7; // a landline's own number, after the area code

/**
 * The phone as people write it here, with a dash: a spreadsheet reads bare
 * «0501234567» as a number and drops the leading 0. A foreign number stays
 * as it was typed.
 * @param {string} raw
 */
export function phoneText(raw) {
  const mobile = localMobile(raw);
  if (mobile) return mobile;
  const national = nationalFor(raw, "any");
  if (!national) return raw;
  return `${MARKET.phone.trunkPrefix}${national.slice(0, -SUBSCRIBER_DIGITS)}-${national.slice(-SUBSCRIBER_DIGITS)}`;
}

/** @typedef {{ name: string, phone: string, email: string, status: string, party_size?: number, session_date?: string | null, session_time?: string | null, note?: string | null }} Registration */

/**
 * @param {Registration[]} rows  in the order of the list on screen
 * @param {{ headers: { date: string, time: string, name: string, phone: string, email: string, people: string, status: string, note: string }, statusText: (status: string) => string }} words
 */
export function registrationsCsv(rows, { headers, statusText }) {
  const dated = rows.some((r) => r.session_date);
  const noted = rows.some((r) => r.note); // MEH-4467: no empty column
  const lines = [
    [...(dated ? [headers.date, headers.time] : []), headers.name, headers.phone, headers.email, headers.people, headers.status, ...(noted ? [headers.note] : [])],
    ...rows.map((r) => [
      // YYYY-MM-DD: every spreadsheet reads it as the same day, and it sorts.
      ...(dated ? [r.session_date ?? "", r.session_time?.slice(0, 5) ?? ""] : []),
      r.name,
      phoneText(r.phone),
      r.email,
      r.party_size ?? 1,
      statusText(r.status),
      ...(noted ? [r.note ?? ""] : []),
    ]),
  ];
  return BOM + lines.map((cells) => cells.map(csvCell).join(",")).join("\r\n");
}
