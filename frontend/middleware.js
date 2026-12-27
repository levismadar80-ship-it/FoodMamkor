import * as Sentry from "@sentry/nextjs";
import createMiddleware from "next-intl/middleware";
import { HOME_PATHS, AGENT_LINKS } from "./lib/agent-links.cjs";
import { NextResponse } from "next/server";
import { adminHostRoute } from "./lib/admin-host";
import { businessHostTarget } from "./lib/business-host";
import { isOwnerPreview } from "./lib/owner-preview";
import { routing } from "./i18n/routing";
import { isSlugShaped, decodeSlugParam } from "./lib/slug";
import { DIET_PAGE_MIN, getDietPage, isDietPageBacked } from "./lib/diet-pages";
import { getHolidayPage } from "./lib/holiday-pages";
import {
  PERMANENT_REDIRECT, movedSlugOf, producerIdTarget, producerSlugUrl, recipeExists, regionCellExists,
  categoryPageExists, regionOnlyPageExists,
} from "./lib/middleware-exists"; // MEH-2977 siblings
import staticRoutes from "./lib/static-routes.json";
import { wantsMarkdown, markdownTwinPath } from "./lib/md-twins";
import { cachedLookup, existenceFetch } from "./lib/existence-lookup";
import { EDGE_CALLER_HEADER } from "./lib/site-server-headers";

/**
 * Module:   middleware
 * Purpose:  next-intl locale routing + MEH-1398 real-HTTP-404 for matched-route
 *           producer misses. A miss on /[locale]/<slug> is detected here (edge,
 *           ABOVE the [locale]/loading.js streaming boundary that pins
 *           page-level notFound() at 200 — measured MEH-918/1398) and rewritten
 *           to an unmatched path so experimental.globalNotFound (PR #1995)
 *           renders a real 404.
 * Touches:  Sentry (edge runtime, sentry.edge.config.js) — MEH-1906 added a
 *           captureMessage on the backend-5xx fail-open branch only, so that
 *           path stops being silent past a Vercel runtime log line.
 * Does NOT: own the 404 status for VALID pages (those pass straight through).
 *           /[locale]/producer/<id> is existence-checked again since
 *           MEH-3024 (owners of a non-approved business use the dashboard
 *           preview; reasoning at the call site below).
 *           Producer data-loading + not-found UI still live in [slug]/page.js +
 *           producer/[id]/page.js. Does NOT alert on 429 or on a network
 *           exception (unreachable backend) — MEH-1906 scoped the new Sentry
 *           event to 5xx responses only; both other fail-open causes still
 *           only log via `report()`, unchanged.
 * Related:  lib/static-routes.json (the guarded manifest this skips),
 *           app/global-not-found.js (real-404 renderer), lib/slug.js.
 * History:  MEH-1398 (creation — middleware existence-check);
 *           MEH-1632 (dropped the /producer/<id> branch — owner-facing 404);
 *           MEH-3024 (re-added it — owner links moved to the preview, 11/11);
 *           MEH-1906 (5xx fail-open now also reports to Sentry);
 *           MEH-2298 (/api/* pass-through stamps the visitor IP for the
 *           backend rate limiter — see apiPassThrough).
 */

// Real static route segments under app/[locale]/ (excluding the [slug]
// catch-all). The middleware must NOT existence-check these — lib/slug.js
// RESERVED is INCOMPLETE, so we use the full manifest. Kept honest by
// __tests__/RouteManifestSync.test.js (bidirectional filesystem sync, CI-gated
// via frontend-vitest) + scripts/validate-registry-paths.py.
const STATIC_ROUTES = new Set(staticRoutes.routes);

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const intlMiddleware = createMiddleware(routing);

