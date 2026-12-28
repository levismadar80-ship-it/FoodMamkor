# frame-ancestors in the CSP, no X-Powered-By (MEH-4775)

`frontend/next.config.js` is denied to Claude Code's Edit/Write tools, so this
change is committed through GitHub's web editor (Claude in Chrome) on the PR
branch, and the PR diff is checked against the prepared file. Sapir approved it
on 22/12/2026.

**Why.** The ZAP scan of staging (MEH-4213) found `X-Powered-By: Next.js` on
every page checked, and a CSP with no `frame-ancestors`. Framing was already
blocked by `X-Frame-Options: DENY`; this states the same rule in the CSP.

```diff
@@ -125,6 +125,8 @@
       "object-src 'none'",
       "base-uri 'self'",
       "form-action 'self'",
+      // MEH-4775: the CSP form of X-Frame-Options: DENY; default-src does not cover it.
+      "frame-ancestors 'none'",
       // MEH-380: Sentry Replay loads its worker from a blob: URL.
       "worker-src 'self' blob:",
       // MEH-381: report-uri appended only when DSN parsed successfully.
@@ -147,6 +149,8 @@
 const PHOSPHOR_WEIGHTS = { keep: ["regular", "bold", "fill"], extra: { Leaf: ["thin"] } };
 
 const nextConfig = {
+  // MEH-4775: Next sends "X-Powered-By: Next.js" unless told not to.
+  poweredByHeader: false,
   cacheComponents: true,
```

**Prepared file sha256:** `09bea9760fb85c2b12147a3ceff9cc37614dad55010deaf8277c76e1c48ac07b`

**Check:** the two MEH-4775 tests in `frontend/__tests__/CspNoUnsafeEval.test.js` are red before and green after.
