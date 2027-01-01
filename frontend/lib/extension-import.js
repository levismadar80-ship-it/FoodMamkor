// @ts-check
/**
 * Module:   extension-import
 * Purpose:  Reads the «הוסף למהמקור» Chrome extension's #import=… fragment on
 *           /admin/producers/new (and, MEH-4141, a draft's edit page) and
 *           turns it into ProducerForm values.
 * Touches:  nothing on the server. The page clears the fragment after reading;
 *           askForPhotos talks to the extension through window.postMessage.
 * Does NOT: read any page (extensions/add-to-mehamakor/reader.js does); save
 *           anything (the admin still presses «צור עסק»; the create route and
 *           its duplicate check are unchanged).
 * Related:  extensions/add-to-mehamakor/reader.js (encodePayload — the same
 *           v1 contract); components/admin/ProducerForm.jsx (`prefill` prop).
 * History:  MEH-4049 (creation); MEH-4141 (an existing draft: toDraftFill,
 *           announceDraft).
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
  google_place_id: 100,
};
const LINK_FIELDS = ["website", "facebook", "whatsapp_group", "source_url"];

/** @param {unknown} v @param {number} cap */
const str = (v, cap) => (typeof v === "string" ? v.trim().slice(0, cap) : "");

/** @param {string} v */
const isHttp = (v) => {
  try {
    return ["http:", "https:"].includes(new URL(v).protocol);
  } catch {
    // not a URL, so not an http one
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
 *   external_category: string, source_url: string, google_place_id: string, category_slugs: string[],
 *   photos: string[], photos_key: string }} ImportedBusiness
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
    // a fragment that is not base64 JSON is not an import: the page opens empty
    return null;
  }
  if (!raw || typeof raw !== "object" || raw.v !== 1 || !SOURCES.includes(raw.source)) return null;
  /** @type {Record<string, string>} */
  const fields = {};
  for (const [key, cap] of Object.entries(CAPS)) fields[key] = str(raw[key], cap);
  for (const key of LINK_FIELDS) if (fields[key] && !isHttp(fields[key])) fields[key] = "";
  // A place_id the reader derived from the Maps URL; anything else is dropped.
  if (!/^ChIJ[\w-]{20,60}$/.test(fields.google_place_id)) fields.google_place_id = "";
  fields.phone = fields.phone.replace(/[^\d+]/g, "");
  const slugs = Array.isArray(raw.category_slugs) ? raw.category_slugs : [];
  const photos = Array.isArray(raw.photos) ? raw.photos : [];
  return /** @type {ImportedBusiness} */ ({
    ...fields,
    source: raw.source,
    photos_key: typeof raw.photos_key === "string" && /^[a-f0-9]{32}$/.test(raw.photos_key) ? raw.photos_key : "",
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
 *   externalCategory: string, hours: string, photos: string } }} ctx
 */
export function toFormPrefill(imp, { categories, notes }) {
  /** @type {Record<string, any>} */
  const out = {};
  // opening_hours is NOT copied into its field: Maps writes «ראשון: 07:00–14:00»
  // per line, which lib/hours.js does not read. The admin picks the hours by
  // day, from the note.
  for (const k of ["name", "phone", "city", "description", "website", "instagram", "facebook", "whatsapp_group", "google_place_id"]) {
    if (imp[k]) out[k] = imp[k];
  }
  const ids = categories.filter((c) => c.slug && imp.category_slugs.includes(c.slug)).map((c) => c.id);
  if (ids.length) out.category_ids = ids;
  const lines = [notes.header];
  if (imp.source_url) lines.push(`${notes.source}: ${imp.source_url}`);
  if (imp.address) lines.push(`${notes.address}: ${imp.address}`);
  if (imp.external_category) lines.push(`${notes.externalCategory}: ${imp.external_category}`);
  if (imp.opening_hours) lines.push(`${notes.hours}:`, imp.opening_hours);
  if (imp.photos.length) lines.push(`${notes.photos}:`, ...imp.photos);
  out.admin_notes = lines.join("\n");
  return out;
}

// ---------- an existing draft (MEH-4141) ----------

/** @param {unknown} v */
const isEmpty = (v) => v == null || (typeof v === "string" ? v.trim() === "" : Array.isArray(v) && v.length === 0);

