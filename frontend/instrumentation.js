// Sentry v10 instrumentation hook (per v8→v9 migration guide)
// Wraps existing sentry.server.config.js + sentry.edge.config.js
// Client-side runs from instrumentation-client.js (MEH-2536)

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

// A page that throws while the server builds it is caught by Next, so Sentry
// hears of it only from this hook. Without it the region pages answered 500 on
// 25/12/2026 and only Vercel's log knew (MEH-4467).
// DO NOT pass the request's headers on: they hold the visitor's cookies.
/** @type {import("next").Instrumentation.onRequestError} */
export async function onRequestError(error, request, context) {
  const { captureRequestError } = await import("@sentry/nextjs");
  const userAgent = request.headers["user-agent"];
  const headers = userAgent ? { "user-agent": userAgent } : {};
  captureRequestError(error, { ...request, headers }, context);
}