// MEH-1899: the failure this exists for ran with ZERO observability — no log,
// no Sentry — and was found only because an E2E spec happened to bite on it.
// `console.error` (not Sentry) covers every branch below unconditionally —
// Vercel captures middleware console output in runtime logs, which satisfies
// the DoD's log requirement regardless of Sentry reachability. MEH-1906
// layered a Sentry event ON TOP of this, but only for the 5xx branch (see
// reportFiveHundredToSentry below) — the observability.md dashboard-receipt
// step for THAT addition could not be run from the CC sandbox (no live
// deploy reachable) and is called out unverified in the MEH-1906 PR body;
// this function itself is unchanged from MEH-1521/1899.
function report(message, err) {
  // MEH-4605: while the breaker is open (lib/existence-lookup.js) every check
  // skips its fetch; only the timeout that opened it is logged, not each skip.
  if (err?.name === "ExistenceBreakerOpen") return;
  console.error(`[middleware/producerExists] ${message}`, err ?? "");
}

// MEH-1906: the 5xx branch of the fail-open below was silent past the
// console.error above — no Sentry event, same unmonitored-log gap MEH-1899's
// comment already named for this file. Scoped to 5xx only (not 429, not the
// unreachable-backend catch) per the ticket. Rate-guarded per URL per warm
// Edge Function instance — a Set that resets on cold start — so a slug the
// backend keeps failing on doesn't storm the dashboard on every repeat hit;
// this does not change the fail-open decision itself, only whether THIS
// occurrence also gets reported.
const _reportedFiveHundredUrls = new Set();

// The Set is bounded, because it is keyed by URL and the URL space is
// attacker-reachable: every slug-shaped path is a distinct key, so a scanner
// walking random slugs during a backend outage would grow it without a
// ceiling inside a long-lived warm instance.
//
// On reaching the cap we CLEAR and carry on rather than stop reporting. The
// obvious guard — `if (size >= CAP) return;` — bounds memory by going SILENT,
// and going silent under a large multi-slug 5xx storm is precisely the state
// this whole change exists to make visible (MEH-1906; "fail open, never fail
// silent"). Clearing costs at most one repeat alert per slug per 1000 distinct
// failing URLs, which is far cheaper than losing the signal exactly when the
// outage is widest.
const REPORTED_URLS_CAP = 1000;

function reportFiveHundredToSentry(url, status) {
  if (_reportedFiveHundredUrls.has(url)) return;
  if (_reportedFiveHundredUrls.size >= REPORTED_URLS_CAP) {
    _reportedFiveHundredUrls.clear();
  }
  _reportedFiveHundredUrls.add(url);
  Sentry.captureMessage("producerExists: backend 5xx — failing open", {
    level: "error",
    extra: { url, status },
  });
}

// MEH-1521: an unreachable backend already fails open (see the catch below),
// but a SLOW backend previously had no bound at all — the edge request would
// hang for as long as the platform's own connect/read timeout, which is far
// longer than any user should wait for routing. AbortSignal.timeout() turns
// "slow" into "unreachable" at a fixed 3s, which then rides the identical
// fail-open path. 3s chosen to comfortably exceed a healthy backend response
// (typically <200ms) while bounding the worst case to something a page nav
// can absorb. MEH-4605: the bound now lives in lib/existence-lookup.js
// (EXISTENCE_TIMEOUT_MS), with the lookup cache and the timeout breaker.

// MEH-2706 / MEH-2977: detail routes whose missing id gets a real 404 here.
// The page segment equals the backend path (/events/<id>, /group-buys/<id>,
// /experiences/<id>). DO NOT add a segment that has a static child route.
// /organizers/<slug> joined 14/11 (measured 200 on production; backend 404s an
// unknown slug; app/[locale]/organizers/ holds only [slug]).
const ENTITY_404_SEGMENTS = new Set(["events", "group-buys", "experiences", "organizers"]);
// Those whose page renders an owner/admin preview (lib/owner-preview.js).
// /events/<id> has no preview branch, so it keeps its 404 check on ?preview=1.
const OWNER_PREVIEW_SEGMENTS = new Set(["group-buys", "experiences", "producer"]);

