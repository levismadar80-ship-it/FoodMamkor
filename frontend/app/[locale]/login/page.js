// @ts-check
import LoginClient from "./LoginClient";
import { buildNoindexPageMetadata } from "@/lib/noindex-page-metadata";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-658: server-wrapper pattern (MEH-476 Wave 6 precedent) — client
// components can't export metadata; the wrapper supplies SEO while
// LoginClient.jsx keeps the "use client" auth flow untouched.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildNoindexPageMetadata(locale, { namespace: "seo.login", path: "/login" });
}

export default function LoginPage() {
  return <LoginClient />;
}
