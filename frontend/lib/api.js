// @ts-check
import { createClient } from "./http-client";
import * as Sentry from "@/lib/sentry-capture";

// MEH-4167: same options and interceptors as on axios, on lib/http-client.js.
const api = createClient({
  baseURL: "/api",
  withCredentials: true,
  // MEH-1465: render array query params as repeated keys (?category=1&category=2),
  // NOT the bracket form (?category[]=1); lib/http-client.js serializeParams. FastAPI's `list[int]` query
  // parsing reads repeated bare keys; the bracketed form is silently ignored,
  // which would drop a multi-id category filter. Applies to every array param.
  // MEH-3193: no request waits forever. Before this, a stalled backend left
  // /events, /experiences and /map on skeletons with no message (measured
  // 20 s stall, 14/11); after 15 s the page's own error state takes over.
  timeout: 15000,
});

// MEH-3193: a file upload is not "a stalled backend" — a multi-MB photo on a
// slow phone connection can need far longer than 15 s (the trap MEH-2396
// recorded in EventsClient). FormData bodies get 2 minutes unless the caller
// set its own timeout.
export const UPLOAD_TIMEOUT_MS = 120000;

// MEH-3399: uploads go through Vercel's `/api` proxy, which answers any body
// above ~4.5MB with its own English plain-text 413 (FUNCTION_PAYLOAD_TOO_LARGE,
// measured on staging 18/11) before the backend's Hebrew 413 (#4725) can be
// sent. So the cap is enforced here, below Vercel's: a file above 4MB never
// leaves the browser, and any 413 that does come back carries one Hebrew line.
import { addEmailLocale } from "./buyer-locale";
import { oneTabAtATime } from "./one-tab";
import { pagePaused } from "./page-in-use";
import { whereItWaited } from "./request-wait";
import { isSessionVerdict } from "./session-verdict";
import { MAX_UPLOAD_BYTES, uploadTooLargeDetail } from "./upload-limits";
import { noteWriteFailed, noteWriteSaved } from "./write-outcome";
import { prepareFormData } from "./prepare-upload";
export { MAX_UPLOAD_BYTES };

/** @param {unknown} data */
function oversizedUpload(data) {
  if (typeof FormData === "undefined" || !(data instanceof FormData)) return false;
  for (const [, value] of data.entries()) {
    if (typeof Blob !== "undefined" && value instanceof Blob && value.size > MAX_UPLOAD_BYTES) {
      return true;
    }
  }
  return false;
}

