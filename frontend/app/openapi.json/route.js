// @ts-check
/**
 * Module:   openapi.json route
 * Purpose:  MEH-2109 (ora score phase 1): /openapi.json, the OpenAPI spec of
 *           the public read-only catalog routes, for agents and API tools.
 *           Advertised by the home page's Link header (rel="service-desc")
 *           and the API catalog (/.well-known/api-catalog).
 * Touches:  GET /openapi-public.json on the backend (routers/public_openapi.py).
 * Does NOT: decide which routes are public (the backend's allowlist does), or
 *           serve the full internal spec (/api/openapi.json stays as it is).
 */
import "server-only";
import { cacheLife } from "next/cache";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";

/** The spec text, or null when the API did not answer; kept for an hour. */
async function specText() {
  "use cache";
  try {
    const res = await serverFetch(`${API_URL}/openapi-public.json`);
    if (res.ok) {
      cacheLife("hours");
      return await res.text();
    }
  } catch {
    // fall through: a failed read is cached for a minute only
  }
  cacheLife({ stale: 60, revalidate: 60, expire: 3600 });
  return null;
}

export async function GET() {
  const text = await specText();
  if (text === null) {
    return Response.json({ detail: "The API description is unavailable right now." }, { status: 503 });
  }
  return new Response(text, { headers: { "Content-Type": "application/json; charset=utf-8" } });
}
