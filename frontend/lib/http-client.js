// @ts-check
/**
 * Module:   http-client
 * Purpose:  The small part of axios this app uses, on top of the browser's own
 *           `fetch`: `client(config)`, `client.get/delete(url, config)`,
 *           `client.post/put/patch(url, data, config)`, `defaults`, and
 *           request/response interceptors with `use` / `eject`. Responses and
 *           errors keep axios's shape (`res.data`, `res.headers["x-…"]`,
 *           `err.response.status`, `err.code === "ECONNABORTED"`), so the 211
 *           files that call lib/api.js do not change.
 * Does NOT: know about tokens, refresh or uploads. That policy lives in
 *           lib/api.js, as interceptors, exactly as it did on axios.
 * Why own code (MEH-4167, 17/12/2026): axios was ~28 KB gz on every page
 *           (`next analyze`, snapshot audit-before-1712). Checked first:
 *           ky (MIT, ~4 KB gz, hooks) and ofetch (MIT) throw their own error
 *           shape, so an adapter for 270 `err.response?.…` reads would still be
 *           needed on top; redaxios (MIT, ~1 KB, axios-shaped) has no
 *           interceptors and no timeout, which lib/api.js depends on. Kent C.
 *           Dodds, «Replace axios with a simple custom fetch wrapper», is the
 *           pattern followed here.
 * History:  MEH-4167 (replaces axios).
 */

/**
 * @typedef {Record<string, any> & {
 *   url?: string, method?: string, baseURL?: string, params?: Record<string, any>,
 *   data?: any, headers?: Record<string, any>, timeout?: number, signal?: AbortSignal,
 *   withCredentials?: boolean, keepalive?: boolean, adapter?: (config: any) => Promise<any>,
 * }} RequestConfig
 */

/** @typedef {{ fulfilled?: Function, rejected?: Function } | null} Handler */

function interceptorManager() {
  /** @type {Handler[]} */
  const handlers = [];
  return {
    handlers,
    /** @param {Function} [fulfilled] @param {Function} [rejected] */
    use(fulfilled, rejected) {
      handlers.push({ fulfilled, rejected });
      return handlers.length - 1;
    },
    /** @param {number} id */
    eject(id) {
      if (handlers[id]) handlers[id] = null;
    },
  };
}

/**
 * Query string the way axios's `paramsSerializer: { indexes: null }` writes it:
 * an array is repeated bare keys (`?category=1&category=2`, which FastAPI's
 * `list[int]` reads), null and undefined are left out, a Date is ISO, an object
 * is JSON.
 * @param {Record<string, any> | undefined} params
 */
function serializeParams(params) {
  if (!params) return "";
  if (typeof URLSearchParams !== "undefined" && params instanceof URLSearchParams) return params.toString();
  const out = new URLSearchParams();
  /** @param {string} key @param {any} value */
  const add = (key, value) => {
    if (value === null || value === undefined) return;
    if (value instanceof Date) out.append(key, value.toISOString());
    else if (typeof value === "object") out.append(key, JSON.stringify(value));
    else out.append(key, String(value));
  };
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) value.forEach((v) => add(key, v));
    else add(key, value);
  }
  return out.toString();
}

/** @param {string | undefined} baseURL @param {string} url @param {Record<string, any> | undefined} params */
export function buildURL(baseURL, url, params) {
  const absolute = url.startsWith("//") || /^[a-z][\w+.-]*:\/\//i.test(url);
  const base = baseURL && baseURL.endsWith("/") ? baseURL.slice(0, -1) : baseURL;
  const path = url.startsWith("/") ? url.slice(1) : url;
  let full = !base || absolute ? url : `${base}/${path}`;
  const query = serializeParams(params);
  if (query) {
    // Fragments never go to the server; strip it as axios does before adding params.
    const fragment = full.indexOf("#");
    if (fragment >= 0) full = full.slice(0, fragment);
    full += (full.includes("?") ? "&" : "?") + query;
  }
  return full;
}

/**
 * @param {string} message
 * @param {string | undefined} code
 * @param {RequestConfig} config
 * @param {any} [response]
 */
function httpError(message, code, config, response) {
  const err = /** @type {Error & Record<string, any>} */ (new Error(message));
  err.name = code === "ERR_CANCELED" ? "CanceledError" : "AxiosError";
  err.code = code;
  err.config = config;
  err.isAxiosError = true;
  if (response) {
    err.response = response;
    err.status = response.status;
  }
  return err;
}

