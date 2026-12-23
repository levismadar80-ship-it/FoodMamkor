// @ts-check
/**
 * Module:   presence-read
 * Purpose:  The two reads the presence check's opening screen can ask for
 *           (MEH-4407): the owner's own website, and one screenshot of her
 *           menu or price list for a business without a website.
 * Touches:  POST /register/producer/import/scan (6/hour + 20/day per IP) and
 *           POST /register/producer/import/read (one paid AI call, 8/hour +
 *           12/day per IP and 40 a day in all, shared with the signup opener).
 * Does NOT: store anything, or fail loudly: any failure (network, limit,
 *           the robot check, nothing found) is null and the check asks the question itself.
 * Related:  backend/app/routers/signup_import.py · lib/presence-prefill.js.
 */

import api from "@/lib/api";
import { humanCheck } from "@/lib/human-check";
import {
  ReadForSignupRegisterProducerImportReadPostResponse as ReadOut,
  ScanForSignupRegisterProducerImportScanPostResponse as ScanOut,
} from "@/lib/generated/api.zod";
import { shrinkMenuImage } from "@/lib/menu-image";
import { suggestFromRows, suggestFromScan } from "@/lib/presence-prefill";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";

// The server's fetch alone may take 20 s, then a store's product list; the
// AI read of a photo is as slow. The client's default 15 s would cut both.
const READ_TIMEOUT_MS = 45_000;

/**
 * @param {string} url
 * @param {Element | null} host where the robot check may show a tick box
 * @returns {Promise<{ suggested: Record<string, string>, name: string } | null>}
 */
export async function readSite(url, host) {
  try {
    const res = await api.post("/register/producer/import/scan", { url, owner_confirmed: true }, {
      timeout: READ_TIMEOUT_MS,
      ...(await humanCheck("signup_import", host))[0],
    });
    const parsed = ScanOut.safeParse(res.data);
    if (!parsed.success || !parsed.data.ok) return null;
    return { suggested: suggestFromScan(parsed.data), name: parsed.data.name ?? "" };
  } catch {
    return null;
  }
}

/**
 * @param {File} file
 * @param {Element | null} host
 * @returns {Promise<Record<string, string> | null>}
 */
export async function readShot(file, host) {
  try {
    const blob = await shrinkMenuImage(file);
    if (blob.size > MAX_UPLOAD_BYTES) return null;
    const form = new FormData();
    form.append("files", blob, file.name);
    form.append("owner_confirmed", "true");
    const res = await api.post("/register/producer/import/read", form, {
      timeout: READ_TIMEOUT_MS,
      ...(await humanCheck("signup_import", host))[0],
    });
    const parsed = ReadOut.safeParse(res.data);
    if (!parsed.success || parsed.data.rows.length === 0) return null;
    return suggestFromRows(parsed.data.rows);
  } catch {
    return null;
  }
}
