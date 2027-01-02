// @ts-check
/**
 * Module:   claim-token
 * Purpose:  Keep bearer tokens that arrive in a URL out of every URL after the
 *           first one — the owner-claim token (MEH-2321) and, since MEH-2974,
 *           the owner-INVITE token. The link the admin sends is /claim/<token>; the claim
 *           page moves the token into this tab's sessionStorage and swaps the
 *           address to /claim, so login/register redirects, analytics and
 *           error reports never carry it. The scrubbers cover what was already
 *           recorded before that swap (the first page view, a navigation
 *           breadcrumb).
 * Touches:  window.sessionStorage only.
 * Does NOT: validate the token — the server does (POST /producer-claim/preview).
 * Related:  app/[locale]/claim/ClaimClient.jsx ·
 *           app/[locale]/claim/OwnerLinkClient.jsx ·
 *           app/[locale]/owner-invite/OwnerInviteClient.jsx ·
 *           sentry.*.config.js · components/SpeedInsightsRedacted.jsx ·
 *           backend producer_claim.py · backend producer_owner_invite.py.
 * History:  MEH-2324 (creation). MEH-2974 (the owner-invite token).
 *           MEH-3526 (the order-staff invite token). MEH-3896 (the short
 *           /v/<code> and /c/<code> links). MEH-4467 (?q=, the search words).
 *
 * The link is a bearer credential: whoever holds it and is signed in can take
 * the draft. That is why it must not sit in a URL a third party records.
 */

const STORAGE_KEY = "mehamakor.claimToken";
// MEH-2974: a separate key, not a shared one. The two flows can legitimately
// be open in the same tab (an admin testing an invite while holding a claim
// link), and one overwriting the other would send the wrong credential to the
// wrong endpoint — which the server would answer with a 404 the owner cannot
// act on.
const OWNER_INVITE_STORAGE_KEY = "mehamakor.ownerInviteToken";

// The token after /claim/, with or without a locale prefix. It is matched by
// its shape, a compact JWT: three base64url segments, the first one the
// encoded '{"' header, so always "eyJ". Matching anything after /claim/ would
// also rewrite the route's own files in stack frames (claim/page-<hash>.js,
// claim/ClaimClient.jsx), and the frames would lose their link to the source.
const JWT = String.raw`eyJ[\w-]*\.[\w-]+\.[\w-]+`;
const CLAIM_PATH = new RegExp(String.raw`/claim/${JWT}`, "g");
const REDACTED = "/claim/[token]";
// The same path percent-encoded, as in a ?redirect= built with
// encodeURIComponent (auth-context's session-expired link). A JWT has no
// character that encoding changes, so the token itself is the same.
const CLAIM_PATH_ENCODED = new RegExp(String.raw`(%2F(?:[a-z]{2}%2F)?claim)%2F${JWT}`, "gi");

// MEH-2768: the sign-up cancel link (/registration/<token>, and the API's
// /registrations/<token>[/cancel]) is a bearer credential too — whoever holds
// it can cancel that sign-up. secrets.token_urlsafe(32) is 43 url-safe
// characters; 40+ keeps route files ([token]/CancelRegistrationClient.jsx,
// page-<hash>.js) out of the match.
const REG_TOKEN = String.raw`[\w-]{40,}`;
const REG_PATH = new RegExp(String.raw`(/registrations?)/${REG_TOKEN}`, "g");
const REG_PATH_ENCODED = new RegExp(String.raw`(%2F(?:[a-z]{2}%2F)?registrations?)%2F${REG_TOKEN}`, "gi");

// MEH-2974: /owner-invite/<token>. Same `secrets.token_urlsafe(32)` shape as
// the registration token above (43 url-safe characters), so REG_TOKEN's 40+
// floor is reused rather than re-derived — and, as there, the floor is what
// keeps the route's own files (owner-invite/[token]/page-<hash>.js) out of the
// match, so stack frames keep pointing at their source.
//
// The token grants full control of a LIVE business page, which is a strictly
// bigger prize than either of the two above. That is the reason this entry
// exists and not merely symmetry.
const OWNER_INVITE_PATH = new RegExp(String.raw`(/owner-invite)/${REG_TOKEN}`, "g");
const OWNER_INVITE_PATH_ENCODED = new RegExp(
  String.raw`(%2F(?:[a-z]{2}%2F)?owner-invite)%2F${REG_TOKEN}`,
  "gi",
);

// MEH-3526: /staff-invite/<token>. Same `secrets.token_urlsafe(32)` shape
// (producer_staff.py `_mint`), so REG_TOKEN's 40+ floor keeps the route's own
// files out of the match. Whoever holds it and signs in with the invited
// address handles that business's orders, with its customers' phones.
const STAFF_INVITE_PATH = new RegExp(String.raw`(/staff-invite)/${REG_TOKEN}`, "g");
const STAFF_INVITE_PATH_ENCODED = new RegExp(
  String.raw`(%2F(?:[a-z]{2}%2F)?staff-invite)%2F${REG_TOKEN}`,
  "gi",
);