// MEH-3024: static routes under app/[locale]/producer/ besides [id]. The
// MEH-3024 case in MiddlewareProducerId404.test.js reads the directory and
// fails when a new static child is missing here.
const PRODUCER_STATIC_CHILDREN = new Set(["dashboard"]);

// producerExists() result for a deleted business (truthy: it is not a 404).
const GONE = "gone";

// MEH-2706: the same real-404 for two more page-level notFound() routes that
// were measured streaming 200 on staging (6/11, browser and Googlebot UA
// alike): /events/<id> and /producers/diet/<slug>. generateMetadata's
// notFound() no longer yields a 404 status once metadata streams, so — as for
// the slug route — the status has to be minted here. Same fail-open contract
// as producerExists: only an ANSWERED "absent" becomes a 404; anything else
// (5xx, 429, timeout, a missing count header) lets the page run.

// MEH-2977: a Next <Link> prefetch (or a browser speculative load) runs this
// middleware too; every card on a list page would cost a backend GET.
function isPrefetch(request) {
  const h = request.headers;
  return Boolean(
    h?.get?.("next-router-prefetch") ||
      h?.get?.("purpose") === "prefetch" ||
      /prefetch/.test(h?.get?.("sec-purpose") || ""),
  );
}

// /events/<id>: the backend answers 404 for an unknown id and 422 for one that
// is not a UUID (events/[id]/page.js treats both as "no such event").
//
// Owner check (the MEH-1632 trap for /producer/<id>): the backend also 404s an
// ANONYMOUS caller for an event of a not-yet-approved business, and this fetch
// is anonymous. That costs the owner nothing here, because the page's own
// server fetch (events/[id]/page.js getEvent) is anonymous too and already
// calls notFound() for her — the UI was the not-found page before this check;
// only the status code changes from 200 to 404.
// MEH-2977: the same reasoning holds for /group-buys/<id> and /experiences/<id>
// (anonymous 404 for a non-public one; their pages' own fetch is anonymous too).
async function entityExists(url) {
  return cachedLookup(url, async () => {
    try {
      const res = await existenceFetch(url);
      if (res.status === 404 || res.status === 422) return { value: false, keep: true };
      if (!res.ok) report(`backend answered ${res.status} for ${url} — failing open`);
      return { value: true, keep: res.ok };
    } catch (err) {
      report(`fetch threw for ${url} — failing open`, err);
      return { value: true, keep: false };
    }
  });
}

// /producers/diet/<slug>: unknown or un-backed slug → absent without a fetch;
// otherwise absent only when X-Total-Count is READ and below DIET_PAGE_MIN.
// An absent or unparsable header is "unknown", never "zero" (MEH-1754, same
// rule as fetchDietProducers in the page).
async function dietPageExists(slug) {
  const entry = getDietPage(slug);
  if (!isDietPageBacked(entry)) return false;
  const url = `${API_URL}/producers?${entry.filterParam}=true&limit=1&offset=0`;
  // MEH-4900: kept for a minute like the other lookups, so a page asked again
  // and again costs one backend read.
  return cachedLookup(url, async () => {
    try {
      const res = await existenceFetch(url);
      if (!res.ok) {
        report(`backend answered ${res.status} for ${url} — failing open`);
        return { value: true, keep: false };
      }
      const raw = res.headers?.get?.("x-total-count") ?? null;
      const total = Number(raw);
      // Number("") is 0, so a blank header must be caught before it reads as zero.
      if (raw === null || raw.trim() === "" || !Number.isFinite(total)) return { value: true, keep: false };
      return { value: total >= DIET_PAGE_MIN, keep: true };
    } catch (err) {
      report(`fetch threw for ${url} — failing open`, err);
      return { value: true, keep: false };
    }
  });
}

// MEH-3336: { moved: "<slug>" } for a renamed business, else false. Only a
// Latin slug is followed — the backend mints nothing else since MEH-3336, and
// it keeps a crafted body from steering the redirect anywhere odd. The shape
// check lives in lib/middleware-exists.js (MEH-3342: recipes share it).
async function movedSlugFrom(res) {
  const slug = await movedSlugOf(res);
  return slug ? { moved: slug } : false;
}

