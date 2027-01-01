// @ts-check
/**
 * Module:   write-outcome
 * Purpose:  Lets a message know which write it is about. A write that failed is
 *           «the one being told about» until the current task ends, so the error
 *           toast its caller raises can be tied to it; when the same write is
 *           saved later, whoever listens is told. The same write: method,
 *           address and the names of the fields sent. The address alone is not
 *           enough: 18 places save to PUT /producers/me, and a saved logo must
 *           not close «the hours were not saved».
 * Does NOT: show or close anything (lib/toast.js does), or know about reads: a
 *           GET is never noted, nor is a file: two photos sent to one address
 *           look the same, and one that failed must stay said.
 * Related:  lib/api.js (the last response interceptor), lib/toast.js.
 */

/** @typedef {{ method?: string, url?: string, params?: unknown, data?: unknown } | undefined} Config */

/** @type {string | null} */
let failing = null;
/** @type {Set<(write: string) => void>} */
const listeners = new Set();

/**
 * The names of the fields sent, or null when the body cannot tell two writes
 * apart (a file). axios has made the body a string by the time it answers.
 * @param {unknown} data
 */
function fieldsOf(data) {
  if (data == null || data === "") return "";
  let body = data;
  if (typeof data === "string") {
    try {
      body = JSON.parse(data);
    } catch {
      // Not JSON: the writes cannot be told apart, as for a file.
      return null;
    }
  }
  const plain = Array.isArray(body) || Object.getPrototypeOf(Object(body)) === Object.prototype;
  if (!plain) return null;
  return Array.isArray(body) ? "[]" : Object.keys(Object(body)).sort().join(",");
}

/** «PUT /producers/me  logo_url», or null for a read or a file. @param {Config} config */
function writeName(config) {
  const method = (config?.method ?? "get").toUpperCase();
  if (!config?.url || method === "GET" || method === "HEAD") return null;
  const fields = fieldsOf(config.data);
  if (fields === null) return null;
  return `${method} ${config.url} ${JSON.stringify(config.params ?? "")} ${fields}`;
}

/**
 * The caller's `catch` runs in microtasks of this same task, so the name is
 * dropped on the next one: a later, unrelated error is never tied to it.
 * @param {Config} config
 */
export function noteWriteFailed(config) {
  const write = writeName(config);
  if (!write) return;
  failing = write;
  setTimeout(() => {
    if (failing === write) failing = null;
  }, 0);
}

/** @param {Config} config */
export function noteWriteSaved(config) {
  const write = writeName(config);
  if (write) listeners.forEach((l) => l(write));
}

/** The write whose failure is being handled right now, or null. */
export const failedWriteNow = () => failing;

/** @param {(write: string) => void} listener */
export function onWriteSaved(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