// MEH-3377: /draft-preview/<jwt> and the API read behind it,
// /producer-preview/<jwt>. Read-only, but it opens a page that is not public
// yet, and the token stays in the address for as long as the page is open (a
// business owner reloads it, forwards it, comes back to it), so every event
// from that page would carry it.
const DRAFT_PREVIEW_PATH = new RegExp(String.raw`(/(?:draft|producer)-preview)/${JWT}`, "g");
const DRAFT_PREVIEW_PATH_ENCODED = new RegExp(
  String.raw`(%2F(?:[a-z]{2}%2F)?(?:draft|producer)-preview)%2F${JWT}`,
  "gi",
);

// MEH-3896: the short forms — /v/<code> (preview), /c/<code> (claim) and the
// API read /producer-preview/<code>. The code is exactly 12 base62 characters
// (backend services/share_links.py); the look-ahead stops a longer word from
// matching, and route files ([code]/page-<hash>.js) have a bracket or a dash,
// so stack frames keep pointing at their source.
const SHORT_CODE = String.raw`[A-Za-z0-9]{12}(?![\w-])`;
const SHORT_LINK_PATH = new RegExp(String.raw`(/(?:v|c|producer-preview))/${SHORT_CODE}`, "g");
const SHORT_LINK_PATH_ENCODED = new RegExp(
  String.raw`(%2F(?:[a-z]{2}%2F)?(?:v|c|producer-preview))%2F${SHORT_CODE}`,
  "gi",
);

// MEH-4783: /favorites/shared/<token> and the API read /shared-favorites/<token>.
// token_urlsafe(16) is exactly 22 characters; the look-ahead keeps a longer
// file name in a stack frame out of the match.
const FAV_TOKEN = String.raw`[\w-]{22}(?![\w-])`;
const FAV_SHARE_PATH = new RegExp(String.raw`(/favorites/shared|/shared-favorites)/${FAV_TOKEN}`, "g");
const FAV_SHARE_PATH_ENCODED = new RegExp(String.raw`(favorites%2Fshared|shared-favorites)%2F${FAV_TOKEN}`, "gi");

// MEH-3216 stage 5a: the buyer's order link, /order/<id>#t=<token>. The token
// is a bearer credential for that one order (read it, cancel it), and it stays
// in location.href while the page is open, so every event from the page would
// carry it. token_urlsafe: [A-Za-z0-9_-], 20..100 characters.
const ORDER_LINK_TOKEN = /([#&]t=)[\w-]{20,100}/g;
const ORDER_LINK_TOKEN_ENCODED = /(%23t%3D)[\w-]{20,100}/gi;

export function stashClaimToken(token) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, token);
    // eslint-disable-next-line no-restricted-syntax -- hand-off state between two steps of one flow (login, claim, pending action); read when the step runs, never painted at load
    return window.sessionStorage.getItem(STORAGE_KEY) === token;
  } catch {
    // a write that did not stick (full quota): the caller keeps the token in the URL instead
    return false;
  }
}

export function readClaimToken() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- hand-off state between two steps of one flow (login, claim, pending action); read when the step runs, never painted at load
    return window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    // cannot read: no claim waiting, the claim page reads the link again
    return null;
  }
}

export function clearClaimToken() {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage unavailable: nothing was stored.
  }
}

// MEH-2974 — the same three operations for the owner-invite token. Separate
// functions rather than a key parameter: every call site names exactly one
// flow, and a parameter is how the wrong key eventually gets passed.

export function stashOwnerInviteToken(token) {
  try {
    window.sessionStorage.setItem(OWNER_INVITE_STORAGE_KEY, token);
    // eslint-disable-next-line no-restricted-syntax -- hand-off state between two steps of one flow (login, claim, pending action); read when the step runs, never painted at load
    return window.sessionStorage.getItem(OWNER_INVITE_STORAGE_KEY) === token;
  } catch {
    // a write that did not stick (full quota): the caller keeps the invite in the URL instead
    return false;
  }
}

export function readOwnerInviteToken() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- hand-off state between two steps of one flow (login, claim, pending action); read when the step runs, never painted at load
    return window.sessionStorage.getItem(OWNER_INVITE_STORAGE_KEY);
  } catch {
    // cannot read: no invite waiting, the invite page reads the link again
    return null;
  }
}

export function clearOwnerInviteToken() {
  try {
    window.sessionStorage.removeItem(OWNER_INVITE_STORAGE_KEY);
  } catch {
    // Storage unavailable: nothing was stored.
  }
  // The sent-code note belongs to the link; it goes when the link does.
  clearOwnerInviteCodeSent();
}