/** The tail of the unmatched path a missing business is rewritten to. */
export const NOT_FOUND_REWRITE_TAIL = "/__mm_not_found__/-/-/-/-";

async function producerExists(url) {
  // MEH-4605: answered lookups are reused for 60 s and shared while in flight;
  // a timeout pauses every check for 30 s (lib/existence-lookup.js). Only an
  // answer about this business is kept — never a fail-open true.
  return cachedLookup(url, () => producerLookup(url));
}

async function producerLookup(url) {
  try {
    // NOTE: the `next.revalidate` hint below is NOT honoured in middleware
    // (the native Web fetch runs here, not Next's Data Cache), so this GET is
    // uncached by itself; lib/existence-lookup.js is the cache (MEH-4605).
    // Abuse is bounded by the backend's slowapi rate limiting. (The hint is
    // kept so the fetch can still ride Vercel's edge respect of the backend's
    // Cache-Control, if any — best-effort, not relied on.)
    const res = await existenceFetch(url, { next: { revalidate: 60 } });
    if (res.ok) return { value: true, keep: true };

    // MEH-1899: 404 is the ONLY status that answers the question we asked.
    // Everything else means the backend replied about something other than
    // this producer's existence, and must not be read as "no such business".
    // MEH-3336: a 404 may carry the business's NEW slug (a rename) — the
    // caller then 301s to it. Any body that is not that shape is a plain miss.
    if (res.status === 404) return { value: await movedSlugFrom(res), keep: true };

    // MEH-2534: 410 = a business that was deleted. Not a backend fault, and
    // not a plain miss: the caller rewrites to the business-gone page.
    //
    // MEH-2576: never as `rewrite(..., { status: 410 })` — on Vercel a 410
    // from middleware is served as the platform's own `x-vercel-error: GONE`
    // "deployment removed" page (measured on staging 29/10; `next dev` does
    // not reproduce it).
    if (res.status === 410) return { value: GONE, keep: true };

    // 5xx · 429 · anything else → fail OPEN, same decision as "unreachable".
    // `return res.ok` used to collapse these onto the 404 branch, so a backend
    // that stuttered produced a HARD 404 on the canonical, indexable URL
    // (lib/seo.js:120 prefers the slug). 404 tells Google the resource is GONE
    // and it gets deindexed; 5xx tells it to retry. A transient fault was
    // therefore presented as a permanent disappearance.
    //
    // 429 lands here too and that is not hypothetical: every slug-shaped
    // request used to cost one LIVE backend GET with no edge cache (cached
    // since MEH-4605), so a burst from one IP is rate-limited by slowapi — and a 429
    // was previously indistinguishable from "this business does not exist".
    report(`backend answered ${res.status} for ${url} — failing open`);
    if (res.status >= 500) reportFiveHundredToSentry(url, res.status);
    return { value: true, keep: false };
  } catch (err) {
    // Backend unreachable → fail OPEN (let the page handle it) rather than
    // false-404 a possibly-valid page on a transient blip.
    report(`fetch threw for ${url} — failing open`, err);
    return { value: true, keep: false };
  }
}

// MEH-2298: /api/* is rewritten to Railway by next.config.js from the Vercel
// edge, so the backend's TCP peer is Vercel, not the visitor. When
// EDGE_PROXY_SECRET is set (server-side only — never NEXT_PUBLIC_), stamp the
// visitor IP plus the shared secret onto the upstream request; the backend
// trusts the IP header only when the secret matches
// (backend/app/rate_limit.py::_edge_client_ip). Unset → plain pass-through,
// byte-for-byte the pre-MEH-2298 request.
//
// Vercel overwrites x-real-ip / x-forwarded-for on ingress with the visitor's
// public IP (vercel.com/docs/headers/request-headers), so neither is
// client-controlled here. Both of our own headers are deleted before being
// set, so a visitor cannot pre-load them either.
const EDGE_PROXY_SECRET = process.env.EDGE_PROXY_SECRET || "";

