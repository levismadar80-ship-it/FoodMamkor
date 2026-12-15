/**
 * Module:   _route-map
 * Purpose:  Record which pages and API paths each spec opens, so a PR can run
 *           only the specs related to the files it changes (MEH-4467, Sapir
 *           15/12 «smart tests only»). The full suite on staging writes the
 *           map; scripts/ci/e2e-select-specs.mjs reads it on a PR.
 * Touches:  a `request` listener on the browser context. No routing, no DOM,
 *           no assertion: a spec behaves the same with or without it.
 * Does NOT: run unless E2E_ROUTE_MAP names a file (CI sets it only on the full
 *           staging and nightly runs). It does not see contexts a spec opens
 *           itself with browser.newContext(): the selector adds the route
 *           literals in each spec's own text for that.
 * Related:  _cloudinary-stub.ts (the page fixture that attaches it) ·
 *           scripts/ci/e2e-select-specs.mjs · docs/ci/e2e-smart-select.patch.md
 *
 * One NDJSON line per (spec, kind, path), deduplicated per worker:
 *   {"spec":"e2e/flows/05-map-navigation.spec.ts","kind":"doc","path":"/map"}
 * kind: doc = a document load, rsc = a client-side navigation (Next fetches
 * the route's RSC payload), api = a browser call to /api/*.
 */
import { appendFileSync } from "node:fs";
import type { BrowserContext, Request } from "@playwright/test";

const MAP_FILE = process.env.E2E_ROUTE_MAP || "";
const seen = new Set<string>();
const attached = new WeakSet<BrowserContext>();

export type RouteKind = "doc" | "rsc" | "api";

/** What a request tells about the page it belongs to, or null if nothing. */
export function classifyRequest(
  url: string,
  resourceType: string,
  headers: Record<string, string>,
  origin: string,
): { kind: RouteKind; path: string } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.origin !== origin) return null;
  const path = u.pathname.replace(/\/+$/, "") || "/";
  if (path.startsWith("/api/")) {
    // Numbers vary run to run; the shape is what maps to a router.
    return { kind: "api", path: path.replace(/\/\d+(?=\/|$)/g, "/:n") };
  }
  if (path.startsWith("/_next/") || /\.[a-z0-9]{2,5}$/i.test(path)) return null;
  if (resourceType === "document") return { kind: "doc", path };
  if (headers["rsc"] === "1" || u.searchParams.has("_rsc")) return { kind: "rsc", path };
  return null;
}

/** Spec path as the selector names it: relative to frontend/, e.g. e2e/flows/x.spec.ts. */
export function specKey(file: string): string {
  const i = file.replace(/\\/g, "/").lastIndexOf("/e2e/");
  return i >= 0 ? file.replace(/\\/g, "/").slice(i + 1) : file;
}

export function attachRouteRecorder(context: BrowserContext, file: string, baseURL: string | undefined): void {
  if (!MAP_FILE || !baseURL || attached.has(context)) return;
  attached.add(context);
  let origin: string;
  try {
    origin = new URL(baseURL).origin;
  } catch {
    return;
  }
  const spec = specKey(file);
  context.on("request", (req: Request) => {
    const hit = classifyRequest(req.url(), req.resourceType(), req.headers(), origin);
    if (!hit) return;
    const key = `${spec}\t${hit.kind}\t${hit.path}`;
    if (seen.has(key)) return;
    seen.add(key);
    try {
      appendFileSync(MAP_FILE, `${JSON.stringify({ spec, kind: hit.kind, path: hit.path })}\n`);
    } catch {
      // A map that cannot be written makes the selector run the full suite; it
      // must never fail a test.
    }
  });
}
