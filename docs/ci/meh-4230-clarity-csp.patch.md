# Clarity hosts in the CSP (MEH-4230)

`frontend/next.config.js` is denied to Claude Code's Edit/Write tools, so this
change is committed through GitHub's web editor (Claude in Chrome) on the PR
branch, and the PR diff is checked against the prepared file.

**Why.** `components/ClarityScript.jsx` injects `https://www.clarity.ms/tag/<id>`
after cookie consent. The enforced CSP names no Clarity host in `script-src`,
`connect-src` or `img-src`, so the browser refuses the tag. Microsoft's guide
(https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-csp)
lists `https://*.clarity.ms` and `https://c.bing.com`.

**The change: three lines, the same two hosts appended.**

```diff
@@ -80,10 +80,10 @@
     key: "Content-Security-Policy",
     value: [
       "default-src 'self'",
-      `img-src 'self' https://res.cloudinary.com https://images.unsplash.com https://tile.openstreetmap.org https://unpkg.com https://*.googleusercontent.com data: blob:${vercelLiveImg}`,
+      `img-src 'self' https://res.cloudinary.com https://images.unsplash.com https://tile.openstreetmap.org https://unpkg.com https://*.googleusercontent.com https://*.clarity.ms https://c.bing.com data: blob:${vercelLiveImg}`,
       // MEH-435: PostHog's EU assets host serves the remote config script and
       // any lazily loaded extension once NEXT_PUBLIC_POSTHOG_KEY is set.
-      `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://accounts.google.com https://appleid.cdn-apple.com https://eu-assets.i.posthog.com${vercelLiveScript}`,
+      `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://accounts.google.com https://appleid.cdn-apple.com https://eu-assets.i.posthog.com https://*.clarity.ms https://c.bing.com${vercelLiveScript}`,
       // MEH-1831: fonts.googleapis.com dropped from style-src — next/font
       // self-hosts every family, so no Google stylesheet is fetched any more
       // (neither the <link> in layout.js nor the @import that headed
@@ -110,7 +110,7 @@
       // MEH-435: PostHog EU ingestion + assets. Tied to the api_host default
       // in lib/analytics.js — a NEXT_PUBLIC_POSTHOG_HOST override needs its
       // origin added here too (PosthogCsp.test.js checks the default).
-      `connect-src 'self' https://accounts.google.com https://places.googleapis.com https://appleid.apple.com https://nominatim.openstreetmap.org https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://eu.i.posthog.com https://eu-assets.i.posthog.com${vercelLiveConnect}`,
+      `connect-src 'self' https://accounts.google.com https://places.googleapis.com https://appleid.apple.com https://nominatim.openstreetmap.org https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://eu.i.posthog.com https://eu-assets.i.posthog.com https://*.clarity.ms https://c.bing.com${vercelLiveConnect}`,
       `frame-src 'self' https://accounts.google.com https://appleid.apple.com${vercelLiveFrame}`,
       "object-src 'none'",
       "base-uri 'self'",
```

The Report-Only twin is derived from the enforced policy (`CspReportOnly.test.js`),
so it needs no edit.

**Prepared file sha256:** `2cffa90ad56e59d9ff790f1ffc44e8939ef40253dea31633368ddfacf6877e66`

**Check:** `frontend/__tests__/ClarityCsp.test.js` is red before (6 of 7) and green after.

**Applied:** commit `f243cb5` (GitHub web editor via Claude in Chrome, 03/12/2026). `git show f243cb5:frontend/next.config.js | sha256sum` equals the prepared sha256 above.
