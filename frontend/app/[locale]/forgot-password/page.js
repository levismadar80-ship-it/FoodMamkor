// @ts-check
import ForgotPasswordClient from "./ForgotPasswordClient";
import { buildNoindexPageMetadata } from "@/lib/noindex-page-metadata";

// MEH-641 PR-B: server-wrapper pattern (MEH-658 precedent) — client
// components can't export metadata; the wrapper supplies SEO while
// ForgotPasswordClient.jsx keeps the "use client" auth flow untouched.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildNoindexPageMetadata(locale, { namespace: "seo.forgot_password", path: "/forgot-password" });
}

export default function ForgotPasswordPage() {
  return <ForgotPasswordClient />;
}
