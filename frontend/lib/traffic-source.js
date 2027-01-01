// @ts-check
/**
 * MEH-4609: where a visit to a business page came from OUTSIDE the site.
 *
 * The site's own links carry `?from=<tag>` (cards, share, search). A visit
 * with no such tag used to be stored with referrer NULL, so a business could
 * not tell a Google visit from a chat-assistant one from a WhatsApp link.
 * This classifies the visit in the browser, from the page url's utm fields
 * and `document.referrer`, into ONE word of a fixed set. Only that word is
 * sent (contact-tracking.js trackProducerView); never a host, a url or a
 * utm value. Each word is in `_ALLOWED_REFERRERS` (backend analytics.py),
 * and tests/test_meh4211_referrer_tags_allowlisted.py checks it, because the
 * constants below are named `*_REFERRER`.
 *
 * Returns null for a visit from inside the site and for a direct visit (no
 * referrer, no utm): those stay NULL, as before.
 */

const GOOGLE_REFERRER = "google";
const AI_REFERRER = "ai";
const WHATSAPP_REFERRER = "whatsapp";
const INSTAGRAM_REFERRER = "instagram";
const FACEBOOK_REFERRER = "facebook";
const QR_REFERRER = "qr";
const EMAIL_REFERRER = "email";
const OTHER_SITE_REFERRER = "other-site";

// Chat assistants that open links in the browser. gemini.google.com is here,
// and the AI list is checked before Google search below.
const AI_HOSTS = [
  "chatgpt.com",
  "chat.openai.com",
  "claude.ai",
  "perplexity.ai",
  "gemini.google.com",
  "bard.google.com",
  "copilot.microsoft.com",
  "you.com",
  "meta.ai",
  "grok.com",
  "chat.mistral.ai",
  "chat.deepseek.com",
];
const EMAIL_HOSTS = ["mail.google.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "mail.yahoo.com"];

// Host lists, checked in order: the first list a host belongs to wins.
/** @type {Array<[string, string[]]>} */
const HOST_SOURCES = [
  [AI_REFERRER, AI_HOSTS],
  [EMAIL_REFERRER, EMAIL_HOSTS],
  // The host is a template literal: a quoted "whatsapp…" string reads as a
  // message-namespace use to RouteMessagesScope.test.jsx.
  [WHATSAPP_REFERRER, ["wa.me", `${WHATSAPP_REFERRER}.com`]],
  [INSTAGRAM_REFERRER, ["instagram.com"]],
  [FACEBOOK_REFERRER, ["facebook.com", "fb.com", "messenger.com"]],
];

// google.com, google.co.il, google.com.au, google.de: Google search (and
// Maps). Only a real country ending, so google.com.evil.example is not one.
const GOOGLE_HOST = /(^|\.)google\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/;

// Android apps send android-app://<package>/ as the referrer.
/** @type {Record<string, string>} */
const ANDROID_APPS = {
  "com.whatsapp": WHATSAPP_REFERRER,
  "com.whatsapp.w4b": WHATSAPP_REFERRER,
  "com.instagram.android": INSTAGRAM_REFERRER,
  "com.facebook.katana": FACEBOOK_REFERRER,
  "com.facebook.orca": FACEBOOK_REFERRER,
  "com.google.android.gm": EMAIL_REFERRER,
  "com.openai.chatgpt": AI_REFERRER,
  "com.anthropic.claude": AI_REFERRER,
  "ai.perplexity.app.android": AI_REFERRER,
};

// utm_source values, lower-cased. utm_medium is read only for print and email.
/** @type {Record<string, string>} */
const UTM_SOURCES = {
  qr: QR_REFERRER,
  email: EMAIL_REFERRER,
  newsletter: EMAIL_REFERRER,
  whatsapp: WHATSAPP_REFERRER,
  wa: WHATSAPP_REFERRER,
  instagram: INSTAGRAM_REFERRER,
  ig: INSTAGRAM_REFERRER,
  facebook: FACEBOOK_REFERRER,
  fb: FACEBOOK_REFERRER,
  google: GOOGLE_REFERRER,
  chatgpt: AI_REFERRER,
  "chatgpt.com": AI_REFERRER,
  openai: AI_REFERRER,
  perplexity: AI_REFERRER,
  claude: AI_REFERRER,
  gemini: AI_REFERRER,
  copilot: AI_REFERRER,
  grok: AI_REFERRER,
  mistral: AI_REFERRER,
  deepseek: AI_REFERRER,
};
/** @type {Record<string, string>} */
const UTM_MEDIUMS = { qr: QR_REFERRER, print: QR_REFERRER, email: EMAIL_REFERRER, newsletter: EMAIL_REFERRER };

/**
 * true when `host` is `domain` or a subdomain of it.
 * @param {string} host
 * @param {string} domain
 */
function onDomain(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * The source word for a utm_source / utm_medium pair, or null.
 * @param {string} source
 * @param {string} medium
 */
function sourceFromUtm(source, medium) {
  const med = UTM_MEDIUMS[(medium || "").trim().toLowerCase()];
  return med || UTM_SOURCES[(source || "").trim().toLowerCase()] || null;
}

/**
 * The source word for an http(s) host, never null.
 * @param {string} host
 */
function sourceFromHost(host) {
  const hit = HOST_SOURCES.find(([, domains]) => domains.some((domain) => onDomain(host, domain)));
  if (hit) return hit[0];
  return GOOGLE_HOST.test(host) ? GOOGLE_REFERRER : OTHER_SITE_REFERRER;
}

/**
 * The source word for an android-app:// package, never null.
 * @param {string} pkg
 */
function sourceFromAndroidApp(pkg) {
  if (ANDROID_APPS[pkg]) return ANDROID_APPS[pkg];
  return pkg.startsWith("com.google.android") ? GOOGLE_REFERRER : OTHER_SITE_REFERRER;
}

/**
 * The source word for a `document.referrer` value, or null when it is empty,
 * not a url, or from this site.
 * @param {string} referrer
 * @param {string} ownOrigin
 */
function sourceFromReferrer(referrer, ownOrigin) {
  if (!referrer) return null;
  let url;
  try {
    url = new URL(referrer);
  } catch {
    // a referrer that is not a URL: no source
    return null;
  }
  if (url.origin === ownOrigin) return null;
  if (url.protocol === "android-app:") return sourceFromAndroidApp(url.host);
  return sourceFromHost(url.hostname.toLowerCase());
}

/**
 * Where this page load came from outside the site, or null. Fail-soft: any
 * error is a null, never a thrown beacon.
 * @returns {string | null}
 */
export function externalSourceTag() {
  try {
    const params = new URLSearchParams(globalThis.location?.search ?? "");
    const fromUtm = sourceFromUtm(params.get("utm_source") ?? "", params.get("utm_medium") ?? "");
    return fromUtm || sourceFromReferrer(globalThis.document?.referrer ?? "", globalThis.location?.origin ?? "");
  } catch {
    // no readable location: no source
    return null;
  }
}