/**
 * The record → values for a draft that already exists: only the fields that
 * are empty on the draft, categories only when it has none, and the import
 * lines added under its notes (the old notes stay). A stored value is never
 * replaced — the admin may have corrected it.
 * @param {ImportedBusiness} imp
 * @param {Record<string, any>} producer  ProducerAdminOut
 * @param {Parameters<typeof toFormPrefill>[1]} ctx
 * @returns {Record<string, any>}
 */
export function toDraftFill(imp, producer, ctx) {
  const all = toFormPrefill(imp, ctx);
  /** @type {Record<string, any>} */
  const out = {};
  for (const [k, v] of Object.entries(all)) {
    if (k === "admin_notes" || k === "category_ids") continue;
    if (isEmpty(producer[k])) out[k] = v;
  }
  if (all.category_ids && isEmpty(producer.categories)) out.category_ids = all.category_ids;
  const old = typeof producer.admin_notes === "string" ? producer.admin_notes.trimEnd() : "";
  out.admin_notes = old ? `${old}\n\n${all.admin_notes}` : all.admin_notes;
  return out;
}

/**
 * Tells the extension (admin-bridge.js) which draft this edit page shows, so
 * its button can offer «הוספה לטיוטה». A live business with no logo is
 * announced too, with live: true, so the button can offer its profile picture
 * as the logo and nothing else (MEH-3611). The bridge may load after the page,
 * so the message is sent again when it says it is ready. Returns a cancel.
 * @param {Window} win
 * @param {{ id: string, name?: string | null, instagram?: string | null, live?: boolean }} draft
 */
export function announceDraft(win, draft) {
  const send = () =>
    win.postMessage(
      {
        type: "mehamakor-ext:draft-open",
        id: String(draft.id),
        name: draft.name || "",
        instagram: draft.instagram || "",
        ...(draft.live ? { live: true } : {}),
      },
      win.location.origin,
    );
  /** @param {MessageEvent} e */
  const onMessage = (e) => {
    if (e.source === win && e.origin === win.location.origin && e.data?.type === "mehamakor-ext:ready") send();
  };
  win.addEventListener("message", onMessage);
  send();
  return () => win.removeEventListener("message", onMessage);
}

// ---------- photos (MEH-4049, second step) ----------

const MAX_PHOTO_CHARS = 4_000_000; // a 1600px JPEG is ~300–600 KB as base64
const ASK_EVERY_MS = 500;
const ASK_FOR_MS = 15_000;

/**
 * Keeps only what the extension's background.js produces: JPEG data URLs,
 * at most MAX_PHOTOS, each under the size cap.
 * @param {unknown} list
 * @returns {string[]}
 */
export function cleanPhotos(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((p) => typeof p === "string" && p.startsWith("data:image/jpeg;base64,") && p.length < MAX_PHOTO_CHARS)
    .slice(0, MAX_PHOTOS);
}

/**
 * Asks the extension (extensions/add-to-mehamakor/admin-bridge.js) for the
 * photos stashed under `key`. The bridge may load after the page, so the ask
 * repeats until it answers or ASK_FOR_MS passes. Returns a cancel function.
 * @param {Window} win
 * @param {string} key
 * @param {(photos: string[], logo: string) => void} onPhotos  called once,
 *   maybe with [] and "". `logo` is the profile picture (MEH-3611).
 */
export function askForPhotos(win, key, onPhotos) {
  let done = false;
  const ask = () => win.postMessage({ type: "mehamakor-ext:want-photos", key }, win.location.origin);
  /** @param {MessageEvent} e */
  const onMessage = (e) => {
    if (done || e.source !== win || e.origin !== win.location.origin) return;
    if (e.data?.type === "mehamakor-ext:ready") return ask();
    if (e.data?.type !== "mehamakor-ext:photos" || e.data.key !== key) return;
    stop();
    onPhotos(cleanPhotos(e.data.photos), cleanPhotos([e.data.logo])[0] || "");
  };
  const timer = win.setInterval(ask, ASK_EVERY_MS);
  const giveUp = win.setTimeout(() => {
    stop();
    onPhotos([], "");
  }, ASK_FOR_MS);
  function stop() {
    done = true;
    win.clearInterval(timer);
    win.clearTimeout(giveUp);
    win.removeEventListener("message", onMessage);
  }
  win.addEventListener("message", onMessage);
  ask();
  return stop;
}

/**
 * A JPEG data URL → a File the gallery uploader can send.
 * @param {string} dataUrl
 * @param {string} name
 */
export function photoFile(dataUrl, name) {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  return new File([Uint8Array.from(bin, (c) => c.charCodeAt(0))], name, { type: "image/jpeg" });
}
