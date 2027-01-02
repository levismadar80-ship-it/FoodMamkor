// @ts-check
"use client";

/**
 * MEH-251 — Central mapper: axios/fetch error → Hebrew toast message.
 *
 * Before this helper, every component's `.catch` branch either swallowed
 * the error, showed a generic "משהו השתבש", or re-used the server's
 * English detail. That made:
 *   - 429 (rate limit) look like a random server error
 *   - 503 / network failures look like user mistakes
 *   - timeouts indistinguishable from 500s
 *
 * Usage (caller passes an `"error"`-scoped translator — MEH-848):
 *   import { showToast } from "@/lib/toast";
 *   import { errorMessage } from "@/lib/errors";
 *   import { useTranslations } from "next-intl";
 *
 *   const t = useTranslations("error");
 *   try {
 *     await api.post(...);
 *   } catch (err) {
 *     showToast.error(errorMessage(err, t));
 *   }
 */

import { isDefaultLocale } from "@/i18n/languages";
import { hebrewLang } from "@/lib/hebrew-lang";
import { guideHrefForCode } from "./api-error-help";
import serverConstants from "./server-constants.json";
import { showToast } from "./toast";

// MEH-957: Pydantic v2 prefixes every custom-validator message raised via
// `raise ValueError(...)` with this literal in the `msg` field. Stripped so
// the Hebrew sentence renders clean instead of "Value error, <hebrew>".
const PYDANTIC_VALUE_ERROR_PREFIX = "Value error, ";

// MEH-1164 sub-chunk B: the backend's verified-email gate (auth.py
// require_verified_email / require_verified_producer) raises a 403 whose
// `detail` is {code: "email_unverified", message: <Hebrew>}. Mirrored here so
// the four producer create forms can detect it and render the resend CTA
// instead of a dead-end error string.
export const EMAIL_UNVERIFIED_CODE = "email_unverified";

/**
 * The object `detail` shape (MEH-1164 / MEH-1943): `{code, message, params}`.
 * @typedef {{ code?: unknown, message?: unknown, params?: Object<string, unknown> }} ApiErrorDetailObject
 */
// Transition fallback: before the code field existed the detail was this bare
// Hebrew string. Matching it too keeps detection working against any endpoint
// or cached client that still emits the old shape.
const EMAIL_UNVERIFIED_MESSAGE = "יש לאמת את כתובת המייל תחילה";

/**
 * True when an axios-shaped error is the verified-email 403 gate.
 *
 * Prefers the stable `detail.code` (locale-neutral); falls back to the legacy
 * bare-string `detail` for transition safety. Any other error — including a
 * non-403 or a different 403 (e.g. "Producer access required") — returns false
 * so the caller keeps its existing error path untouched.
 *
 * @param {any} err  axios error (expects `err.response.status` + `.data.detail`)
 * @returns {boolean}
 */
export function isUnverifiedEmailError(err) {
  if (err?.response?.status !== 403) return false;
  const detail = err.response.data?.detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    return detail.code === EMAIL_UNVERIFIED_CODE;
  }
  return detail === EMAIL_UNVERIFIED_MESSAGE;
}

// What signing in answers for a blocked account (backend/app/routers/auth.py
// login and refresh, backend/app/auth.py get_current_user): plain sentences
// with no code, so they are matched word for word.
const BLOCKED_ACCOUNT_MESSAGES = new Set(["המשתמש חסום", "חשבון חסום"]);

/**
 * MEH-4467: true when signing in failed because the account is blocked, so the
 * form can say who to write to. Any other 403 (the robot check) is false.
 * @param {any} err  axios error
 * @returns {boolean}
 */
export function isBlockedAccountError(err) {
  return err?.response?.status === 403 && BLOCKED_ACCOUNT_MESSAGES.has(err.response.data?.detail);
}

// MEH-1940: the same-town location 422. Backend returns
// {code, message, params} — the MEH-1164 shape above — so the copy can be
// rendered from messages/*.json instead of shipping a Hebrew sentence from the
// router. `params` describes the location that ALREADY exists, which is what
// lets the message name it rather than invent a label example.
export const LOCATION_SAME_CITY_CODE = "location_same_city_needs_label";

