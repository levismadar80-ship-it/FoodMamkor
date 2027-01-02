// @ts-check
/**
 * Module:   secret-link
 * Purpose:  Say whether a page address holds a secret (a token in the path, the
 *           query or the hash). A session recorder keeps the whole address, so
 *           neither Clarity nor Sentry replay runs on such a page.
 * Does NOT: scrub events (lib/claim-token.js does, on what was already sent).
 * Related:  components/ClarityScript.jsx · lib/sentry-replay-gate.js ·
 *           __tests__/SecretLinkRecording.test.jsx reads the [token] folders.
 * History:  MEH-2324, MEH-3193, MEH-3896, MEH-4232, MEH-4783 (the path list);
 *           MEH-4467 (one list for both recorders, `?token=` links).
 */

// A path with a secret segment, or one of the pages whose link carries one.
const SECRET_PATH = /\/(claim|owner-invite|staff-invite|registration|draft-preview|c|v|order)\/[^/?#]|\/favorites\/shared\/|\/verify-email(?:$|[/?#])/i;
// `?token=` (reset-password, unsubscribe, newsletter, waitlist, freshness),
// `?rt=` (review invite), `?prefill=` (a lead's name and phone).
const SECRET_QUERY = /[?&](token|rt|prefill)=/i;

// `#t=` in a waitlist email: an event or a workshop, with the token of her sign-up.
const SECRET_HASH = /[#&]t=[\w-]{20,}/;

/** @param {string} address  path with its query and hash */
export function isSecretLink(address) {
  let plain = address || "";
  try {
    // A ?redirect= carries the same link percent-encoded.
    plain = decodeURIComponent(plain);
  } catch {
    // A broken escape: test the address as it is.
  }
  return SECRET_PATH.test(plain) || SECRET_QUERY.test(plain) || SECRET_HASH.test(plain);
}
