// @ts-check
/**
 * Module:   session-verdict
 * Purpose:  One answer to "did OUR server say this session is over?". Only
 *           that may delete the stored login.
 * Does NOT: end the session. Its callers do: the bootstrap `/auth/me` in
 *           lib/auth-context.js, and the refresh and retry arms in lib/api.js.
 * Why:      `/api` passes through Vercel. When its firewall or bot protection
 *           challenges a request it answers 403 itself, with an HTML page
 *           (`x-vercel-mitigated: challenge`), and the backend never sees it.
 *           Reading any 401/403 as a verdict signed people out for that.
 *           The check asks for the backend's own shape instead of listing the
 *           proxies: every 401/403 the three callers can get from FastAPI is
 *           JSON with a `detail`.
 * History:  MEH-2467 (creation, 23/12/2026; its first fix, October, covered
 *           network errors and 5xx, not a 401/403 a proxy answers itself).
 */

const UNAUTHORIZED = 401;
const FORBIDDEN = 403;

/**
 * True only for a 401/403 the backend wrote (session invalid, account blocked).
 *
 * @param {any} err  axios-shaped error (`err.response.status` + `.data`)
 * @returns {boolean}
 */
export function isSessionVerdict(err) {
  const status = err?.response?.status;
  if (status !== UNAUTHORIZED && status !== FORBIDDEN) return false;
  const data = err.response.data;
  return typeof data === "object" && data !== null && Boolean(data.detail);
}