/**
 * Params for the same-town location error, or `null` for anything else.
 *
 * Same shape as `isUnverifiedEmailError`: match on the stable `code`, never on
 * the Hebrew string. A caller that gets `null` keeps its existing path — which
 * for a pre-`code` backend means falling through to `detailToMessage`, and that
 * still yields the bare `message`. That fallback is the transition safety.
 *
 * @param {unknown} detail  `err.response.data.detail`
 * An object `detail` without `params` yields `{}`, so every field is optional.
 *
 * @returns {{city?: string|null, existing_kind?: string|null,
 *            existing_label?: string|null, existing_count?: number} | null}
 */
export function sameCityLabelParams(detail) {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return null;
  const obj = /** @type {ApiErrorDetailObject} */ (detail);
  if (obj.code !== LOCATION_SAME_CITY_CODE) return null;
  return obj.params ?? {};
}

/**
 * MEH-957 — normalise a FastAPI `detail` payload to a single display string.
 *
 * FastAPI returns three `detail` shapes, and this helper handles all three:
 *   - 400/409/403 (HTTPException) → `detail` is a string.
 *   - 422 (RequestValidationError) → `detail` is an ARRAY of error objects
 *     (`{type, loc, msg, input}`), each `msg` Pydantic-prefixed with
 *     "Value error, " for custom-validator failures.
 *   - **MEH-1943 chunk A** → `detail` is an OBJECT `{code, message, params}`.
 *
 * Rendering the raw array as a React child crashes the tree ("Objects are
 * not valid as a React child" — the MEH-957 register white-screen). This
 * helper collapses the array into a `" · "`-joined sentence and strips the
 * Pydantic prefix. Returns `null` for any shape it can't turn into text so
 * callers fall back to their own generic copy.
 *
 * ## The object shape (MEH-1943 chunk A — the "expand" half)
 *
 * Two endpoints already send it (`auth.py` `_EMAIL_UNVERIFIED_DETAIL`,
 * `producer_me.py` `SAME_CITY_NEEDS_LABEL_CODE`) and the ticket generalises
 * it: the backend ships a stable `code` plus the `params` the copy needs, and
 * the Hebrew lives in `messages/*.json` where the rest of the copy lives.
 *
 * Before this change **every object `detail` returned `null`**, so a caller
 * fell through to its own generic copy and the perfectly good `message` the
 * backend had sent was discarded. That is what made the object contract
 * expensive to adopt: converting a router made its errors *less* specific
 * until every consumer was updated. Now the fallback chain is:
 *
 *   1. `resolveCode(code, params)` — a params-driven rendering, when the
 *      caller supplied a resolver AND it recognises the code. Preferred,
 *      because it is the only branch that can be localized and can name the
 *      facts in `params`.
 *   2. `detail.message` — the backend's plain fallback sentence.
 *   3. `null`.
 *
 * **`resolveCode` is injected rather than built in, and that is deliberate:**
 * a built-in registry would have to hold Hebrew strings in JS, which is the
 * exact thing this ticket exists to stop. The copy stays in `messages/*.json`
 * and the caller — which has the translator — does the mapping.
 *
 * **On step 3, one deliberate deviation from "never return `null` on an
 * object":** an object with no resolver hit and no usable `message` has no
 * renderable text, and the only other thing in it is `code` — an internal
 * identifier. Returning that would print `location_same_city_needs_label` at
 * a user, which is precisely the enum-leak this ticket lists as defect #3. So
 * a textless object still yields `null` and the caller's own generic copy
 * wins. `null` here means "I have nothing to show", never "the payload was an
 * object".
 *
 * @param {unknown} detail  `err.response.data.detail`
 * @param {(code: string, params: object) => (string | null | undefined)} [resolveCode]
 *   optional code→copy mapper, normally closing over a next-intl translator.
 *   Return a falsy value for a code you don't handle to fall through to
 *   `message`. **A resolver that throws is also treated as "did not match"** —
 *   it must not be able to crash a `catch` block; see the guard below.
 * @returns {string | null}
 */
