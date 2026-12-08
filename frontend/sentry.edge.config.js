// Sentry edge runtime init (middleware, edge routes).
import * as Sentry from "@sentry/nextjs";
import { scrubClaimTokens } from "./lib/claim-token";
import { serverTracesSampleRate } from "./lib/sentry-sampling";
import { serverSentryEnvironment } from "./lib/sentry-environment";

const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    // Where the code runs, not NODE_ENV (which is "production" on staging too).
    environment:
      process.env.SENTRY_ENV ||
      serverSentryEnvironment(process.env.VERCEL_ENV, process.env.VERCEL_GIT_COMMIT_REF, process.env.NODE_ENV),
    // MEH-2887: 0.1 in production, 0.01 on staging / previews (span quota).
    tracesSampleRate: serverTracesSampleRate(process.env.VERCEL_ENV),
    // MEH-2324: the owner-claim link is a bearer credential in its path
    // (/claim/<token>). Redact it from anything reported.
    beforeSend: (event) => scrubClaimTokens(event),
    // MEH-2324: @sentry/nextjs 11 streams spans by default
    // (traceLifecycle "stream"), and then ignores beforeSendTransaction: a
    // claim-token URL would reach Sentry unredacted (the SDK warns so in the
    // console). "static" keeps the transaction path the scrub runs on.
    traceLifecycle: "static",
    beforeSendTransaction: (event) => scrubClaimTokens(event),
  });
}
