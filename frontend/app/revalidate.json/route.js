// @ts-check
/**
 * Module:   revalidate.json route
 * Purpose:  MEH-4637: on-demand refresh. The backend calls it after a commit
 *           that changes a business's public content, and the business pages
 *           read fresh data on their next visit instead of on a one-minute clock.
 * Touches:  the Next data cache (revalidateTag). No backend call, no DB.
 * Does NOT: decide what changed (backend/app/services/page_revalidate.py
 *           does), or accept a tag outside REVALIDATE_TAGS.
 * Related:  lib/producer-cache.js · Next docs revalidateTag «Route Handler».
 *
 * The path has a dot so the middleware matcher skips it (like /openapi.json)
 * and no business slug can ever equal it.
 */
import "server-only";
import { timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { REVALIDATE_TAGS } from "@/lib/producer-cache";

const HEADER = "x-revalidate-secret";

/**
 * @param {string} given
 * @param {string} expected
 */
function sameSecret(given, expected) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** @param {unknown} body */
function requestedTags(body) {
  const tags = /** @type {{ tags?: unknown }} */ (body ?? {}).tags;
  if (!Array.isArray(tags) || tags.length === 0) return null;
  return tags.every((t) => typeof t === "string" && REVALIDATE_TAGS.includes(t)) ? tags : null;
}

/** @param {Request} request */
export async function POST(request) {
  const expected = process.env.REVALIDATE_SECRET || "";
  if (!expected) return Response.json({ error: "not configured" }, { status: 503 });
  if (!sameSecret(request.headers.get(HEADER) || "", expected)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const tags = requestedTags(await request.json().catch(() => /* a body that is not JSON: no tags, answered 400 on the next line */ null));
  if (!tags) return Response.json({ error: "bad tags" }, { status: 400 });
  // expire 0: the next visit reads fresh data, so an owner sees the save.
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
  return Response.json({ revalidated: tags });
}
