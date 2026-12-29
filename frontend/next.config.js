// Validate env at build/config-load time. Throws Zod error if any
// declared var fails the schema in frontend/lib/env.js. jiti loads the
// ESM module from this CommonJS config.
require("jiti")(__filename)("./lib/env");

// Before anything can ask the server: only Vercel builds on production.
require("./lib/production-api-guard.cjs").assertNotLocalBuildOnProduction(process.env);

// MEH-471: next-intl App Router plugin — wires getRequestConfig from i18n/request.js.
const createNextIntlPlugin = require("next-intl/plugin");
const withNextIntl = createNextIntlPlugin("./i18n/request.js");

// When deployed to a Vercel preview URL (not production, not local dev),
// Vercel injects its "live feedback" widget at
// https://vercel.live/_next-live/feedback/feedback.js which lets reviewers
// leave comments directly on the preview. The widget also opens a
// WebSocket to Pusher for realtime updates. None of this runs in prod
// (where `VERCEL_ENV === "production"`) or in local `next dev`, so we
// only expand the CSP when `VERCEL_ENV === "preview"` — keeping the
// production CSP strict. See the Vercel Live docs for the canonical
// list of required CSP sources (script/style/frame/connect/img/font).
const isVercelPreview = process.env.VERCEL_ENV === "preview";
// MEH-4280: React's development build needs eval (call stacks and source
// maps, Next's CSP guide); a production build does not. Measured 04/12 on a
// local production build with eval blocked: 0 CSP violations on the public
// pages, the owner dashboard and /admin. Zod's own probe is off (lib/zod-csp.js).
// DO NOT put 'unsafe-eval' back for production to quiet one report — find the caller.
const devEval = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
const vercelLiveScript = isVercelPreview ? " https://vercel.live" : "";
const vercelLiveStyle = isVercelPreview ? " https://vercel.live" : "";
const vercelLiveFrame = isVercelPreview ? " https://vercel.live" : "";
const vercelLiveConnect = isVercelPreview
  ? " https://vercel.live wss://ws-us3.pusher.com https://pusher.com"
  : "";
const vercelLiveImg = isVercelPreview
  ? " https://vercel.live https://vercel.com"
  : "";
const vercelLiveFont = isVercelPreview ? " https://vercel.live" : "";

