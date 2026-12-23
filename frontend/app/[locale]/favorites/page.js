// @ts-check
import FavoritesClient from "./FavoritesClient";
import { buildNoindexPageMetadata } from "@/lib/noindex-page-metadata";
import { GUEST_TO_LOGIN_SCRIPT } from "@/lib/guest-to-login-inline";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-641 PR-B: server-wrapper pattern (MEH-658 precedent) — client
// components can't export metadata; the wrapper supplies SEO while
// FavoritesClient.jsx keeps the "use client" authenticated dashboard untouched.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildNoindexPageMetadata(locale, { namespace: "seo.favorites", path: "/favorites" });
}

export default function FavoritesPage() {
  return (
    <>
      {/* MEH-2233: a guest leaves for /login as soon as this HTML is parsed. */}
      <script dangerouslySetInnerHTML={{ __html: GUEST_TO_LOGIN_SCRIPT }} />
      <FavoritesClient />
    </>
  );
}