// MEH-1943 (16/12): the site-wide resolver. `ApiErrorCopyBridge` (mounted
// once in app/[locale]/layout.js) registers `defaultCodeResolver(t)` here, so
// EVERY `detailToMessage` call reads `error.api.<code>` from messages/*.json,
// including the ~160 callers that pass no resolver of their own. That is what
// lets the backend's `message` be a plain fallback (for API clients, the MCP
// servers and server-side code) instead of a word-for-word copy of he.json:
// the site never shows it while a key exists.
/** @type {((code: string, params: object) => (string | null | undefined)) | undefined} */
let registeredResolver;

/**
 * Set (or clear, with `undefined`) the resolver every `detailToMessage` call
 * falls back to when its caller passes none.
 *
 * @param {((code: string, params: object) => (string | null | undefined)) | undefined} resolver
 */
export function registerApiErrorResolver(resolver) {
  registeredResolver = typeof resolver === "function" ? resolver : undefined;
}

/**
 * What the server says about a refusal that a second tap cannot change (404,
 * 409: it is back, it is full, a cap; 429: too many tries), or null for a
 * failure worth a retry.
 * @param {any} err @returns {string | null}
 */
export function refusalText(err) {
  const status = err?.response?.status;
  return status === 404 || status === 409 || status === 429 ? detailToMessage(err.response.data?.detail) : null;
}

/**
 * What auth.py answers to a request whose sign-in is over. Written for a
 * program: the page then says its own sentence, next to the «sign in again»
 * notice of lib/api.js (MEH-4467).
 */
const SIGN_IN_OVER = new Set([serverConstants.sign_in_over_detail, "Not authenticated"]);

/** The resolver's own sentence for the detail's code, or null when it has none.
 * @param {ApiErrorDetailObject} obj @param {any} resolveCode @returns {string | null} */
function codeSentence(obj, resolveCode) {
  if (typeof obj.code !== "string" || typeof resolveCode !== "function") return null;
  let mapped;
  try {
    mapped = resolveCode(obj.code, obj.params ?? {});
  } catch (resolverError) {
    // A throwing resolver is treated as "did not match" — NOT as fatal.
    //
    // This helper's whole job is to run inside a `catch` block, and
    // `errorMessage()` documents that it never returns undefined. A
    // next-intl `t()` on a missing key throws, so without this guard one
    // absent i18n key turns a handled API error into an unhandled crash
    // in the error handler itself — strictly worse than falling back to
    // the backend's own sentence. Flagged by the CI reviewer on PR #2833;
    // an earlier version of this function let it propagate.
    //
    // Not silent: dev gets a console warning, mirroring
    // app/[locale]/error.js:15-17. Production degrades to `message`.
    if (process.env.NODE_ENV === "development") {
      console.warn(
        `[detailToMessage] resolveCode threw for code "${obj.code}" — falling back to detail.message`,
        resolverError,
      );
    }
  }
  return typeof mapped === "string" && mapped ? mapped : null;
}

/** A 422 list: each error's sentence in the page's language when it carries a
 * code (validation_messages.coded), else its `msg` without Pydantic's prefix.
 * @param {any[]} list @param {any} resolveCode @returns {string | null} */