// MEH-381: derive Sentry CSP report-uri from NEXT_PUBLIC_SENTRY_DSN at boot.
// Path A (Sentry-hosted): report goes to the same ingest host the SDK uses.
// Fail-open: missing/malformed DSN → cspReportUri stays "" → directive omitted.
let cspReportUri = "";
try {
  const dsnRaw = process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (dsnRaw) {
    const dsnUrl = new URL(dsnRaw);
    const key = dsnUrl.username;
    const host = dsnUrl.host;
    const project = dsnUrl.pathname.replace(/^\//, "");
    if (key && host && project) {
      cspReportUri = `report-uri https://${host}/api/${project}/security/?sentry_key=${key}`;
    }
  }
} catch (_) {
  // malformed DSN — fail open, no report-uri emitted
}

// SECURITY FIX #8 (SECURITY.md): HTTP security headers applied by Next.js
// on every HTML/asset response. Paired with backend/app/main.py which sets
// the same family of headers on API responses. HSTS is included here for
// the front-end origin because it's served over HTTPS in production.
const securityHeaders = [
  { key: "X-DNS-Prefetch-Control", value: "on" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Allow Google OAuth popups (GSI / One Tap / FedCM) to post credentials
  // back via postMessage. Without same-origin-allow-popups the browser
  // isolates the Google auth popup and it can't communicate back to our tab.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(self)",
  },
  {
    // CSP is intentionally permissive on 'unsafe-inline' for script/style
    // because Next.js inlines runtime code and Tailwind injects styles.
    // Cloudinary + Unsplash whitelisted for images; Google fonts + GSI
    // for scripts (OAuth); Leaflet tiles from openstreetmap.
    //
    // Vercel Live feedback widget is conditionally whitelisted via the
    // `vercelLive*` consts above — only when `VERCEL_ENV === "preview"`.
    // Production CSP stays strict.
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      `img-src 'self' https://img.mehamakor.co.il https://res.cloudinary.com https://images.unsplash.com https://tile.openstreetmap.org https://unpkg.com https://*.googleusercontent.com https://*.clarity.ms https://c.bing.com data: blob:${vercelLiveImg}`,
      // MEH-435: PostHog's EU assets host serves the remote config script and
      // any lazily loaded extension once NEXT_PUBLIC_POSTHOG_KEY is set.
      // MEH-4280 (MEH-3304 stage 2): no 'unsafe-eval' outside `next dev`.
      `script-src 'self' 'unsafe-inline'${devEval} https://accounts.google.com https://appleid.cdn-apple.com https://eu-assets.i.posthog.com https://*.clarity.ms https://c.bing.com https://challenges.cloudflare.com${vercelLiveScript}`,
      // MEH-1831: fonts.googleapis.com dropped from style-src — next/font
      // self-hosts every family, so no Google stylesheet is fetched any more
      // (neither the <link> in layout.js nor the @import that headed
      // globals.css).
      `style-src 'self' 'unsafe-inline' https://accounts.google.com${vercelLiveStyle}`,
      // MEH-1831 kept fonts.gstatic.com here because StoryCardCanvas.jsx
      // (the admin Instagram story-card generator) built its FontFace objects
      // from a live Google URL at runtime — the one remaining consumer, since
      // MEH-1831 already moved the page's own fonts off the network.
      // MEH-2043 PR1 (#2862) repointed that component at the locally
      // self-hosted .woff2 files via a direct static import, so font-src
      // 'self' covers it. PR2 (this line) drops the gstatic entry — DoD item
      // 4 — AFTER the fix was checked live: on staging with PR1 deployed,
      // opening the story card from /admin/producers loaded 8 font files,
      // all under /_next/static/immutable/media/ on this origin, zero from
      // gstatic, zero CSP violations in the console, and the canvas rendered
      // the Hebrew business name (qa-artifacts/MEH-2043/). The order —
      // component first, header second — was deliberate: hardening ahead of
      // the component would have failed silently (rejected load, caught
      // exception, wrong-typeface fallback). fonts-are-local.test.js and
      // FontGate.test.js keep the build off the network; this keeps the
      // browser off it too.
      `font-src 'self' data:${vercelLiveFont}`,
      // MEH-435: PostHog EU ingestion + assets. Tied to the api_host default
      // in lib/analytics.js — a NEXT_PUBLIC_POSTHOG_HOST override needs its
      // origin added here too (PosthogCsp.test.js checks the default).
      `connect-src 'self' https://accounts.google.com https://places.googleapis.com https://appleid.apple.com https://nominatim.openstreetmap.org https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://eu.i.posthog.com https://eu-assets.i.posthog.com https://*.clarity.ms https://c.bing.com${vercelLiveConnect}`,
      // MEH-339: the business video plays from YouTube's privacy-enhanced
      // host only, and only after a tap (components/VideoChip.jsx). No Meta
      // host: Instagram / Facebook videos open in their own app.
      `frame-src 'self' https://accounts.google.com https://appleid.apple.com https://www.youtube-nocookie.com https://challenges.cloudflare.com${vercelLiveFrame}`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      // MEH-4775: the CSP form of X-Frame-Options: DENY; default-src does not cover it.
      "frame-ancestors 'none'",
      // MEH-380: Sentry Replay loads its worker from a blob: URL.
      "worker-src 'self' blob:",
      // MEH-381: report-uri appended only when DSN parsed successfully.
      ...(cspReportUri ? [cspReportUri] : []),
    ].join("; "),
  },
];

// MEH-3304 stage 1 sent a Report-Only twin of the CSP without 'unsafe-eval'
// (15/11). Stage 2 (MEH-4280, 04/12) enforces that, so the twin is gone.
// Stage 3, nonces instead of 'unsafe-inline', was declined by Sapir on 04/12:
// it needs per-request rendering on every page (docs/SECURITY.md 8-CSP).

/** @type {import('next').NextConfig} */
// MEH-2109: the API catalog's type (lib/agent-links.cjs; the home page's Link
// header is set in middleware.js, where next-intl's own Link would replace it).
const { API_CATALOG_TYPE } = require("./lib/agent-links.cjs");