/** The request headers with the visitor IP and the shared secret stamped on. */
function edgeStampedHeaders(request) {
  const headers = new Headers(request.headers);
  headers.delete("x-edge-secret");
  headers.delete("x-edge-client-ip");
  headers.delete(EDGE_CALLER_HEADER);
  const visitorIp = (
    request.headers.get("x-real-ip") ||
    (request.headers.get("x-forwarded-for") || "").split(",")[0] ||
    ""
  ).trim();
  headers.set("x-edge-secret", EDGE_PROXY_SECRET);
  if (visitorIp) headers.set("x-edge-client-ip", visitorIp);
  return headers;
}

export function apiPassThrough(request) {
  if (!EDGE_PROXY_SECRET) return NextResponse.next();
  return NextResponse.next({ request: { headers: edgeStampedHeaders(request) } });
}

// MEH-2109 (ora phase 1): /mcp is the docs page for a person and the MCP
// server for an agent. Agent scanners probe /mcp itself (ora: "/mcp serves an
// HTML page, not an MCP endpoint"), so a request that is not a page read goes
// to the same backend route as /api/mcp. A browser always asks for text/html,
// so a person still gets the page.
export function isAgentMcpRequest(request) {
  if (request.nextUrl.pathname !== "/mcp") return false;
  // HEAD stays on the page: the MCP route answers GET and POST only.
  if (request.method === "HEAD") return false;
  if (request.method !== "GET") return true;
  const accept = request.headers.get("accept") || "";
  return !accept.includes("text/html") && /application\/json|text\/event-stream/.test(accept);
}

/** The /api/mcp route, with the same visitor-IP stamp as any /api call. */
function agentMcpRewrite(request) {
  const url = new URL("/api/mcp", request.url);
  if (!EDGE_PROXY_SECRET) return NextResponse.rewrite(url);
  return NextResponse.rewrite(url, { request: { headers: edgeStampedHeaders(request) } });
}

// MEH-2109 (ora: markdown-negotiation, agent-ua-markdown): an agent that asks
// for Markdown gets the page's twin at the page's own URL. lib/md-twins.js
// decides who asks and which pages have one.
export function markdownTwin(request) {
  const h = request.headers;
  if (!wantsMarkdown(request.method, h.get("accept"), h.get("user-agent"))) return null;
  const target = markdownTwinPath(request.nextUrl.pathname);
  if (!target) return null;
  const res = NextResponse.rewrite(new URL(target, request.url));
  // User-Agent too: an assistant UA with */* gets Markdown (lib/md-twins.js).
  res.headers.set("Vary", "Accept, User-Agent");
  return res;
}

/**
 * MEH-4467: 307 to a page on another of our addresses. A <Link> asks with
 * fetch (a prefetch, or a click), and the browser blocks a fetch that is sent
 * to another origin and reports it to Sentry through the CSP: ten reports for
 * one admin list. A 404 there makes Next open the link as a full page load,
 * which then gets the 307. Sec-Fetch-Dest is the browser's own header.
 */
function leaveHost(request, target) {
  if (request.headers.get("sec-fetch-dest") === "empty") return new NextResponse(null, { status: 404 });
  return NextResponse.redirect(target, 307);
}

