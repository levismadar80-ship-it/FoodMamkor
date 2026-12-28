// @ts-check
/**
 * Module:   llms-full
 * Purpose:  The text of /llms-full.txt (MEH-4556): the /llms.txt index and
 *           then every agent-facing Markdown twin in one file, so an agent
 *           reads the whole site in one request (the llms.txt convention).
 * Touches:  nothing — pure. The route (app/llms-full.txt/route.js) builds the
 *           sections from lib/agent-md-twin.js and lib/agent-twins.js.
 * Does NOT: hold a word of its own except the English cut-off line; every
 *           section is a twin its page already serves at `<url>.md`.
 * History:  MEH-4556 (creation, 10/12/2026).
 */
import { SITE_URL } from "@/lib/env";

/** Bytes. Past this the file stops at a whole section and points to /llms.txt. */
export const LLMS_FULL_CAP = 2 * 1024 * 1024;

const SEPARATOR = "\n---\n\n";
const encoder = new TextEncoder();
const bytes = (/** @type {string} */ s) => encoder.encode(s).length;

/**
 * @param {string} head the /llms.txt text
 * @param {string[]} sections Markdown twins, in order
 * @returns {string}
 */
export function buildLlmsFull(head, sections) {
  let out = head.endsWith("\n") ? head : `${head}\n`;
  let size = bytes(out);
  for (const section of sections) {
    const piece = `${SEPARATOR}${section}`;
    const n = bytes(piece);
    if (size + n > LLMS_FULL_CAP) {
      return `${out}${SEPARATOR}[Cut at ${LLMS_FULL_CAP / 1024 / 1024} MB. Every page and business is listed in ${SITE_URL}/llms.txt; each one has a Markdown copy at its URL + .md]\n`;
    }
    out += piece;
    size += n;
  }
  return out;
}