// MEH-4277: the Phosphor weights the site draws (see turbopack.rules below).
const PHOSPHOR_WEIGHTS = { keep: ["regular", "bold", "fill"], extra: { Leaf: ["thin"] } };

const nextConfig = {
  // In CI only: scripts/third-party-licenses-build-check.mjs reads which libraries
  // the browser gets from these maps, then deletes them (MEH-4467).
  // Left unset on Vercel, not false: Sentry makes and uploads its own maps there
  // only when the option is undefined.
  ...(process.env.CI && !process.env.VERCEL_ENV ? { productionBrowserSourceMaps: true } : {}),
  // MEH-4775: Next sends "X-Powered-By: Next.js" unless told not to.
  poweredByHeader: false,
  cacheComponents: true,
  // MEH-3987: stated so the choice is explicit. `false` keeps what a <Link>
  // prefetches as it was before cacheComponents; moving to `true` is its own
  // change (it alters every `prefetch` on the site) and belongs with the
  // business-page prefetch work (MEH-4059 chunk E).
  partialPrefetching: false,
  // MEH-4277: every Phosphor icon module ships all six weights; the site draws
  // regular, bold and fill (and the fallback Leaf thin). The loader drops the
  // rest at build time, about half of each icon's bytes in the first load.
  // A weight not listed here renders an empty icon:
  // __tests__/PhosphorWeights.test.js fails on any component that asks for one.
  turbopack: {
    rules: {
      "**/node_modules/@phosphor-icons/react/dist/defs/*.es.js": {
        loaders: [
          {
            loader: "./lib/phosphor-weights-loader.cjs",
            options: PHOSPHOR_WEIGHTS,
          },
        ],
      },
    },
  },
  // Perf: barrel-optimize large icon/animation packages so a named import
  // (`import { Heart } from "@phosphor-icons/react"`) only pulls the icons
  // actually used instead of the whole barrel. Phosphor is NOT in Next's
  // default optimize list (unlike lucide-react), and ~89 files import from
  // it. framer-motion benefits similarly. App-wide First-Load-JS reduction.
  experimental: {
    optimizePackageImports: ["@phosphor-icons/react", "framer-motion"],
    // MEH-918: enable app/global-not-found.js so unmatched/notFound() routes
    // return a real HTTP 404 (the [locale] root-layout-in-dynamic-segment
    // soft-404). Official Next mechanism for a root layout nested under a
    // top-level dynamic segment; Next also injects noindex on the 404.
    globalNotFound: true,
    // MEH-4088: every prefetch segment is its own request. With inlining on
    // (Next 16.4's default), a parent segment under 2 KB gzipped rides inside
    // its child's response. Once the business page's [slug] layout lost its
    // messages it fell under that size, so the layout that carries
    // [slug]/loading.js came only inside each card's page response, and on a
    // slow phone the click showed the site-wide blank loader first (CI:
    // first try failed 3 of 6 on home in nav-throttled.spec.ts, 16–23 blank
    // frames, the card's own prefetch done 1.3 s before the click). Off: 0
    // blank frames, whole suite green. In the build's prefetch-hints.json no
    // other detail route's loading layout was inlined into its page.
    // DO NOT turn this back on without that spec green on several CI runs.
    prefetchInlining: false,
  },
  images: {
    remotePatterns: [
      // MEH-4190: our R2 copies (lib/cloudinary.js r2Url). A missing copy is a
      // 302 to res.cloudinary.com, which stays listed for that reason.
      { protocol: "https", hostname: "img.mehamakor.co.il" },
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      // MEH-2109 · RFC 9727: the API catalog is a file without an extension, so its type is set here.
      {
        source: "/.well-known/api-catalog",
        headers: [{ key: "Content-Type", value: API_CATALOG_TYPE }],
      },
      // MEH-2109: the MCP Registry's HTTP domain proof (public key only; the
      // private key stays on Sapir's PC). No extension either.
      {
        source: "/.well-known/mcp-registry-auth",
        headers: [{ key: "Content-Type", value: "text/plain; charset=utf-8" }],
      },
    ];
  },
  async redirects() {
    // MEH-1176 F7: /neighbor was hidden pre-launch (MEH-598, PR #684) with the
    // INTENT of a quiet redirect home — but no rule was ever added, so stale
    // links 404'd. `:path*` matches zero+ segments (covers bare + deep links).
    // permanent: false — the surface may revive (MEH-543).
    //
    // MEH-2245: the experiences tab used to live at /events?tab=experiences;
    // it is now the /experiences route. Old deep-links (shares, bookmarks)
    // 308 there. Locale + bare pair, same shape as the /neighbor pair above.
    // Next forwards the WHOLE request query to the destination (`has:` does
    // not consume it — measured: Location carries ?tab=experiences), so the
    // first URL still shows the old param. Nothing reads it; EventsClient's
    // URL-writer (city/category only) rewrites the query on hydration and
    // the settled URL is /experiences[?city=…]. Harmless, documented.
    //
    // MEH-2249: experience creation moved under the dashboard, behind the
    // layout's 401/403 gate. The public /experiences/new (and its hardcoded
    // metadata) is gone; old links 308 to the dashboard route. Same locale +
    // bare pair as the rule above. Chosen over a server `redirect()` — the
    // precedent for that is app/[locale]/p/[slug]/page.js:18, which issues a
    // 307; this rule's `permanent: true` is the 308 the ticket asks for, and
    // it lets the page file (metadata and all) be deleted outright.
    //
    // MEH-819: /search was a second, thinner results page for the same intent
    // as /producers?q= (no filters, no counts). The header's search button and
    // the sitelinks SearchAction now go straight to /producers; old links 308
    // there. Next forwards the query, so ?q= and ?focus=1 survive the hop.
    //
    // MEH-3076: /organizers and /freshness hold only sub-routes ([slug],
    // confirm), so the bare path fell through to the business [slug] page and
    // said «בית העסק הזה לא נמצא». Someone trimming a URL lands on the page
    // that lists the thing instead: organizers → events, freshness → home.
    // permanent: false — either could get an index page of its own.
    //
    // MEH-3911: revision b3d5f7a9c1e2 renamed three admin-created category
    // slugs from a letter-by-letter transliteration to English. A link shared
    // before it 308s to the new address, region and all.
    const TAB_EXPERIENCES = [{ type: "query", key: "tab", value: "experiences" }];
    const RENAMED_CATEGORY_SLUGS = [
      ["kph", "coffee"],
      ["byshvl-lpy-hzmnh", "cooked-to-order"],
      ["avgvt-vkynvchym", "cakes-desserts"],
    ];
    return [
      ...RENAMED_CATEGORY_SLUGS.flatMap(([from, to]) => [
        { source: `/:locale(he|en)/producers/${from}/:path*`, destination: `/:locale/producers/${to}/:path*`, permanent: true },
        { source: `/producers/${from}/:path*`, destination: `/producers/${to}/:path*`, permanent: true },
      ]),
      { source: "/:locale(he|en)/organizers", destination: "/:locale/events", permanent: false },
      { source: "/organizers", destination: "/events", permanent: false },
      { source: "/:locale(he|en)/freshness", destination: "/:locale", permanent: false },
      { source: "/freshness", destination: "/", permanent: false },
      { source: "/:locale(he|en)/search", destination: "/:locale/producers", permanent: true },
      { source: "/search", destination: "/producers", permanent: true },
      // MEH-2109: /pricing is where agents and people guess the price page is
      // (Ora scan, 03/12/2026); the page lives under /join.
      { source: "/:locale(he|en)/pricing", destination: "/:locale/join/pricing", permanent: true },
      { source: "/pricing", destination: "/join/pricing", permanent: true },
      { source: "/:locale(he|en)/neighbor/:path*", destination: "/:locale", permanent: false },
      { source: "/neighbor/:path*", destination: "/", permanent: false },
      {
        source: "/:locale(he|en)/events",
        has: TAB_EXPERIENCES,
        destination: "/:locale/experiences",
        permanent: true,
      },
      { source: "/events", has: TAB_EXPERIENCES, destination: "/experiences", permanent: true },
      {
        source: "/:locale(he|en)/experiences/new",
        destination: "/:locale/producer/dashboard/experiences/new",
        permanent: true,
      },
      {
        source: "/experiences/new",
        destination: "/producer/dashboard/experiences/new",
        permanent: true,
      },
      // MEH-2109: agent scanners (ora.ai «Public API/docs linked from
      // homepage») probe /docs, /api and /developers for API docs and look
      // for a homepage link to them. All three lead to the /mcp docs page;
      // the footer links /developers. Bare /api had answered an error page
      // with 200, which the scan took for docs. permanent: false — a real
      // developers page may replace the redirect.
      // Hebrew has no prefix (localePrefix "as-needed"), so /he/* goes
      // straight to the bare page instead of a second hop.
      { source: "/en/:p(developers|docs)", destination: "/en/mcp", permanent: false },
      { source: "/he/:p(developers|docs)", destination: "/mcp", permanent: false },
      { source: "/developers", destination: "/mcp", permanent: false },
      { source: "/docs", destination: "/mcp", permanent: false },
      { source: "/api", destination: "/mcp", permanent: false },
    ];
  },
  async rewrites() {
    // Server-side proxy target. Read at server boot from process.env.
    //
    // BACKEND_URL is the canonical name and is set ONLY by docker-compose
    // (and CI). It deliberately does NOT live in any .env* file, so a
    // stray frontend/.env.local cannot shadow it inside the container.
    //
    // NEXT_PUBLIC_API_URL is kept as a fallback for older configs.
    const target =
      process.env.BACKEND_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      "http://localhost:8000";
    // Print so any future "Failed to proxy" log can be cross-referenced.
    console.log(`[next.config] /api/* → ${target}`);
    return [
      {
        source: "/api/:path*",
        destination: `${target}/:path*`,
      },
      // Owner MCP: the OAuth discovery documents live at the site root
      // (RFC 9728 / RFC 8414 well-known URIs), served by the backend
      // (backend/app/routers/oauth.py). public/.well-known/security.txt is a
      // file and is served before these rewrites.
      {
        source: "/.well-known/oauth-protected-resource/:path*",
        destination: `${target}/.well-known/oauth-protected-resource/:path*`,
      },
      {
        source: "/.well-known/oauth-protected-resource",
        destination: `${target}/.well-known/oauth-protected-resource`,
      },
      {
        source: "/.well-known/oauth-authorization-server",
        destination: `${target}/.well-known/oauth-authorization-server`,
      },
      // MEH-2109: `/<page>.md` (and `/en/<page>.md`) is the page's Markdown
      // twin for AI agents (app/agent-md/[...path]/route.js). An afterFiles
      // rewrite, so the real files /index.md, /llms.md, /pricing.md answer
      // first; the middleware matcher skips dotted paths, so locale routing
      // never sees these.
      {
        source: "/:path(.+)\\.md",
        destination: "/agent-md/:path",
      },
    ];
  },
};