function validationSentence(list, resolveCode) {
  const parts = list
    .map((item) => codeSentence(item?.ctx ?? {}, resolveCode) ?? (typeof item?.msg === "string" ? item.msg : ""))
    .map((msg) =>
      msg.startsWith(PYDANTIC_VALUE_ERROR_PREFIX)
        ? msg.slice(PYDANTIC_VALUE_ERROR_PREFIX.length)
        : msg,
    )
    .filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function detailToMessage(detail, resolveCode = registeredResolver) {
  if (typeof detail === "string") return SIGN_IN_OVER.has(detail) ? null : detail || null;
  if (Array.isArray(detail)) return validationSentence(detail, resolveCode);
  if (detail && typeof detail === "object") {
    const obj = /** @type {ApiErrorDetailObject} */ (detail);
    const mapped = codeSentence(obj, resolveCode);
    if (mapped) return mapped;
    return typeof obj.message === "string" && obj.message
      ? obj.message
      : null;
  }
  return null;
}

/** Codes the browser itself puts on an error (lib/create-once.js); the server sends none of them. */
const WRITTEN_HERE = new Set(["create_unclear"]);

/**
 * MEH-1943: the resolver `errorMessage` uses when its caller passes none. A
 * backend detail built with `api_error_detail()` (backend/app/api_errors.py)
 * carries a `code` whose copy lives at `error.api.<code>` — the same
 * `error`-scoped translator every `errorMessage` caller already passes — so
 * every caller renders the localized copy without its own mapper. A code with
 * no key (or a translator without `has`, e.g. a test stub) falls through to
 * the backend's `message`, a plain fallback sentence (not a copy of he.json).
 *
 * @param {any} t  translator scoped to the `error` namespace
 * @returns {((code: string, params: object) => (string | null)) | undefined}
 */
export function defaultCodeResolver(t) {
  if (typeof t?.has !== "function") return undefined;
  return (code, params) => {
    const key = WRITTEN_HERE.has(code) ? `mapper.${code}` : `api.${code}`;
    if (!t.has(key)) return null;
    const translated = t(key, params);
    // next-intl can hand back the qualified key after a formatting error
    // (e.g. a legacy payload omitted an ICU argument) instead of throwing.
    return translated === key || translated === `error.${key}` ? null : translated;
  };
}

/** No answer came: offline, too slow, or no connection. @param {any} err @param {any} t */
function connectionSentence(err, t) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return t("mapper.offline");
  }
  if (err?.code === "ECONNABORTED") {
    return t("mapper.timeout");
  }
  return t("mapper.network");
}

/** The server failed (5xx). @param {any} err @param {any} t @param {any} resolveCode */
function answerSentence(err, t, resolveCode) {
  const { status, data } = err.response;
  const detail = data?.detail;
  // A 503 with a code is a refusal the backend wrote on purpose (a key not
  // set, a service off): its sentence says what to do, «try later» does not.
  if (status === 503 && typeof detail?.code === "string") {
    const said = detailToMessage(detail, resolveCode);
    if (said) return said;
  }
  // MEH-1943: the incident reference lets support find the exact request
  // in Sentry (tag `request_id`), the way Stripe shows a request id.
  const ref = errorRef(err);
  return ref ? t("mapper.server_ref", { ref }) : t("mapper.server");
}

/**
 * Given an axios-shaped error (or any Error), return the best localized
 * sentence to show the user. Falls back to the shared generic message —
 * never returns undefined / empty string.
 *
 * MEH-848: copy moved out of this module into `messages/*.json` under the
 * `error.mapper.*` keys (admin-only consumers pass `useTranslations("error")`).
 * A server-supplied `detail` string still wins over the mapped copy.
 *
 * MEH-1943 chunk A: `resolveCode` is forwarded to `detailToMessage`, so a
 * caller that knows how to render a `{code, params}` detail gets that
 * rendering here too. Omitted, `defaultCodeResolver(t)` reads
 * `error.api.<code>` (MEH-1943), and a code with no key falls back to the
 * object's `message`. `showErrorToast` gets the same default.
 *
 * @param {any} err
 * @param {(key: string, values?: Record<string, string>) => string} t  translator scoped to the `error` namespace
 * @param {(code: string, params: object) => (string | null | undefined)} [resolveCode]
 * @returns {string}
 */
export function errorMessage(err, t, resolveCode = defaultCodeResolver(t)) {
  // MEH-4804: a refusal by the browser itself (no passkey here, clipboard or
  // camera not allowed) never left the device, so it is not a server that
  // failed to answer. Sapir's iPhone said «לא הצלחתי להתחבר לשרת» for one.
  if (typeof DOMException !== "undefined" && err instanceof DOMException) return t("generic");

  const kind = errorKind(err);
  if (kind === "connection") {
    return connectionSentence(err, t);
  }

  const status = err.response.status;
  const detail = err.response.data?.detail;

  if (kind === "auth") return t("mapper.unauthorized");
  // A coded 429 names the real wait: minutes, an hour or a day.
  if (kind === "rate_limit") return (detail?.code && detailToMessage(detail, resolveCode)) || t("api.rate_limited");
  if (kind === "server") {
    return answerSentence(err, t, resolveCode);
  }

  // invalid_request — the server had something to say. MEH-959:
  // detailToMessage handles both the string (400/409) and the 422 array
  // (RequestValidationError) shapes. Other 4xx (405, 413…) keep the generic
  // line: their detail may be the framework's English text.
  if (status === 400 || status === 409 || status === 422) {
    return detailToMessage(detail, resolveCode) || t("mapper.bad_request");
  }
  if (status === 403) {
    return detailToMessage(detail, resolveCode) || t("mapper.forbidden");
  }
  if (status === 404) {
    return detailToMessage(detail, resolveCode) || t("mapper.not_found");
  }
  return t("generic");
}