export default async function middleware(request) {
  // MEH-2298: API calls never reach locale routing or the slug check.
  if (request.nextUrl.pathname.startsWith("/api/")) return apiPassThrough(request);
  // MEH-4467: the short business address. 307, not 308: a browser remembers a
  // permanent redirect, and this host may serve its own pages one day.
  const businessTarget = businessHostTarget(
    request.headers.get("host"), request.nextUrl.pathname, request.nextUrl.search,
  );
  if (businessTarget) return NextResponse.redirect(businessTarget, 307);
  // MEH-4467: the admin address serves the admin screens only (lib/admin-host.js).
  const adminRoute = adminHostRoute(
    request.headers.get("host"), request.nextUrl.pathname, request.nextUrl.search,
  );
  if (adminRoute && "redirect" in adminRoute) return leaveHost(request, adminRoute.redirect);
  if (isAgentMcpRequest(request)) return agentMcpRewrite(request);
  const twin = markdownTwin(request);
  if (twin) return twin;

  const intlResponse = intlMiddleware(request);
  // next-intl issued a redirect (locale negotiation) — never existence-check it.
  if (intlResponse.headers.get("location")) return intlResponse;

  const { pathname } = request.nextUrl;
  // MEH-2109: the home page's RFC 8288 Link header for AI agents. Appended
  // here, not in next.config headers(): next-intl writes its own hreflang
  // `Link` on this response, and that one replaced the config's.
  if (HOME_PATHS.includes(pathname)) intlResponse.headers.append("Link", AGENT_LINKS);
  // MEH-2109: the same URL answers Markdown to an agent (markdownTwin), so a
  // cache must key on Accept.
  if (markdownTwinPath(pathname)) intlResponse.headers.append("Vary", "Accept");
  const parts = pathname.split("/").filter(Boolean);
  const locale = routing.locales.includes(parts[0]) ? parts[0] : null;
  const segs = locale ? parts.slice(1) : parts;

  let existsUrl = null;
  if (segs.length === 1) {
    // MEH-2534: the pathname is percent-encoded; a Hebrew slug never passed
    // isSlugShaped, so it skipped this check entirely.
    const slug = decodeSlugParam(segs[0]);
    if (!STATIC_ROUTES.has(slug.toLowerCase()) && isSlugShaped(slug)) {
      existsUrl = `${API_URL}/producers/by-slug/${encodeURIComponent(slug)}`;
    }
  }
  // MEH-1632 → MEH-3024: /producer/{id} IS existence-checked now (below,
  // next to the entity routes). MEH-1632 dropped the check because the edge
  // is anonymous and the backend 404s a not-yet-approved business to anyone
  // but its owner/admin (producers.py; the token lives in localStorage, so it
  // never reaches the edge). That reason no longer holds: the page's own SSR
  // fetch is anonymous too and calls notFound() for her (producer/[id]/
  // page.js, MEH-2101), and since 11/11 (Sapir) the owner's links for a
  // non-approved business go to /producer/dashboard/preview, which fetches
  // with her token (DashboardLayoutClient.jsx «צפייה בדף»). So the check
  // changes only the status code of a page that already showed «לא נמצא»,
  // 200 → 404 — the same reasoning as /events/<id> (entityExists above).
  // DO NOT check /producer/dashboard — a static child of the segment.

  let exists = existsUrl ? await producerExists(existsUrl) : true;
  // MEH-2706: entity detail and diet pages (see entityExists / dietPageExists). These
  // branches never overlap the slug check above (that one needs segs.length 1).
  // DO NOT add a static route under /events/ (e.g. /events/new) without
  // excluding it here: the backend would 404/422 it and this would mint a
  // real 404 for a real page. app/[locale]/events/ today holds only [id].
  // Cost: one backend GET (≤3 s, then fail-open) per request on these
  // routes, reused for 60 s once answered (MEH-4605) — the same trade the
  // slug check makes. The fetch
  // comes from Vercel's IP, so it shares the backend's 120/min per-IP bucket
  // with the pages' own server fetches; a <Link> prefetch is therefore
  // skipped (MEH-2977) — its status code is never shown to anyone.
  // MEH-2977: /group-buys/<id> and /experiences/<id> have the same shape
  // (notFound() in generateMetadata, which streams) and the same backend
  // contract (404 unknown / 422 not a UUID, anonymous 404 for a non-public
  // one — their pages' own fetch is anonymous too), so they ride the same
  // check. app/[locale]/group-buys/ and experiences/ hold only [id] + the
  // list; /experiences/new is a next.config redirect, which runs before this.
  // An owner/admin preview (?preview=1 / ?pending=1) is left to the page,
  // which asks again with her token (lib/owner-preview.js).
  const ownerPreview = segs.length === 2 && OWNER_PREVIEW_SEGMENTS.has(segs[0]) &&
    isOwnerPreview(request.nextUrl.searchParams);
  if (segs.length === 2 && ENTITY_404_SEGMENTS.has(segs[0]) && segs[1] && !isPrefetch(request) &&
    !ownerPreview) {
    // decodeSlugParam: the pathname is percent-encoded, and an organizer slug can
    // be Hebrew (re-encoding it raw would send %25D7… and mint a false 404).
    exists = await entityExists(`${API_URL}/${segs[0]}/${encodeURIComponent(decodeSlugParam(segs[1]))}`);
  } else if (segs.length === 2 && segs[0] === "producer" && segs[1] &&
    !PRODUCER_STATIC_CHILDREN.has(segs[1]) && !isPrefetch(request) && !ownerPreview) {
    // MEH-3024: /producer/<id> — see the MEH-1632 → MEH-3024 note above.
    // MEH-3708: the same lookup also returns the business's slug.
    exists = await producerIdTarget(API_URL, decodeSlugParam(segs[1]), report);
  } else if (segs.length === 3 && segs[0] === "producers" && segs[1] === "diet") {
    exists = await dietPageExists(decodeSlugParam(segs[2]));
  } else if (segs.length === 3 && segs[0] === "producers" && segs[1] === "holiday") {
    // MEH-4285: a known holiday always has a page (thin → noindex, not 404), so
    // only an unknown slug is absent — read from config, no fetch. DO NOT let
    // this fall to the region-cell branch below: "holiday" is not a category.
    exists = getHolidayPage(decodeSlugParam(segs[2])) !== null;
  } else if (segs.length === 3 && segs[0] === "producers" && segs[1] === "region") {
    // MEH-4406: /producers/region/<key> — DO NOT let this fall to the cell
    // branch below: "region" is a reserved slug there and would 404 every page.
    // A prefetch leaves `exists` true (pass-through), like every branch here.
    exists = isPrefetch(request) || await regionOnlyPageExists(API_URL, decodeSlugParam(segs[2]), report);
  } else if (segs.length === 2 && segs[0] === "producers" && segs[1] === "season") {
    // MEH-4406: the season hub always exists. DO NOT let it fall to the
    // category branch below: "season" is a reserved slug there and would 404.
    exists = true;
  } else if (segs.length === 2 && segs[0] === "producers" && segs[1] && !isPrefetch(request)) {
    // MEH-4406: /producers/<category>, the national category page.
    exists = await categoryPageExists(API_URL, decodeSlugParam(segs[1]), report);
  } else if (segs.length === 3 && segs[0] === "producers" && !isPrefetch(request)) {
    // MEH-2977 sibling: category × region pages (lib/middleware-exists.js).
    exists = await regionCellExists(API_URL, decodeSlugParam(segs[1]), decodeSlugParam(segs[2]), report);
  } else if (segs.length === 3 && segs[1] === "recipes" && !isPrefetch(request) &&
    !STATIC_ROUTES.has(decodeSlugParam(segs[0]).toLowerCase()) && isSlugShaped(decodeSlugParam(segs[0]))) {
    // MEH-2977 sibling: /<business-slug>/recipes/<id>.
    exists = await recipeExists(API_URL, decodeSlugParam(segs[0]), decodeSlugParam(segs[2]), report);
  }
  if (exists && typeof exists === "object" && "slug" in exists) {
    // MEH-3708: a business with a slug lives at /{slug}; its id URL is a
    // permanent 308 there (lib/middleware-exists.js producerSlugUrl).
    const to = producerSlugUrl(request.nextUrl, locale, exists.slug, STATIC_ROUTES);
    if (to) {
      const res = NextResponse.redirect(to, PERMANENT_REDIRECT);
      // Bounded, like the MEH-3336 301 below: a slug can change.
      res.headers.set("Cache-Control", "public, max-age=3600");
      return res;
    }
    exists = true;
  }
  if (exists && typeof exists === "object" && exists.moved) {
    // MEH-3336: a renamed business — a permanent 301 to its current URL, so a
    // link shared before the rename keeps working and search engines move
    // the page. The query string is kept.
    const to = request.nextUrl.clone();
    // localePrefix is "as-needed": keep the request's own prefix (none for he).
    to.pathname = locale ? `/${locale}/${exists.moved}` : `/${exists.moved}`;
    const moved = NextResponse.redirect(to, 301);
    // MEH-3336 (review): a business may take an old slug back (rename A→B→A);
    // an indefinitely cached A→B 301 would then loop that browser. One hour
    // bounds it; search engines still read the 301 as a permanent move.
    moved.headers.set("Cache-Control", "public, max-age=3600");
    return moved;
  }
  if (!exists) {
    // Rewrite to a guaranteed-unmatched path → globalNotFound renders a real 404.
    // MEH-3987: the path must match NO route. A single segment matched
    // app/[locale] with a bogus locale, and the 404 then came from the
    // layout's notFound(); with cacheComponents that answers 404 with Next's
    // built-in English page instead of ours. No route here is this deep.
    const nf = request.nextUrl.clone();
    nf.pathname = `/${locale ?? routing.defaultLocale}${NOT_FOUND_REWRITE_TAIL}`;
    const res = NextResponse.rewrite(nf, { status: 404 });
    // MEH-3987: carry next-intl's request-header overrides (the resolved
    // locale), as the GONE branch below does. Without them the 404 for
    // /en/<missing business> drew Hebrew content, and the page's inline
    // script, which reads the path, marked <html> as English around it.
    intlResponse.headers.forEach((value, key) => {
      if (key !== "x-middleware-rewrite" && key !== "x-middleware-next") {
        res.headers.set(key, value);
      }
    });
    return res;
  }
  if (exists === GONE) {
    // MEH-2576: not the [slug] page — its Data Cache keeps serving the
    // business's last 200 after the delete (only 200s are cached, so the
    // revalidating 410 is dropped). This lookup is uncached; trust it.
    const gone = request.nextUrl.clone();
    gone.pathname = `/${locale ?? routing.defaultLocale}/business-gone`;
    const res = NextResponse.rewrite(gone);
    // Carry next-intl's request-header overrides (the resolved locale) and
    // cookies, or /en/<slug> would render in the default locale. Its own
    // routing verdict (rewrite / next) would contradict ours.
    intlResponse.headers.forEach((value, key) => {
      if (key !== "x-middleware-rewrite" && key !== "x-middleware-next") {
        res.headers.set(key, value);
      }
    });
    return res;
  }

  // A preview URL, and any page on the admin address, is never indexed, whatever the streamed metadata says: the
  // header does not depend on where Next places the robots <meta>.
  if (ownerPreview || adminRoute) intlResponse.headers.set("X-Robots-Tag", "noindex, nofollow");
  return intlResponse;
}

export const config = {
  matcher: [
    // MEH-2976: `monitoring` is the Sentry tunnel (next.config.js tunnelRoute);
    // the locale redirect must not turn it into /he/monitoring.
    "/((?!api|_next|_vercel|monitoring(?:/|$)|.*\\..*).*)",
    // MEH-2324: the owner-claim link /claim/<token>. The token is a JWT, so
    // the path has dots and the entry above skips it; without this it never
    // gets the locale rewrite and 404s. (Bare /claim matches both entries,
    // which is harmless.) Two segments, so no slug check below.
    // The locale-prefixed form is matched too, so it gets next-intl's locale.
    "/claim/:path*",
    "/:locale(he|en)/claim/:path*",
    // MEH-3377: the draft preview link /draft-preview/<token> — a JWT too, so
    // the same two entries for the same reason.
    "/draft-preview/:path*",
    "/:locale(he|en)/draft-preview/:path*",
    // MEH-2298: API calls, for the visitor-IP stamp only (apiPassThrough).
    "/api/:path*",
  ],
};