/** @param {Headers} headers */
function headersObject(headers) {
  /** @type {Record<string, string>} */
  const out = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

/** @param {any} data */
function isRawBody(data) {
  return (
    typeof data === "string" ||
    (typeof FormData !== "undefined" && data instanceof FormData) ||
    (typeof URLSearchParams !== "undefined" && data instanceof URLSearchParams) ||
    (typeof Blob !== "undefined" && data instanceof Blob) ||
    (typeof ArrayBuffer !== "undefined" && (data instanceof ArrayBuffer || ArrayBuffer.isView(data)))
  );
}

/**
 * The default adapter: one `fetch`, with the timeout and the caller's signal
 * folded into one AbortController.
 * @param {RequestConfig} config
 */
async function fetchAdapter(config) {
  const method = (config.method || "get").toUpperCase();
  const headers = new Headers();
  for (const [key, value] of Object.entries(config.headers || {})) {
    if (value !== undefined && value !== null && value !== false) headers.set(key, String(value));
  }
  let body;
  const { data } = config;
  if (data !== undefined && data !== null && method !== "GET" && method !== "HEAD") {
    if (isRawBody(data)) {
      body = data;
      // The browser writes the multipart boundary itself; a hand-set
      // multipart Content-Type has none and the server cannot read the body.
      if (typeof FormData !== "undefined" && data instanceof FormData) headers.delete("Content-Type");
    } else {
      body = JSON.stringify(data);
      if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    }
  }
  if (!headers.has("Accept")) headers.set("Accept", "application/json, text/plain, */*");

  const controller = new AbortController();
  let timedOut = false;
  const timer =
    config.timeout && config.timeout > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, config.timeout)
      : null;
  const outer = config.signal;
  const onOuterAbort = () => controller.abort();
  if (outer) {
    if (outer.aborted) controller.abort();
    else outer.addEventListener("abort", onOuterAbort, { once: true });
  }

  try {
    let res;
    try {
      res = await fetch(buildURL(config.baseURL, config.url || "", config.params), {
        method,
        headers,
        body,
        credentials: config.withCredentials ? "include" : "same-origin",
        signal: controller.signal,
        // A write that must reach the server although the page is closing.
        ...(config.keepalive ? { keepalive: true } : {}),
      });
    } catch {
      if (timedOut) throw httpError(`timeout of ${config.timeout}ms exceeded`, "ECONNABORTED", config);
      if (outer?.aborted) throw httpError("canceled", "ERR_CANCELED", config);
      throw httpError("Network Error", "ERR_NETWORK", config);
    }
    let text;
    try {
      text = await res.text();
    } catch {
      if (timedOut) throw httpError(`timeout of ${config.timeout}ms exceeded`, "ECONNABORTED", config);
      if (outer?.aborted) throw httpError("canceled", "ERR_CANCELED", config);
      throw httpError("Network Error", "ERR_NETWORK", config);
    }
    // axios's default: JSON when it parses, the text when it does not.
    let parsed = text;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    const response = {
      data: parsed,
      status: res.status,
      statusText: res.statusText,
      headers: headersObject(res.headers),
      config,
    };
    if (res.status >= 200 && res.status < 300) return response;
    throw httpError(
      `Request failed with status code ${res.status}`,
      res.status >= 500 ? "ERR_BAD_RESPONSE" : "ERR_BAD_REQUEST",
      config,
      response,
    );
  } finally {
    if (timer) clearTimeout(timer);
    if (outer) outer.removeEventListener("abort", onOuterAbort);
  }
}

/**
 * @param {Partial<RequestConfig>} [defaults]
 */
export function createClient(defaults = {}) {
  const interceptors = { request: interceptorManager(), response: interceptorManager() };
  const clientDefaults = { ...defaults };

  /** @param {RequestConfig} input */
  async function request(input) {
    /** @type {RequestConfig} */
    let config = {
      ...clientDefaults,
      ...input,
      headers: { ...(clientDefaults.headers || {}), ...(input.headers || {}) },
    };
    // axios order: request interceptors last-registered-first, and one promise
    // chain from the first of them to the last response interceptor, so a
    // request interceptor that rejects still reaches the response `rejected`
    // handlers (lib/api.js reports such an error to Sentry).
    const reqHandlers = interceptors.request.handlers.filter(Boolean).reverse(); // filter() made a copy; toReversed() needs Safari 16
    /** @type {Promise<any>} */
    let chain = (async () => {
      for (const h of reqHandlers) {
        if (h?.fulfilled) config = await h.fulfilled(config);
      }
      const adapter = config.adapter || clientDefaults.adapter || fetchAdapter;
      return adapter(config);
    })();
    for (const h of interceptors.response.handlers) {
      if (h) chain = chain.then(/** @type {any} */ (h.fulfilled), /** @type {any} */ (h.rejected));
    }
    return chain;
  }

  /** @type {any} */
  const client = (/** @type {RequestConfig} */ config) => request(config);
  client.request = request;
  client.defaults = clientDefaults;
  client.interceptors = interceptors;
  for (const method of ["get", "delete", "head", "options"]) {
    client[method] = (/** @type {string} */ url, /** @type {RequestConfig} */ config = {}) =>
      request({ ...config, url, method });
  }
  for (const method of ["post", "put", "patch"]) {
    client[method] = (/** @type {string} */ url, /** @type {any} */ data, /** @type {RequestConfig} */ config = {}) =>
      request({ ...config, url, method, data });
  }
  return client;
}