/**
 * MEH-1943 (Stripe's error `type`): what kind of failure this is, decided in
 * one place. The kind says what the person can do about it:
 *   connection    — the request never got an answer: check the network, retry
 *   auth          — 401, the session ended: sign in again
 *   rate_limit    — 429: wait a few minutes
 *   server        — 5xx: our problem, retry later; carries an incident ref
 *   invalid_request — any other 4xx: fix the input or the step
 *
 * @param {any} err
 * @returns {"connection" | "auth" | "rate_limit" | "server" | "invalid_request"}
 */
export function errorKind(err) {
  const status = err?.response?.status;
  if (!status) return "connection";
  if (status === 401) return "auth";
  if (status === 429) return "rate_limit";
  if (status >= 500) return "server";
  return "invalid_request";
}

const HTTP_REQUEST_TIMEOUT = 408;

/**
 * Did the server answer "no" (gone, not hers, a bad id), or did the read itself
 * fail? Only an answer may be shown as «לא נמצא» or «הקישור לא תקף»: a dropped
 * connection, a 429 or a 5xx says nothing about whether the thing exists.
 * Neither does a 401 on a public page (her session ended; asked again without
 * it, the page is there) or a 408 (a slow request). Nor does an answer that is
 * a web page: our API writes JSON, so HTML is a proxy talking (Vercel's bot
 * challenge is a 403 with a page, lib/session-verdict.js).
 *
 * @param {any} err
 * @returns {boolean} true = show the not-found / dead-link state;
 *   false = show «did not load» with a retry (components/LoadFailedPage.jsx).
 */
export function isRefusal(err) {
  if (errorKind(err) !== "invalid_request" || err.response.status === HTTP_REQUEST_TIMEOUT) return false;
  return typeof err.response.data !== "string" || err.response.data === "";
}

/**
 * What a detail page does when its read failed: one place for the choice, so
 * no page draws «לא נמצא» for a dropped connection.
 *
 * @param {any} error
 * @param {{ drawn?: boolean, onGone: () => void, onFailed: () => void }} page
 *   drawn = the server already drew the page, so a mere failure changes nothing.
 */
export function settleFailedLoad(error, { drawn = false, onGone, onFailed }) {
  if (isRefusal(error)) onGone();
  else if (!drawn) onFailed();
}

/**
 * The words for a request that was never judged: the connection dropped, or the
 * limiter refused it. «נסו שוב» alone sends
 * the person to press again into the same wall. Null for everything else.
 *
 * @param {any} err
 * @param {(key: string, values?: any) => string} t useTranslations("error")
 * @returns {string | null}
 */
export function blockedRequestMessage(err, t) {
  const kind = errorKind(err);
  // Only an axios error says «no answer came back»; a thrown bug does not.
  const lostConnection = kind === "connection" && Boolean(err?.isAxiosError);
  return lostConnection || kind === "rate_limit" ? errorMessage(err, t) : null;
}

/**
 * The line under a form that did not go through: the server's own sentence,
 * else the words above, else the form's own `fallback`.
 *
 * @param {any} err
 * @param {(key: string, values?: any) => string} t useTranslations("error")
 * @param {string} fallback
 * @returns {string}
 */
export function formErrorMessage(err, t, fallback) {
  return detailToMessage(err?.response?.data?.detail) || blockedRequestMessage(err, t) || fallback;
}

