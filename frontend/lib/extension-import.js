// @ts-check
/**
 * Module:   extension-import
 * Purpose:  Reads the «הוסף למהמקור» Chrome extension's #import=… fragment on
 *           /admin/producers/new and turns it into ProducerForm values.
 * Touches:  nothing — pure. The page clears the fragment after reading.
 * Does NOT: read any page (extensions/add-to-mehamakor/reader.js does); save
 *           anything (the admin still presses «צור עסק»; the create route and
 *           its duplicate check are unchanged).
 * Related:  extensions/add-to-mehamakor/reader.js (encodePayload — the same
 *           v1 contract); components/admin/ProducerForm.jsx (`prefill` prop).
 * History:  MEH-4049 (creation).
 *
 * The fragment is untrusted input: anyone can send an admin a link with one.
 * So every key is allow-listed, every value is a capped string, links must be
 * http(s), and nothing here is saved until the admin reviews it and presses
 * create — the same trust level as text she pastes into the form herself.
 */

const PREFIX = "#import=";
const SOURCES = ["instagram", "google_maps"];
const MAX_FRAGMENT = 60_000;
const MAX_PHOTOS = 9;
const CAPS = {
  name: 200,
  phone: 20,
  city: 80,
  address: 300,
  description: 5000,
  website: 500,
  instagram: 100,
  facebook: 500,
  whatsapp_group: 500,
  opening_hours: 1000,
  external_category: 100,
  source_url: 500,
};
const LINK_FIELDS = ["website", "facebook", "whatsapp_group", "source_url"];

/** @param {unknown} v @param {number} cap */
const str = (v, cap) => (typeof v === "string" ? v.trim().slice(0, cap) : "");

/** @param {string} v */
const isHttp = (v) => {
  try {
    return ["http:", "https:"].includes(new URL(v).protocol);
  } catch {
    return false;
  }
};

/** @param {string} b64url */
function decodeBase64Url(b64url) {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * @typedef {{ source: string, name: string, phone: string, city: string,
 *   address: string, description: string, website: string, instagram: string,
 *   facebook: string, whatsapp_group: string, opening_hours: string,
 *   external_category: string, source_url: string, category_slugs: string[],
 *   photos: string[] }} ImportedBusiness
 */

/**
 * The fragment → a cleaned record, or null when there is none or it is not ours.
 * @param {string} hash  location.hash
 * @returns {ImportedBusiness | null}
 */
export function readImportHash(hash) {
  if (!hash || !hash.startsWith(PREFIX) || hash.length > MAX_FRAGMENT) return null;
  let raw;
  try {
    raw = JSON.parse(decodeBase64Url(hash.slice(PREFIX.length)));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || raw.v !== 1 || !SOURCES.includes(raw.source)) return null;
  /** @type {Record<string, string>} */
  const fields = {};
  for (const [key, cap] of Object.entries(CAPS)) fields[key] = str(raw[key], cap);
  for (const key of LINK_FIELDS) if (fields[key] && !isHttp(fields[key])) fields[key] = "";
  fields.phone = fields.phone.replace(/[^\d+]/g, "");
  const slugs = Array.isArray(raw.category_slugs) ? raw.category_slugs : [];
  const photos = Array.isArray(raw.photos) ? raw.photos : [];
  return /** @type {ImportedBusiness} */ ({
    ...fields,
    source: raw.source,
    category_slugs: slugs.filter((s) => typeof s === "string" && /^[a-z-]{1,40}$/.test(s)),
    photos: photos
      .filter((p) => typeof p === "string" && /^https:\/\/www\.instagram\.com\/(p|reel)\/[\w-]+\/$/.test(p))
      .slice(0, MAX_PHOTOS),
  });
}

/**
 * The record → ProducerForm values. Only keys with a value are returned, so
 * the form's own defaults stay for the rest.
 * @param {ImportedBusiness} imp
 * @param {{ categories: Array<{ id: number, slug?: string | null }>,
 *   notes: { header: string, source: string, address: string,
 *   externalCategory: string, photos: string } }} ctx
 */
export function toFormPrefill(imp, { categories, notes }) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const k of ["name", "phone", "city", "description", "website", "instagram", "facebook", "whatsapp_group", "opening_hours"]) {
    if (imp[k]) out[k] = imp[k];
  }
  const ids = categories.filter((c) => c.slug && imp.category_slugs.includes(c.slug)).map((c) => c.id);
  if (ids.length) out.category_ids = ids;
  const lines = [notes.header];
  if (imp.source_url) lines.push(`${notes.source}: ${imp.source_url}`);
  if (imp.address) lines.push(`${notes.address}: ${imp.address}`);
  if (imp.external_category) lines.push(`${notes.externalCategory}: ${imp.external_category}`);
  if (imp.photos.length) lines.push(`${notes.photos}:`, ...imp.photos);
  out.admin_notes = lines.join("\n");
  return out;
}
