// @ts-check
/**
 * Module:   presence-read
 * Purpose:  The read the presence check's opening screen can ask for
 *           (MEH-4407): the owner's own website.
 * Touches:  POST /register/producer/import/scan (6/hour + 20/day per IP).
 * Does NOT: store anything, or fail loudly: any failure (network, limit,
 *           the robot check, nothing found) is null and the check asks the question itself.
 * Related:  backend/app/routers/signup_import.py · lib/presence-prefill.js.
 */

import api from "@/lib/api";
import { humanCheck } from "@/lib/human-check";
import {
  ScanForSignupRegisterProducerImportScanPostResponse as ScanOut,
} from "@/lib/generated/api.zod";
import { suggestFromScan } from "@/lib/presence-prefill";

// The server's fetch alone may take 20 s, then a store's product
// list. The client's default 15 s would cut it.
export const SITE_SCAN_TIMEOUT_MS = 45_000;

/**
 * @param {string} url
 * @param {Element | null} host where the robot check may show a tick box
 * @returns {Promise<{ suggested: Record<string, string>, name: string } | null>}
 */
export async function readSite(url, host) {
  try {
    const res = await api.post("/register/producer/import/scan", { url, owner_confirmed: true }, {
      timeout: SITE_SCAN_TIMEOUT_MS,
      ...(await humanCheck("signup_import", host))[0],
    });
    const parsed = ScanOut.safeParse(res.data);
    if (!parsed.success || !parsed.data.ok) return null;
    return { suggested: suggestFromScan(parsed.data), name: parsed.data.name ?? "" };
  } catch {
    // the scan is a help, not a step: no suggestions, she fills the form herself; lib/api.js reported a 5xx
    return null;
  }
}