/** Characters of the request id shown to the person; Sentry finds it by prefix. */
const REF_LENGTH = 8;

/**
 * MEH-1943: the short incident reference of a 5xx, from the `X-Request-ID`
 * header the backend puts on every response (also on a 500,
 * backend/app/middleware.py `server_error_with_headers`). Null for any other
 * error, or when the header is missing (a proxy that answered for us).
 *
 * @param {any} err
 * @returns {string | null}
 */
export function errorRef(err) {
  if (errorKind(err) !== "server") return null;
  const headers = err.response.headers;
  const raw =
    (typeof headers?.get === "function" && headers.get("x-request-id")) ||
    headers?.["x-request-id"];
  if (typeof raw !== "string") return null;
  const ref = raw.replace(/[^0-9a-zA-Z]/g, "").slice(0, REF_LENGTH);
  return ref.length === REF_LENGTH ? ref : null;
}

/**
 * MEH-1943 (Stripe's `doc_url`): a link to the owner guide that explains how
 * to fix this error, or null. Only a coded detail can have one.
 *
 * @param {any} err
 * @param {(key: string) => string} t  translator scoped to the `error` namespace
 * @returns {{ label: string, href: string } | null}
 */
export function errorHelpAction(err, t) {
  const detail = err?.response?.data?.detail;
  const code =
    detail && typeof detail === "object" && !Array.isArray(detail)
      ? detail.code
      : null;
  const href = guideHrefForCode(code);
  if (!href) return null;
  // The label names the guide (cold read: a bare «למדריך» does not say where).
  const slug = href.split("/").pop() ?? "";
  return { label: t(`mapper.guide.${slug.replace(/-/g, "_")}`), href };
}

/**
 * Convenience: map the error and show the toast in one call.
 *
 * @param {any} err
 * @param {(key: string) => string} t  translator scoped to the `error` namespace
 * @param {"error"|"info"} [type="error"]
 */
export function showErrorToast(err, t, type = "error") {
  // MEH-685: guard the dynamic dispatch — an unexpected `type` (anything
  // other than success/error/info) would be `undefined` post-shim and throw.
  // Fall back to `info` so a bad caller degrades gracefully instead of
  // crashing the catch branch it lives in.
  const show = showToast[type] ?? showToast.info;
  const action = errorHelpAction(err, t);
  if (action) show(errorMessage(err, t), { action });
  else show(errorMessage(err, t));
}

/** @param {unknown} max @returns {string | null} «one of the fields is longer than {max}», in the page's language */
export const tooLongText = (max) => detailToMessage({ code: "text_too_long", params: { max } });

/**
 * MEH-4467: the sentence for a 422 about words that are too long, else null. For a
 * form whose own line would say something else about the field, or only «try again».
 * @param {any} err  axios error
 * @returns {string | null}
 */
export function tooLongRefusal(err) {
  const detail = err?.response?.data?.detail;
  const item = Array.isArray(detail) ? detail.find((d) => d?.type === "string_too_long") : null;
  return item ? tooLongText(item.ctx?.max_length) : null;
}

/**
 * MEH-4467: the server's sentence about a field it refused (a 422), else null. For
 * a form whose own error line says only «try again»: with the same words in the
 * field another try fails the same way.
 * @param {any} err  axios error
 * @returns {string | null}
 */
export function fieldRefusal(err) {
  const detail = err?.response?.data?.detail;
  const tooLong = tooLongRefusal(err);
  if (tooLong || err?.response?.status !== 422 || !Array.isArray(detail)) return tooLong;
  const said = detailToMessage(detail);
  // With a code it is in the page's language. Without one the server has it in Hebrew only.
  const coded = detail.every((item) => item?.ctx?.code);
  const ownLanguage = hebrewLang(said) && isDefaultLocale(document.documentElement.lang);
  return coded || ownLanguage ? said : null;
}

/** Did the server refuse the Instagram username alone? Its field then shows the sentence.
 * @param {any} err  axios error @returns {boolean} */
export function isInstagramRefusal(err) {
  const detail = err?.response?.data?.detail;
  return Array.isArray(detail) && detail.length === 1 && detail[0]?.type === "invalid_instagram";
}
