// @ts-check
import ResetPasswordClient from "./ResetPasswordClient";
import { buildNoindexPageMetadata } from "@/lib/noindex-page-metadata";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-2878: stays per-request on purpose. Its client body reads
// useSearchParams() inside <Suspense>; on a cached (static) route Next renders
// that subtree only in the browser, so the cached HTML would lose the page's
// H1 and body (measured: production has the H1 in its HTML, a cached build
// did not). Per-request keeps today's server-rendered HTML. Remove this only
// together with moving the H1 out of the Suspense subtree.

// MEH-641 PR-B: server-wrapper pattern (MEH-658 precedent) — client
// components can't export metadata; the wrapper supplies SEO while
// ResetPasswordClient.jsx keeps the "use client" token flow (useSearchParams
// inside its own <Suspense>) untouched — the shape the old /search page used (MEH-819 removed it).
export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildNoindexPageMetadata(locale, { namespace: "seo.reset_password", path: "/reset-password" });
}

export default function ResetPasswordPage() {
  return <ResetPasswordClient />;
}