// MEH-3526 — the same three operations for the order-staff invite token, on
// a key of its own for the reason OWNER_INVITE_STORAGE_KEY gives.
const STAFF_INVITE_STORAGE_KEY = "mehamakor.staffInviteToken";

export function stashStaffInviteToken(token) {
  try {
    window.sessionStorage.setItem(STAFF_INVITE_STORAGE_KEY, token);
    // eslint-disable-next-line no-restricted-syntax -- hand-off state between two steps of one flow (login, claim, pending action); read when the step runs, never painted at load
    return window.sessionStorage.getItem(STAFF_INVITE_STORAGE_KEY) === token;
  } catch {
    // a write that did not stick (full quota): the caller keeps the invite in the URL instead
    return false;
  }
}

export function readStaffInviteToken() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- hand-off state between two steps of one flow (login, claim, pending action); read when the step runs, never painted at load
    return window.sessionStorage.getItem(STAFF_INVITE_STORAGE_KEY);
  } catch {
    // cannot read: no invite waiting, the invite page reads the link again
    return null;
  }
}

export function clearStaffInviteToken() {
  try {
    window.sessionStorage.removeItem(STAFF_INVITE_STORAGE_KEY);
  } catch {
    // Storage unavailable: nothing was stored.
  }
}

// MEH-3025 — the address a verification code was sent to, so a reload of the
// invite page (she switches to her mail app and the phone evicts the tab) does
// not strand the code already in her inbox. It holds no secret: the address is
// hers, and `link` is only the tail of the token, enough to tell one invite
// from another. The server still decides whether the code is right.
// DO NOT store the code itself here — it is the proof, and it stays in her inbox.
// `form` says which form asked, and only that form reads the note (MEH-4821):
// the new-account form is told «sent» also for an address that already has an
// account, where nothing was sent, so the signed-in form must not believe it.
const OWNER_INVITE_CODE_SENT_KEY = "mehamakor.ownerInviteCodeSent";
const LINK_TAIL = 8;
// The server's code lives 10 minutes (producer_owner_invite.py). The note is
// dropped a little earlier, so a reload never offers a code field for a code
// the server has already retired — she is asked to send a fresh one instead.
const CODE_NOTE_MAX_AGE_MS = 9 * 60 * 1000;

export function stashOwnerInviteCodeSent(token, email, form = "new-account") {
  try {
    window.sessionStorage.setItem(
      OWNER_INVITE_CODE_SENT_KEY,
      JSON.stringify({ link: String(token).slice(-LINK_TAIL), email, form, sentAt: Date.now() }),
    );
  } catch {
    // Storage unavailable: a reload will ask her to send a code again.
  }
}

/** The claim link (/c/, /claim) uses the note too, without the invite's key. */
export function clearOwnerInviteCodeSent() {
  try {
    window.sessionStorage.removeItem(OWNER_INVITE_CODE_SENT_KEY);
  } catch {
    // Storage unavailable: nothing was stored.
  }
}

export function readOwnerInviteCodeSent(token, form = "new-account") {
  try {
    // eslint-disable-next-line no-restricted-syntax -- hand-off state between two steps of one flow (login, claim, pending action); read when the step runs, never painted at load
    const stored = JSON.parse(window.sessionStorage.getItem(OWNER_INVITE_CODE_SENT_KEY));
    if (!stored || typeof stored.email !== "string" || !stored.email) return null;
    if (stored.form !== form) return null;
    const age = Date.now() - stored.sentAt;
    // `!(age >= 0 && …)` so a missing or garbled timestamp reads as expired.
    if (!(age >= 0 && age < CODE_NOTE_MAX_AGE_MS)) return null;
    return stored.link === String(token).slice(-LINK_TAIL) ? stored.email : null;
  } catch {
    // a missing or garbled note reads as expired, as the age check above does
    return null;
  }
}

// MEH-3975: the short code rides on the verification link as ?claim=<code>
// (and, encoded, inside a ?redirect=). /verify-email strips it on mount, but
// the first page view and a trace can still carry it.
const CLAIM_QUERY = new RegExp(String.raw`([?&]claim=)${SHORT_CODE}`, "g");
const CLAIM_QUERY_ENCODED = new RegExp(String.raw`((?:%3F|%26)claim%3D)${SHORT_CODE}`, "gi");