// Attach JWT token to requests
api.interceptors.request.use((config) => {
  if (oversizedUpload(config.data)) {
    // Shaped like an axios response error so every caller's existing
    // `err.response?.data?.detail` path shows the Hebrew line.
    return uploadTooLargeDetail().then((detail) =>
      Promise.reject(
        Object.assign(new Error("upload too large"), {
          config,
          response: { status: 413, data: { detail } },
        }),
      ),
    );
  }
  if (
    typeof FormData !== "undefined" &&
    config.data instanceof FormData &&
    config.timeout === 15000
  ) {
    config.timeout = UPLOAD_TIMEOUT_MS;
  }
  addEmailLocale(config); // MEH-4467: an email she asks for on /en is in English
  // MEH-1627: _noAuth marks the deliberate anonymous retry issued after a
  // failed refresh. Honour it structurally rather than relying on
  // _expireSession() having emptied localStorage first — otherwise a token
  // written by another tab mid-flight would re-authenticate a request whose
  // whole point is to carry no credentials.
  if (/** @type {typeof config & { _noAuth?: boolean }} */ (config)._noAuth) {
    delete config.headers.Authorization;
    return config;
  }
  // MEH-4467: «who is this token?», asked before the token is stored; the stored one may be another person's.
  if (/** @type {typeof config & { _ownToken?: boolean }} */ (config)._ownToken) return config;
  if (pagePaused() && (config.method ?? "get").toLowerCase() !== "get" && !config.url?.startsWith("/auth/")) {
    // MEH-4467: the page behind «sign in again» sends nothing by itself.
    return Promise.reject(Object.assign(new Error("signed out"), {
      config: { ...config, skipAuthRefresh: true },
      response: { status: 401, data: { detail: {} } },
    }));
  }
  if (typeof window !== "undefined") {
    // eslint-disable-next-line no-restricted-syntax -- the session token, read to send a request or pick a code path; it is never painted
    const token = localStorage.getItem("token");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

// MEH-3400: shrink big photos before the size check above sees them. Axios
// runs request interceptors last-registered-first, so this one, added after the
// cap/auth interceptor, runs BEFORE it: an 8 MB camera photo leaves as a
// ~1 MB JPEG instead of being refused. Small files and non-images pass through.
api.interceptors.request.use(async (config) => {
  if (typeof FormData !== "undefined" && config.data instanceof FormData) {
    config.data = await prepareFormData(config.data);
  }
  return config;
});

// MEH-326: in-flight refresh dedup — concurrent 401s share one /auth/refresh call.
let refreshPromise = null;

/**
 * MEH-4467: the same across tabs. /auth/refresh answers with a token and with
 * the cookie that token is checked against, so two tabs that renew together
 * leave one tab's token beside the other's cookie: the next request is a 401
 * and every open tab is signed out (31/12, five business pages in the admin).
 * One tab renews at a time, and a tab whose turn comes after another one
 * renewed takes the token that is already stored.
 * @param {unknown} sent the Authorization header the server refused
 * @returns {Promise<string>} the access token to send now
 */
function renewToken(sent) {
  return oneTabAtATime("auth-refresh", async () => {
    // eslint-disable-next-line no-restricted-syntax -- the session token, read to send a request or pick a code path; it is never painted
    const stored = localStorage.getItem("token");
    if (stored && sent && sent !== `Bearer ${stored}`) return stored;
    const res = await api.post("/auth/refresh");
    // Inside the turn: the next tab must find it.
    localStorage.setItem("token", res.data.access_token);
    return res.data.access_token;
  }, api.defaults.timeout);
}

// URLs where a 401 must NOT trigger a refresh attempt (auth endpoints themselves).
const SKIP_REFRESH = [
  "/auth/refresh",
  "/auth/login",
  "/auth/register",
  "/auth/register/producer",
  "/auth/register/producer/oauth",
  "/auth/google",
  "/auth/apple",
  // MEH-3305: the second sign-in step has no session yet to refresh.
  "/auth/passkey/login",
  "/auth/owner-passkey/login",
  "/auth/logout",
];

// MEH-1627: endpoints whose path SITS UNDER a SKIP_REFRESH prefix but whose
// 401 is genuinely refreshable, so the prefix match must not swallow them.
//
// POST /auth/register/producer is dual-mode (routers/auth.py:392): anonymous
// registration, or an upgrade for a logged-in consumer. Anonymous callers send
// no Authorization header and so can never receive a 401 from the auth layer —
// which means a 401 from this endpoint has exactly one cause, an invalid Bearer
// token on the upgrade path. That is the textbook refresh case, and it is the
// launch blocker MEH-1627 closes: before this, "/auth/register" AND
// "/auth/register/producer" both prefix-matched here, so the interceptor
// skipped the refresh and the expired-token upgrade died at the 422.
//
// Matched EXACTLY, not by prefix: "/auth/register/producer/oauth" is a
// different endpoint (routers/auth.py:822) that takes no optional auth, and it
// must stay skipped.
const REFRESH_ALLOWED_EXACT = new Set(["/auth/register/producer"]);

/**
 * MEH-4467: the form stays on the screen while she signs in again, so what it
 * says must be its own sentence, never auth.py's «אסימון לא תקין», written for a
 * program. An empty object and not nothing: it stays a verdict (session-verdict.js).
 * @param {any} error
 */
function _keepOwnWords(error) {
  if (typeof error.response.data?.detail === "string") error.response.data.detail = {};
}

/** Whose token this is, or null. @param {unknown} token «Bearer …» or the bare token */
function _holder(token) {
  try {
    const part = String(token).split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    return JSON.parse(atob(part)).sub ?? null;
  } catch {
    // not a JWT we can decode: no holder known, so the caller compares nothing
    return null;
  }
}

function _expireSession() {
  // MEH-3173: announce the expiry only if there WAS a session to end. Several
  // requests in flight together (the home page fires 5+ GETs at once) all
  // 401, share one refresh, and each one lands here when it fails. The first
  // call clears the stored session; every later call finds nothing to end and
  // stays silent — one auth:expired, one toast, not five. A guest with no
  // stored session never gets a "session expired" notice at all.
  // Every sign-in path stores `token`, so its presence is the session.
  // eslint-disable-next-line no-restricted-syntax -- the session token, read to send a request or pick a code path; it is never painted
  const hadSession = localStorage.getItem("token") !== null;
  localStorage.removeItem("token");
  localStorage.removeItem("user");
  if (hadSession && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("auth:expired"));
  }
}

// MEH-4467: a read whose connection dropped is asked for once more, after a
// second, before the screen shows its error. Reads only: a write may have
// arrived though its answer was lost. Not after a timeout: she already waited 15 s.
const READ_AGAIN_MS = 1000;

/** @param {any} error */
function lostRead(error) {
  return (
    error.code === "ERR_NETWORK" &&
    (error.config?.method ?? "get").toLowerCase() === "get" &&
    !error.config?._readAgain &&
    typeof window !== "undefined" &&
    navigator.onLine !== false
  );
}

/** @param {(error: any) => Promise<any>} settle what happens to an error that is not asked for again */
const orReadAgain = (settle) => async (/** @type {any} */ error) => {
  if (!lostRead(error)) return settle(error);
  await new Promise((resolve) => setTimeout(resolve, READ_AGAIN_MS));
  return api({ ...error.config, _readAgain: true });
};

// Handle errors: silent refresh on 401, report 5xx to Sentry
api.interceptors.response.use(
  (response) => response,
  orReadAgain(async (error) => {
    const status = error.response?.status;
    const url = error.config?.url ?? "";

    // MEH-3399: a 413 on an upload (Vercel's plain text, the backend's JSON)
    // reaches the caller as the same Hebrew detail. Only FormData bodies: a
    // 413 on any other request keeps the backend's own generic line.
    if (
      status === 413 &&
      typeof FormData !== "undefined" &&
      error.config?.data instanceof FormData
    ) {
      return uploadTooLargeDetail().then((detail) => {
        error.response.data = { detail };
        return Promise.reject(error);
      });
    }

    // MEH-1627: the exact-match allowlist wins over the prefix skip-list.
    const path = url.split("?")[0];
    // MEH-3552: a background probe (the «ההזמנות שלי» menu gate) opts out with
    // `skipAuthRefresh: true` — its 401 must never refresh, log the person out
    // and send her to /login in the middle of whatever page she is on.
    const skipRefresh =
      error.config?.skipAuthRefresh === true ||
      (!REFRESH_ALLOWED_EXACT.has(path) &&
        SKIP_REFRESH.some((prefix) => url.startsWith(prefix)));

    if (status === 401 && typeof window !== "undefined" && !skipRefresh) {
      // MEH-1315: retry-once guard — a request that already retried after a
      // successful refresh must not trigger a second refresh (infinite
      // refresh→retry→401 loop when the retry keeps failing, e.g. corrupt
      // fingerprint cookie / clock skew).
      if (error.config?._retry) {
        // MEH-1627: the anonymous retry already ran _expireSession() before
        // it was issued — don't fire a second auth:expired (double toast).
        // A 401 page that a proxy answered with is no verdict either (MEH-2467).
        if (!error.config._noAuth && isSessionVerdict(error)) {
          _expireSession();
        }
        if (error.config._noAuth || isSessionVerdict(error)) _keepOwnWords(error);
        return Promise.reject(error);
      }
      try {
        if (!refreshPromise) {
          refreshPromise = renewToken(error.config.headers?.Authorization);
        }
        const token = await refreshPromise;
        // MEH-4467: somebody else signed in while this request was on its way.
        // It was the first person's, so it is not sent again in the second's name.
        const sender = _holder(error.config.headers?.Authorization);
        if (sender && sender !== (_holder(token) ?? sender)) {
          return Promise.reject(error); // «throw» would land in the catch and end the new session
        }
        // Retry the original request — config already has the old Bearer
        // header; the request interceptor will overwrite it with the new
        // token on the retry because it reads localStorage fresh each time.
        error.config._retry = true;
        return api(error.config);
      } catch (refreshErr) {
        // MEH-2467: only a server VERDICT on the refresh (401/403) ends the
        // session, and only one OUR server wrote: Vercel's bot challenge is a
        // 403 too. A refresh that never reached the server, timed out, or met a
        // 5xx says nothing about the credentials — discarding the
        // token on it logged the admin out during a Railway redeploy with
        // no 401 anywhere in the logs. Reject with the refresh error (the
        // caller sees what stopped the refresh, not "your session ended") and
        // leave token, cookie and user untouched: the next 401 refreshes again.
        if (!isSessionVerdict(refreshErr)) {
          return Promise.reject(refreshErr);
        }
        _expireSession();
        // MEH-1627: the session is gone, but the resource may well be public
        // — a guest browsing with a stale localStorage token was previously
        // shown an error for a page that renders fine anonymously. Retry once
        // with no credentials so the guest sees the public view.
        //
        // GET ONLY, by design. A POST replayed without auth is not the same
        // request: POST /auth/register/producer sans Bearer takes the
        // new-registration branch and 422s on the absent email
        // (routers/auth.py:575-580) — precisely the bug this ticket closes,
        // re-created as an honest-looking success path. Never widen this to
        // non-idempotent verbs.
        if ((error.config?.method ?? "get").toLowerCase() === "get") {
          const anonConfig = {
            ...error.config,
            headers: { ...error.config.headers },
            _retry: true,
            _noAuth: true,
          };
          delete anonConfig.headers.Authorization;
          return api(anonConfig);
        }
        _keepOwnWords(error);
        return Promise.reject(error);
      } finally {
        refreshPromise = null;
      }
    }

    if (status >= 500 || !error.response) {
      // MEH-1943: the backend's request id, so this report and the
      // backend's own event for the same request share one `request_id` tag
      // (the toast shows its first 8 characters as the incident code; the
      // id is a uuid4 hex, so that code is a prefix of this tag — errorRef in
      // lib/errors.js drops anything else, keep the two in step).
      const requestId = error.response?.headers?.["x-request-id"];
      Sentry.captureException(error, {
        ...(typeof requestId === "string"
          ? { tags: { request_id: requestId } }
          : {}),
        extra: {
          url: error.config?.url,
          method: error.config?.method,
          status,
          ...whereItWaited(error),
        },
      });
    }
    return Promise.reject(error);
  })
);

// Last, so it sees how the write really ended (after a refresh and a retry):
// lib/toast.js closes the error of a write that was sent again and saved.
api.interceptors.response.use(
  (response) => {
    noteWriteSaved(response.config);
    return response;
  },
  (error) => {
    noteWriteFailed(error.config);
    return Promise.reject(error);
  },
);

export default api;
