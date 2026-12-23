// @ts-check
import ContactClient from "./ContactClient";
import { urlForLocalePath } from "@/lib/i18n-seo";
import { buildNoindexPageMetadata } from "@/lib/noindex-page-metadata";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-658: server-wrapper pattern (MEH-476 Wave 6 precedent) — client
// components can't export metadata; the wrapper supplies SEO while
// ContactClient.jsx keeps the "use client" form submission untouched.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildNoindexPageMetadata(locale, {
    namespace: "seo.contact",
    path: "/contact",
    // MEH-740: per-page og:url = self (mirrors #916 terms/privacy).
    ogUrl: urlForLocalePath("/contact", locale),
  });
}

export default function ContactPage() {
  return <ContactClient />;
}
