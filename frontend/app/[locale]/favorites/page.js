// @ts-check
import FavoritesClient from "./FavoritesClient";
import { buildNoindexPageMetadata } from "@/lib/noindex-page-metadata";

// MEH-641 PR-B: server-wrapper pattern (MEH-658 precedent) — client
// components can't export metadata; the wrapper supplies SEO while
// FavoritesClient.jsx keeps the "use client" authenticated dashboard untouched.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildNoindexPageMetadata(locale, { namespace: "seo.favorites", path: "/favorites" });
}

// MEH-4785: open to guests too, who see what this browser saved.
export default function FavoritesPage() {
  return <FavoritesClient />;
}