let finalConfig = withNextIntl(nextConfig);

// Wrap with Sentry only when @sentry/nextjs is installed AND a DSN is
// configured. This keeps dev/CI builds working without the package.
if (process.env.NEXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN) {
  try {
    // @sentry/nextjs 11 moved withSentryConfig to the /config entry point; the
    // old import returned undefined and the catch below skipped the wrap.
    const { withSentryConfig } = require("@sentry/nextjs/config");
    finalConfig = withSentryConfig(finalConfig, {
      silent: true,
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      widenClientFileUpload: true,
      // @sentry/nextjs 11 removed `disableLogger` and ignores it silently, so
      // the SDK's debug logging came back into the browser bundle and v1.5.6
      // went over the Lighthouse script budget. This is its v11 replacement.
      bundleSizeOptimizations: {
        excludeDebugStatements: true,
        // Replay never records an iframe or a shadow root here: the site has
        // neither (grep attachShadow / <iframe> in app, components, lib).
        excludeReplayIframe: true,
        excludeReplayShadowDom: true,
      },
      // MEH-2976: browser events go through our own origin (/monitoring →
      // Sentry ingest, a Next rewrite) instead of *.ingest.sentry.io, which
      // iOS content blockers and tracker protection block. middleware.js
      // excludes this path from the locale redirect; keep the two in step.
      tunnelRoute: "/monitoring",
    });
  } catch (e) {
    console.warn("[next.config] Sentry DSN set but @sentry/nextjs not installed — skipping wrap.");
  }
}

module.exports = finalConfig;
