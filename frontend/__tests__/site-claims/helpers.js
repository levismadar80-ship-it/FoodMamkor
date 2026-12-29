/**
 * Module:   site-claims helpers
 * Purpose:  The few helpers the ledger files share: repo paths, the feature
 *           registry lookup, a sample business and a sample order slot.
 * Touches:  nothing; read by ledger.js and ledger-guides.js.
 * Does NOT: hold claims.
 * Related:  frontend/__tests__/site-claims/ledger.js
 * History:  MEH-4407 (split out of ledger.js when it passed 1,500 lines).
 */
import { BUSINESS_FEATURES } from "@/lib/business-features";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const FRONTEND = path.resolve(__dirname, "..", "..");
export const REPO = path.resolve(FRONTEND, "..");
/** Every id is an entry of the business-features registry (each held by its codeRef guard). */
export const hasFeature = (...ids) => ids.every((id) => BUSINESS_FEATURES.some((f) => f.id === id));
/** The site's own source files whose text matches, for a claim that something is nowhere on it. */
export const sourceFilesWith = (re) => ["app", "components"].flatMap((dir) =>
  readdirSync(path.join(FRONTEND, dir), { recursive: true })
    .filter((f) => /\.(jsx?|tsx?)$/.test(f) && re.test(readFileSync(path.join(FRONTEND, dir, f), "utf8")))
    .map((f) => `${dir}/${f}`));

export const SAMPLE = {
  phone: "0521234567",
  contact_email: "a@example.com",
  instagram: "somefarm",
  facebook: "https://facebook.com/somefarm",
  website: "https://somefarm.example",
};
export const slot = (fulfilment) => ({ fulfilment, start: "2026-12-20T09:00:00+02:00", alcohol_ok: true });