// MEH-4167: the password-reset link carries its token as ?token=<value>
// (/reset-password, ResetPasswordClient reads it and leaves it in the address),
// and a Back to that page sends a back_first_frame event with $current_url.
// Any `token` query value is a credential here: redact it whole.
// `endpoint` is a device's push address: whoever holds it can write to the device
// (MEH-4861).
const TOKEN_QUERY = /([?&](?:token|rt|prefill|endpoint)=)[^&#\s"']+/g;
const TOKEN_QUERY_ENCODED = /((?:%3F|%26)(?:token|rt|prefill|endpoint)%3D)(?:(?!%26|%23)[^&#\s"'])+/gi;

// MEH-4467: GET /register/producer/prefill/<token>, the request that link makes;
// it answers with the name and phone we hold for the business.
const PREFILL_PATH = /(\/prefill\/)[^&#/?\s"']+/g;

// MEH-4467 (26/12): the words someone searched for (/producers?q=, and the API
// reads it makes). /privacy says they are deleted after 90 days, which only our
// own database can keep; PostHog holds an event for a year. `q` is every
// free-text search on the site, `st` the same words on the card links of its
// results, `name` the same words on /recommend after a search with no result,
// `search` the admin lists' box, where a name or an email is typed (MEH-4861).
// The start of the string counts too: Sentry keeps the query apart from the
// address, with no `?`.
const SEARCH_QUERY = /((?:^|[?&])(?:q|st|name|search)=)[^&#\s"']+/g;
const SEARCH_QUERY_ENCODED = /((?:%3F|%26)(?:q|st|name|search)%3D)(?:(?!%26|%23)[^&#\s"'])+/gi;
// Sentry names a clicked button by its label, and «להסיר את החיפוש X» holds one.
const CLICKED_LABEL = /\[aria-label="[^"]*"\]/g;
// Next's own request header: the whole page tree, its query and path tokens as
// JSON. Nothing in it helps with an error, so it goes whole.
const ROUTER_TREE_HEADER = /^next-router-state-tree$/i;

export function redactClaimPath(value) {
  if (typeof value !== "string") return value;
  return value
    .replace(CLAIM_PATH, REDACTED)
    .replace(CLAIM_PATH_ENCODED, "$1%2F[token]")
    .replace(REG_PATH, "$1/[token]")
    .replace(REG_PATH_ENCODED, "$1%2F[token]")
    .replace(OWNER_INVITE_PATH, "$1/[token]")
    .replace(OWNER_INVITE_PATH_ENCODED, "$1%2F[token]")
    .replace(STAFF_INVITE_PATH, "$1/[token]")
    .replace(STAFF_INVITE_PATH_ENCODED, "$1%2F[token]")
    .replace(DRAFT_PREVIEW_PATH, "$1/[token]")
    .replace(DRAFT_PREVIEW_PATH_ENCODED, "$1%2F[token]")
    .replace(SHORT_LINK_PATH, "$1/[token]")
    .replace(SHORT_LINK_PATH_ENCODED, "$1%2F[token]")
    .replace(FAV_SHARE_PATH, "$1/[token]")
    .replace(FAV_SHARE_PATH_ENCODED, "$1%2F[token]")
    .replace(ORDER_LINK_TOKEN, "$1[token]")
    .replace(ORDER_LINK_TOKEN_ENCODED, "$1[token]")
    .replace(CLAIM_QUERY, "$1[token]")
    .replace(CLAIM_QUERY_ENCODED, "$1[token]")
    .replace(TOKEN_QUERY, "$1[token]")
    .replace(TOKEN_QUERY_ENCODED, "$1[token]")
    .replace(PREFILL_PATH, "$1[token]")
    .replace(SEARCH_QUERY, "$1[search]")
    .replace(SEARCH_QUERY_ENCODED, "$1[search]")
    .replace(CLICKED_LABEL, "[aria-label]");
}

// Walks a telemetry payload (a Sentry event, a Speed Insights beacon) and
// redacts every string, in place. No depth cutoff: a redactor that gives up
// past some depth would let a deep token through. Each object is visited once,
// so a cyclic payload still terminates.
//
// Only plain objects and arrays are walked, and a value is written back only
// when redaction changed it. A server event also holds Sentry's own objects
// (Scope instances under sdkProcessingMetadata, which Sentry strips before
// sending) and can hold Buffers or frozen data. A throw here drops the whole
// event, and on the server that would be every error, not only claim ones.
function isPlainContainer(value) {
  if (Array.isArray(value)) return true;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function scrubClaimTokens(value, seen = new WeakSet()) {
  if (typeof value === "string") return redactClaimPath(value);
  if (!value || typeof value !== "object" || seen.has(value)) return value;
  if (!isPlainContainer(value)) return value;
  seen.add(value);
  for (const key of Object.keys(value)) {
    if (key === "sdkProcessingMetadata") continue;
    try {
      const before = value[key];
      const after = ROUTER_TREE_HEADER.test(key) ? "[removed]" : scrubClaimTokens(before, seen);
      if (after !== before) value[key] = after;
    } catch {
      // A throwing getter or a read-only property: leave it rather than lose
      // the event.
    }
  }
  return value;
}
